import { escapeHtml as h, html, redirect, plainText, parseCookies } from "../utils/helpers.js";
import { layout, forbiddenResponse } from "../views/layout.js";
import { getLang, t } from "../i18n/index.js";

export function manages(user,item) {
  return user.role === "admin" || user.id === item.owner_user_id || user.id === item.co_owner_user_id ||
    (user.is_lead && user.part && user.part === item.part) ||
    (!item.owner_user_id && !item.co_owner_user_id && item.created_by === user.id);
}

export const ownerSql = `CASE WHEN i.co_owner_user_id IS NULL AND instr(i.owner, ',')>0 THEN i.owner
  WHEN i.owner_user_id IS NULL THEN i.owner ELSE
  COALESCE((SELECT display_name FROM techops_users WHERE id=i.owner_user_id),i.owner)
  || COALESCE((SELECT ', ' || display_name FROM techops_users WHERE id=i.co_owner_user_id),'') END`;

// Capture the exact rows in the same transaction as the cascading delete.
const tables = {
  item:"id part category title owner owner_user_id co_owner_user_id created_by created_at closed_at",
  update:"id item_id report_date author_id created_at",
  update_value:"id update_id field_id value value_en value_vi",
  item_fixed:"item_id field_id value value_en value_vi"
};
function snapshot(table,where) {
  const pairs = tables[table].split(" ").map(k => `'${k}',${k}`).join(",");
  return `'${table}',(SELECT json_group_array(json_object(${pairs})) FROM tech_daily_${table} WHERE ${where})`;
}
export function archive(DB,user,itemId,updateId=null,requestId=null) {
  const condition = updateId ? "item_id=i.id AND id=target.id" : "item_id=i.id";
  const parts = [snapshot("update",condition),
    snapshot("update_value",`update_id IN (SELECT id FROM tech_daily_update WHERE ${condition})`)];
  if (!updateId) parts.push(snapshot("item","id=i.id"),snapshot("item_fixed","item_id=i.id"));
  const statements = [DB.prepare(`INSERT INTO tech_trash(item_id,update_id,title,actor,payload)
    SELECT i.id,${updateId ? "target.id" : "NULL"},i.title,?,json_object(${parts.join(",")})
    FROM tech_daily_item i ${updateId ? "JOIN tech_daily_update target ON target.item_id=i.id AND target.id=?" : ""}
    WHERE i.id=? AND (? IS NULL OR EXISTS(SELECT 1 FROM tech_requests WHERE id=? AND status='pending'))`)
    .bind(user.username,...(updateId?[updateId]:[]),itemId,requestId,requestId)];
  if (updateId) statements.push(DB.prepare(`INSERT OR IGNORE INTO tech_daily_item_fixed(item_id,field_id,value,value_en,value_vi)
    SELECT u.item_id,v.field_id,v.value,v.value_en,v.value_vi FROM tech_daily_update u
    JOIN tech_daily_update_value v ON v.update_id=u.id JOIN tech_daily_field f ON f.id=v.field_id
    WHERE u.id=? AND u.item_id=? AND f.field_scope='item'
    AND u.id=(SELECT MIN(id) FROM tech_daily_update WHERE item_id=?)
    AND (? IS NULL OR EXISTS(SELECT 1 FROM tech_requests WHERE id=? AND status='pending'))`).bind(updateId,itemId,itemId,requestId,requestId));
  statements.push(updateId ? DB.prepare(`DELETE FROM tech_daily_update WHERE id=? AND item_id=?
      AND (? IS NULL OR EXISTS(SELECT 1 FROM tech_requests WHERE id=? AND status='pending'))`).bind(updateId,itemId,requestId,requestId)
    : DB.prepare("DELETE FROM tech_daily_item WHERE id=?").bind(itemId),
    DB.prepare("UPDATE tech_requests SET status='approved' WHERE status='pending' AND item_id=? AND (? IS NULL OR update_id=?) AND (? IS NULL OR id=?)")
      .bind(itemId,updateId,updateId,requestId,requestId));
  return DB.batch(statements);
}

async function restore(DB,id) {
  const inserts = Object.entries(tables).map(([name,keys]) => {
    const cols = keys.split(" ");
    const values = cols.map(key => {
      const v = `json_extract(j.value,'$.${key}')`;
      return ["owner_user_id","co_owner_user_id","created_by","author_id"].includes(key)
        ? `(SELECT id FROM techops_users WHERE id=${v})` : v;
    });
    return DB.prepare(`INSERT INTO tech_daily_${name}(${cols.join(",")})
      SELECT ${values.join(",")} FROM tech_trash b,json_each(b.payload,'$.${name}') j
      WHERE b.id=? AND b.created_at>=datetime('now','-30 days')`).bind(id);
  });
  await DB.batch([...inserts,DB.prepare("DELETE FROM tech_trash WHERE id=? AND created_at>=datetime('now','-30 days')").bind(id)]);
}

export async function operations(request,env,user,path) {
  const {DB}=env, lang=getLang(request,user), L=t(lang), admin=user.role==="admin";
  const deny=()=>forbiddenResponse(user,lang,L);
  const token=parseCookies(request).session;
  if(request.method==="POST") {
    const match=path.match(/^\/ops\/([a-z-]+)\/(\d+)$/);
    if(!match) return plainText(L.notFoundTitle,404);
    const [,op,key]=match, id=Number(key);
    if(op==="session") {
      await DB.prepare("DELETE FROM techops_sessions WHERE rowid=? AND user_id=?").bind(id,user.id).run();
    } else if(op==="request") {
      const reason=String((await request.formData()).get("reason")||"").trim();
      const item=await DB.prepare("SELECT i.*,u.author_id FROM tech_daily_update u JOIN tech_daily_item i ON u.item_id=i.id WHERE u.id=?").bind(id).first();
      if(!item || !(manages(user,item) || item.author_id===user.id)) return deny();
      if(!reason || reason.length>500) return plainText(L.reason,400);
      await DB.prepare(`INSERT OR IGNORE INTO tech_requests(item_id,update_id,requester,title,reason)
        SELECT item_id,id,?,?,? FROM tech_daily_update WHERE id=?`).bind(user.id,item.title,reason,id).run();
    } else if(!admin) return deny();
    else if(op==="lead" || op==="unlead") {
      await DB.prepare(op==="lead" ? `INSERT OR REPLACE INTO tech_leads(user_id,part)
        SELECT id,part FROM techops_users WHERE id=? AND role='member' AND part IN ('SSD','Module')
        AND blocked_at IS NULL AND email_verified_at IS NOT NULL` : "DELETE FROM tech_leads WHERE user_id=?").bind(id).run();
      return redirect("/admin/users");
    } else if(op==="reject") {
      await DB.prepare("UPDATE tech_requests SET status='rejected' WHERE id=? AND status='pending'").bind(id).run();
    } else if(op==="approve") {
      const row=await DB.prepare("SELECT * FROM tech_requests WHERE id=? AND status='pending'").bind(id).first();
      if(row) await archive(DB,user,row.item_id,row.update_id,id);
    } else if(op==="restore") {
      try { await restore(DB,id); } catch { return plainText(L.restoreError,409); }
    } else return deny();
    return redirect("/ops");
  }
  if(request.method!=="GET" || path!=="/ops") return deny();
  const page=Math.max(1,parseInt(new URL(request.url).searchParams.get("page"),10)||1);
  const list=async(sql,...params)=>(await DB.prepare(sql+" LIMIT 31 OFFSET ?").bind(...params,(page-1)*30).all()).results;
  const sessions=await list("SELECT rowid AS sid,created_at,expires_at,id=? AS current FROM techops_sessions WHERE user_id=? AND datetime(expires_at)>CURRENT_TIMESTAMP ORDER BY created_at DESC",token,user.id);
  const requests=await list(`SELECT r.*,u.display_name,d.report_date FROM tech_requests r LEFT JOIN techops_users u ON u.id=r.requester
    LEFT JOIN tech_daily_update d ON d.id=r.update_id
    ${admin?"":"WHERE r.requester=?"} ORDER BY (r.status='pending') DESC,r.id DESC`,...(admin?[]:[user.id]));
  const trash=admin?await list("SELECT id,item_id,update_id,title,actor,created_at FROM tech_trash WHERE created_at>=datetime('now','-30 days') ORDER BY id DESC"):[];
  const activity=admin?await list("SELECT * FROM tech_activity ORDER BY id DESC"):[];
  const versions=admin?await list("SELECT * FROM tech_field_versions ORDER BY id DESC"):[];
  const button=(op,id,text,confirm=false)=>`<form method="post" class="inline" action="/ops/${op}/${id}" ${confirm?'onsubmit="return window.confirm(this.querySelector(\'button\').textContent)"':""}><button class="small">${h(text)}</button></form>`;
  const section=(title,rows,render)=>`<section class="card"><h3>${h(title)}</h3>${rows.slice(0,30).map(r=>`<div class="ops-row"><time class="muted">${h(r.created_at)} UTC</time> ${render(r)}</div>`).join("")||h(L.emptyOps)}</section>`;
  const body=`<h2>${h(L.ops)}</h2>
    ${admin?`<a href="/admin/users">${h(L.navUserApprovals)}</a>`:""}
    ${section(L.requests,requests,r=>`${h(r.display_name||"-")} · <a href="/daily-items/${r.item_id}#report-${r.update_id}">${h(r.title)}</a> ${h(r.report_date||"")} #${r.update_id} · ${h(r.reason)} · ${h(L[r.status])}
      ${admin&&r.status==="pending"?button("approve",r.id,L.approveDelete,true)+button("reject",r.id,L.rejectRequest):""}`)}
    ${admin?section(L.trash,trash,r=>`${h(r.actor)} · ${h(r.title)} #${r.item_id} ${r.update_id?" / #"+r.update_id:""} ${button("restore",r.id,L.restore)}`):""}
    ${section(L.sessions,sessions,r=>`→ ${h(r.expires_at)} UTC ${r.current?h(L.currentSession):button("session",r.sid,L.endSession)}`)}
    ${admin?section(L.activity,activity,r=>`${h(r.actor)} · ${h(r.action)} ${h(r.target)}
      ${r.entity?`<details><summary>${h(r.entity)} #${r.id}</summary>
      ${[[L.oldData,r.before_data],[L.newData,r.after_data]].filter(([,v])=>v).map(([label,v])=>`<strong>${h(label)}</strong><pre style="white-space:pre-wrap;overflow-wrap:anywhere">${h(JSON.stringify(JSON.parse(v),null,2))}</pre>`).join("")}</details>`:""}`)+section(L.versions,versions,r=>h([r.code,r.label,r.label_en,r.label_vi,r.input_type].filter(Boolean).join(" · "))):""}
    ${page>1?`<a href="?page=${page-1}">←</a>`:""} ${page}
    ${[requests,trash,sessions,activity,versions].some(rows=>rows.length>30)?`<a href="?page=${page+1}">→</a>`:""}`;
  return html(layout({title:L.ops,user,lang,activeNav:"ops",body}));
}
