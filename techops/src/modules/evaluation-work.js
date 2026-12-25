import {businessDateString} from "../utils/helpers.js";

export const workSchema = `
CREATE TABLE IF NOT EXISTS tech_eval_work(
 scope TEXT NOT NULL, report_id INTEGER NOT NULL,
 item_id INTEGER UNIQUE REFERENCES tech_daily_item(id) ON DELETE RESTRICT,
 started TEXT NOT NULL, state TEXT NOT NULL, metadata TEXT NOT NULL,
 PRIMARY KEY(scope,report_id)
);
CREATE TABLE IF NOT EXISTS tech_eval_project(
 scope TEXT NOT NULL, id INTEGER PRIMARY KEY AUTOINCREMENT, product TEXT NOT NULL, name TEXT NOT NULL,
 UNIQUE(scope,name COLLATE NOCASE)
);
CREATE TABLE IF NOT EXISTS tech_eval_events(
 scope TEXT NOT NULL, report_id INTEGER NOT NULL, actor INTEGER NOT NULL, event TEXT NOT NULL,
 recorded TEXT DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS tech_eval_issue_notes(
 event_id INTEGER PRIMARY KEY, problem TEXT NOT NULL, action TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_daily_item_date ON tech_daily_update(item_id,report_date);
`;

// Fill days missed while the LAN server was off. Never duplicate an existing manual update.
export async function rollWork(db, today=businessDateString()) {
 const days=db.prepare(`WITH RECURSIVE days(item,author,d) AS (
  SELECT w.item_id,i.owner_user_id,coalesce(date(max(u.report_date),'+1 day'),w.started)
  FROM tech_eval_work w JOIN tech_daily_item i ON i.id=w.item_id
  LEFT JOIN tech_daily_update u ON u.item_id=i.id AND u.report_date<=?
  WHERE i.closed_at IS NULL GROUP BY w.item_id
  UNION ALL SELECT item,author,date(d,'+1 day') FROM days WHERE d<?
 ) INSERT INTO tech_daily_update(item_id,author_id,report_date)
 SELECT item,author,d FROM days WHERE d<=?`).bind(today,today,today);
 const values=db.prepare(`INSERT INTO tech_daily_update_value(update_id,field_id,value,value_vi,value_en)
 SELECT u.id,f.id,w.state,w.state,w.state FROM tech_eval_work w
 JOIN tech_daily_update u ON u.item_id=w.item_id
 JOIN tech_daily_field f ON f.field_code='status'
 LEFT JOIN tech_daily_update_value v ON v.update_id=u.id AND v.field_id=f.id
 WHERE v.id IS NULL OR ((u.report_date=? OR w.state='COMPLETED') AND v.value IS NOT w.state)
 ON CONFLICT(update_id,field_id) DO UPDATE SET value=excluded.value,value_vi=excluded.value,value_en=excluded.value`).bind(today);
 const notes=db.prepare(`INSERT INTO tech_daily_update_value(update_id,field_id,value)
 SELECT u.id,f.id,trim(coalesce(json_extract(w.metadata,'$.issueText'),'')||char(10)||coalesce(json_extract(w.metadata,'$.issueAction'),''),char(10))
 FROM tech_eval_work w JOIN tech_daily_update u ON u.item_id=w.item_id
 JOIN tech_daily_field f ON f.field_code='issue_action'
 LEFT JOIN tech_daily_update_value v ON v.update_id=u.id AND v.field_id=f.id
 WHERE w.state='ISSUE' AND (v.id IS NULL OR u.report_date=?)
 AND EXISTS (SELECT 1 FROM tech_daily_update_value s JOIN tech_daily_field sf ON sf.id=s.field_id
             WHERE s.update_id=u.id AND sf.field_code='status' AND s.value='ISSUE')
 ON CONFLICT(update_id,field_id) DO UPDATE SET value=excluded.value,value_vi=NULL,value_en=NULL
 WHERE value IS NOT excluded.value`).bind(today);
 if(db.batch) await db.batch([days,values,notes]);
 else {await days.run();await values.run();await notes.run()}
}
export async function owners(db,part){
 return (await db.prepare(`SELECT u.id,u.display_name name,u.username FROM techops_users u
 LEFT JOIN tech_eval_permissions p ON p.user_id=u.id
 WHERE u.blocked_at IS NULL AND u.email_verified_at IS NOT NULL
 AND (u.role='admin' OR (u.part=? AND p.role='editor' AND p.status='approved')) ORDER BY name`).bind(part).all()).results;
}
export async function syncWork(db,scope,row,actor,meta,remove=false){
 const old=await db.prepare("SELECT * FROM tech_eval_work WHERE scope=? AND report_id=?").bind(scope,row.id).first();
 if(remove&&!old)return;
 const part=scope==="ssd"?"SSD":scope==="mdl"?"Module":"";
 const ownerId=Number(meta.ownerId||actor.id);
 if(!remove&&!(await owners(db,part)).some(x=>x.id===ownerId))throw Error("Invalid owner");
 const done=row.status==="Hoàn thành", closed=remove||done||row.status==="Hủy";
 const state=(remove&&old?.state==="COMPLETED")||done?"COMPLETED":row.status==="Hold"||closed?"ON_HOLD":row.status==="ISSUE"?"ISSUE":"IN_PROGRESS";
 const title=["[Q-EVAL #"+row.id+"]",row.evaluationType,row.product,row.evaluationNo].join(" ");
 let item=old?.item_id||null;
 if(part&&!remove){
   if(!item){
    item=(await db.prepare("INSERT INTO tech_daily_item(part,category,title,owner_user_id,created_by) VALUES(?,'Q-EVAL',?,?,?) RETURNING id").bind(part,title,ownerId,actor.id).first()).id;
   }else await db.prepare("UPDATE tech_daily_item SET title=?,owner_user_id=? WHERE id=?").bind(title,ownerId,item).run();
 }
 // Backfill missing days using the old state before changing today's status.
 if(old&&item)await rollWork(db);
 const issueChange=!remove&&(state==='ISSUE'||old?.state==='ISSUE');
 if(issueChange)meta={...meta,issueText:row.reason||'',issueAction:meta.issueAction||''};
 await db.prepare(`INSERT INTO tech_eval_work(scope,report_id,item_id,started,state,metadata) VALUES(?,?,?,?,?,?)
 ON CONFLICT(scope,report_id) DO UPDATE SET state=excluded.state,metadata=excluded.metadata`)
 .bind(scope,row.id,item,businessDateString(),state,remove?old.metadata:JSON.stringify({...meta,ownerId})).run();
 if(item){
  await rollWork(db);
  if(closed)await db.prepare("UPDATE tech_daily_item SET closed_at=coalesce(closed_at,CURRENT_TIMESTAMP) WHERE id=?").bind(item).run();
 }
 const event=await db.prepare("INSERT INTO tech_eval_events(scope,report_id,actor,event) VALUES(?,?,?,?)").bind(scope,row.id,actor.id,remove?"DELETE":row.status).run();
 if(issueChange){
  await db.prepare("INSERT INTO tech_eval_issue_notes VALUES(?,?,?)").bind(event.meta.last_row_id,meta.issueText,meta.issueAction).run();
  if(item&&state!=='ISSUE'&&(meta.issueText||meta.issueAction)){
   await db.prepare(`UPDATE tech_daily_update_value SET value=?,value_en=NULL,value_vi=NULL
     WHERE field_id IN (SELECT id FROM tech_daily_field WHERE field_code='issue_action')
     AND update_id IN (SELECT id FROM tech_daily_update WHERE item_id=? AND report_date=?)`)
     .bind([meta.issueText,meta.issueAction].filter(Boolean).join('\n'),item,businessDateString()).run();
  }
 }
}
