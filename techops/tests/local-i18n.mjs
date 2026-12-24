import { DatabaseSync } from "node:sqlite";
import { fieldCsv, parseFieldCsv } from "../src/modules/daily/daily-field-csv.js";
import assert from "node:assert/strict";
import { openLocal, migrate, lanPath } from "../src/utils/local-db.mjs";
import { LANGS, DICTIONARY, t } from "../src/i18n/index.js";
import worker from "../worker.js";

process.env.PREVIEW_DB = lanPath;
assert.throws(() => openLocal(true), /must be separate/);
delete process.env.PREVIEW_DB;
const { db, DB, dbPath } = openLocal(true);
assert.equal(dbPath, ":memory:");
const env = { DB, LAN_MODE: true, ALLOW_ALL_IPS: true };
db.exec(`INSERT INTO techops_sessions (id,user_id,expires_at)
  SELECT 'test',id,datetime('now','+1 day') FROM techops_users WHERE role='admin' LIMIT 1`);
const request = (path, lang, body) => worker.fetch(new Request("http://localhost" + path, {
  headers: { cookie: "session=test" + (lang ? "; lang=" + lang : ""), "CF-Connecting-IP":"127.0.0.1" },
  method: body ? "POST" : "GET", body
}), env, {});
const field = db.prepare("SELECT id FROM tech_daily_field WHERE label='분류'").get().id;
const item = db.prepare("INSERT INTO tech_daily_item(part,title) VALUES ('SSD','TEST')").run().lastInsertRowid;
const routes = ["/ops","/login","/signup","/forgot-password","/daily-reports","/daily-items","/daily-items/"+item,
  "/daily-fields","/daily-fields/"+field,"/daily-fields/import","/master","/tasks","/lot-tracker","/admin/users","/evaluation/app"];
for (const lang of LANGS) {
  for (const [key, entry] of Object.entries(DICTIONARY)) assert.ok(entry[lang] != null, key);
  for (const path of routes) {
    const res = await request(path, lang);
    const html = await res.text();
    assert.equal(res.status, 200, path);
    assert.ok(html.includes(`lang="${lang}"`), path);
    for (const [,script] of html.matchAll(/<script>([\s\S]*?)<\/script>/g)) new Function(script);
    if (path === "/daily-fields") assert.ok(html.includes(t(lang).uiSaveDesign));
    if (path === "/daily-reports") assert.ok(html.includes(t(lang).uiCreateTask));
    if (path === "/admin/users") assert.ok(html.includes(t(lang).uiAddUser));
  }
}
db.exec("UPDATE techops_users SET preferred_lang='vi'");
assert.match(await (await request("/daily-fields")).text(), /lang="vi"/);
assert.match(await (await request("/daily-fields","en")).text(), /lang="en"/);
// Exercise the generated form guard using plain event fixtures, without a browser.
const detailHtml=await (await request("/daily-items/"+item,"vi")).text();
assert.ok(detailHtml.includes('class="daily-back"><a href="/daily-reports"'));
assert.match(detailHtml,/<div class="shell">\s*<button [^>]*id="nav-toggle"/);
assert.match(detailHtml,/#nav-toggle \{\s*position:fixed; top:14px; left:12px; right:auto/);
const guard=[...detailHtml.matchAll(/<script>([\s\S]*?)<\/script>/g)].find(m=>m[1].includes("const changedForms"))[1];
const fieldInput={name:"field_1",type:"text",value:""};
function fixture(path,elements=[]) {
  return {elements,action:"http://localhost"+path,method:"post",dataset:{},append(){},closest(){return null;},
    addEventListener(type,fn){this[type]=fn;}};
}
const progress=fixture("/daily-items/1/updates",[fieldInput]),remove=fixture("/daily-items/1/delete");
const win=fixture("/");
const doc={forms:[progress,remove],querySelector(){return null;},createElement(){return {};}};
new Function("window","document","sessionStorage",guard)(win,doc,new Map());
function warns(){let blocked=false;win.beforeunload({preventDefault(){blocked=true;}});return blocked;}
assert.equal(warns(),false);
progress.input({target:fieldInput,isTrusted:false});
assert.equal(warns(),false);
fieldInput.value="hello";
progress.input({target:fieldInput,isTrusted:true});
assert.equal(warns(),true);
fieldInput.value="";
progress.input({target:fieldInput,isTrusted:true});
assert.equal(warns(),false);
fieldInput.value="next";
progress.input({target:fieldInput,isTrusted:true});
remove.submit({defaultPrevented:true});
assert.equal(warns(),true);
remove.submit({defaultPrevented:false});
assert.equal(warns(),false);
const post = (path, data) => request(path, "vi", new URLSearchParams(data));
const update = `/daily-items/${item}/updates`;
assert.equal((await post(update, {})).status, 400);
const requiredId = db.prepare("INSERT INTO tech_daily_field(label,label_vi,input_type,sort_order,is_required,field_scope) VALUES ('필수','Bắt buộc','text',990,1,'update')").run().lastInsertRowid;
const rejected = await post(update, {});
assert.equal(rejected.status, 400);
assert.ok((await rejected.text()).includes("Bắt buộc"));
db.prepare("DELETE FROM tech_daily_field WHERE id=?").run(requiredId);
assert.equal((await post("/daily-items/new", {part:"SSD",category:"invalid",title:"Test"})).status, 400);
db.prepare("UPDATE tech_daily_item SET closed_at=datetime('now') WHERE id=?").run(item);
assert.equal((await post(update, {})).status, 409);
assert.ok(!(await (await request("/daily-items/"+item,"vi")).text()).includes(`action="${update}"`));
db.prepare("UPDATE tech_daily_item SET closed_at=NULL WHERE id=?").run(item);
const id = db.prepare("INSERT INTO tech_daily_update(item_id,report_date) VALUES (?,date('now'))").run(item).lastInsertRowid;
db.prepare("INSERT INTO tech_daily_update_value(update_id,field_id,value) VALUES (?,?,'평가')").run(id,field);
assert.equal((await post(update+"/"+id+"/delete",{})).status,302);
assert.equal(db.prepare("SELECT value FROM tech_daily_item_fixed WHERE item_id=? AND field_id=?").get(item,field).value,"평가");
assert.ok(!db.prepare("SELECT 1 FROM tech_daily_update WHERE id=?").get(id));

const setOption = db.prepare("UPDATE tech_daily_field_option SET value_en=?,value_vi=? WHERE field_id=? AND value='평가'");
setOption.run("Test option","Đánh giá thử",field);
const csv = await (await request("/daily-fields/export","en")).text();
const rows = parseFieldCsv(csv);
assert.ok(rows.some(row=>row[9]==="Test option" && row[10]==="Đánh giá thử"));
setOption.run(null,null,field);
for (const source of [csv,fieldCsv(rows.map(row=>row.slice(0,11))),fieldCsv(rows.map(row=>row.slice(0,9)))]) {
  const form = new FormData();
  form.set("confirm","1");
  form.set("csv",source);
  const imported = await request("/daily-fields/import","en",form);
  assert.ok((await imported.text()).includes(t("en").fieldTransferWords[5]));
  const html = await (await request("/daily-reports","vi")).text();
  assert.match(html, /value="평가"[^>]*>Đánh giá thử<\/option>/);
  assert.equal(db.prepare("SELECT value_vi FROM tech_daily_field_option WHERE field_id=? AND value='평가'").get(field).value_vi,"Đánh giá thử");
}
const old = new DatabaseSync(":memory:");
old.exec(`CREATE TABLE tech_daily_field(id INTEGER PRIMARY KEY,label TEXT,is_required INTEGER);
  INSERT INTO tech_daily_field VALUES(1,'Trạng thái',0),(2,'Nội bộ',0),(3,'Part No',0);
  CREATE TABLE tech_daily_field_option(id INTEGER,value_en TEXT);
  CREATE TABLE tech_daily_update_value(id INTEGER,value TEXT);
  INSERT INTO tech_daily_update_value VALUES (1,'Đánh giá 평가');
  CREATE TABLE techops_users(id INTEGER PRIMARY KEY,display_name TEXT,role TEXT,part TEXT);
  CREATE TABLE tech_daily_update(id INTEGER PRIMARY KEY,item_id INTEGER,report_date TEXT);
  CREATE TABLE tech_daily_item(id INTEGER PRIMARY KEY,owner TEXT);
  INSERT INTO techops_users(id,display_name) VALUES(1,'A'),(2,'B'),(3,'B');
  INSERT INTO tech_daily_item VALUES(1,'A'),(2,'B');`);
migrate(old);
migrate(old);
assert.equal(old.prepare("SELECT value FROM tech_daily_update_value").get().value,"Đánh giá 평가");
old.prepare("SELECT is_required,show_in_card,card_position,field_scope,label_en,label_vi FROM tech_daily_field");
old.prepare("SELECT value_en,value_vi FROM tech_daily_field_option");
assert.deepEqual(old.prepare("SELECT field_code FROM tech_daily_field ORDER BY id").all().map(f=>f.field_code), ["status","custom_2","part_number"]);
assert.deepEqual(old.prepare("SELECT owner_user_id FROM tech_daily_item ORDER BY id").all().map(x=>x.owner_user_id), [1,null]);
old.close();
db.exec(`UPDATE tech_daily_field SET label='R1',label_vi='Tình hình',label_en='State' WHERE field_code='status';
  UPDATE tech_daily_field SET label='R2',label_en='Group',label_vi='Đơn vị' WHERE field_code='department';`);
const statusId = db.prepare("SELECT id FROM tech_daily_field WHERE field_code='status'").get().id;
assert.equal((await post(update,{[`field_${statusId}`]:"COMPLETED"})).status,302);
assert.ok((await (await request("/daily-items","vi")).text()).includes("Hoàn thành"));
db.exec(`INSERT INTO techops_users(username,password_hash,password_salt,display_name,email_verified_at)
  VALUES ('viewer','x','x','Viewer',datetime('now')),('waiting','x','x','Waiting',NULL);
  INSERT INTO techops_sessions(id,user_id,expires_at) SELECT 'viewer',id,datetime('now','+1 day') FROM techops_users WHERE username='viewer'`);
const member = db.prepare("SELECT id FROM techops_users WHERE username='viewer'").get().id;
const waiting = db.prepare("SELECT id FROM techops_users WHERE username='waiting'").get().id;
const session = () => worker.fetch(new Request("http://localhost/api/evaluation/auth/session",{headers:{cookie:"session=viewer"}}),env,{});
const change = access => post(`/admin/users/${member}/evaluation`,{access});
assert.equal((await (await session()).json()).user.role,"viewer");
assert.equal((await change("editor")).status,302);
assert.equal((await (await session()).json()).user.role,"editor");
assert.equal((await change("admin")).status,400);
assert.equal((await post(`/admin/users/${waiting}/evaluation`,{access:"editor"})).status,400);
assert.equal((await change("rejected")).status,302);
assert.equal((await session()).status,403);
const denied = await worker.fetch(new Request("http://localhost/tasks", {headers:{cookie:"session=viewer; lang=vi"}}),env,{});
assert.equal(denied.status,403);
assert.ok((await denied.text()).includes(t("vi").evalDenied));
assert.equal((await request("/tasks?section=users","vi")).headers.get("location"),"/admin/users");
assert.equal((await change("viewer")).status,302);
assert.equal((await session()).status,200);
assert.ok(rows.every(row => row[11]));
const renamedCsv = await post("/daily-fields/import",{confirm:"1",csv});
assert.ok((await renamedCsv.text()).includes(t("vi").fieldTransferWords[5]));
assert.equal(db.prepare("SELECT label FROM tech_daily_field WHERE field_code='department'").get().label,"R2");
db.exec("UPDATE techops_users SET part='SSD' WHERE username='viewer'");
const assigned = {part:"SSD", category:"평가", title:"Assignment", owner_user_id:member};
assert.equal((await post("/daily-items/new",assigned)).status,302);
assert.equal(db.prepare("SELECT owner_user_id FROM tech_daily_item WHERE title='Assignment'").get().owner_user_id,member);
assert.equal((await post("/daily-items/new",{...assigned,co_owner_user_id:member})).status,400);
assert.equal((await post(`/admin/users/${member}/revoke`,{})).status,302);
const account = db.prepare("SELECT email_verified_at,blocked_at FROM techops_users WHERE id=?");
assert.ok(account.get(member).email_verified_at && account.get(member).blocked_at);
assert.ok(!account.get(waiting).email_verified_at && !account.get(waiting).blocked_at);
assert.equal((await post("/daily-items/new",assigned)).status,400);
assert.equal((await post(`/admin/users/${member}/approve`,{})).status,302);
assert.ok(account.get(member).blocked_at);
assert.equal((await post(`/admin/users/${member}/unblock`,{})).status,302);
assert.equal(account.get(member).blocked_at,null);
for (const target of [member,waiting]) {
  if (target===member) db.prepare("UPDATE techops_users SET role='admin' WHERE id=?").run(member);
  assert.equal((await post(`/admin/users/${target}/revoke`,{})).status,302);
  assert.ok(account.get(target).blocked_at);
  assert.equal((await post(`/admin/users/${target}/unblock`,{})).status,302);
  assert.equal(account.get(target).blocked_at,null);
}
assert.equal(account.get(waiting).email_verified_at,null);
// Reproduce a legacy code collision without touching a second database.
db.exec("INSERT INTO tech_daily_field(field_code,label,input_type,sort_order) VALUES ('custom_999','Local','text',800)");
const foreign=fieldCsv([["Foreign","Other DB","","text","901","","","","","","","custom_999"]]);
await post("/daily-fields/import",{confirm:"1",csv:foreign});
assert.equal(db.prepare("SELECT sort_order FROM tech_daily_field WHERE field_code='custom_999'").get().sort_order,800);
db.exec("INSERT INTO tech_daily_field(label) VALUES ('Unique new field')");
assert.match(db.prepare("SELECT field_code FROM tech_daily_field WHERE label='Unique new field'").get().field_code,/^custom_[a-f0-9]{32}$/);

db.exec(`UPDATE techops_users SET role='member',part='Module' WHERE username='viewer';
  INSERT INTO techops_sessions(id,user_id,expires_at) SELECT 'member-test',id,datetime('now','+1 day') FROM techops_users WHERE username='viewer'`);
const asMember = (path,data) => worker.fetch(new Request("http://localhost"+path,{
  headers:{cookie:"session=member-test; lang=vi"},method:data?"POST":"GET",body:data?new URLSearchParams(data):null
}),env,{});
assert.equal((await asMember(`/daily-items/${item}/close`,{})).status,403);
assert.equal((await post(`/ops/lead/${member}`,{})).status,302);
assert.equal((await asMember(`/daily-items/${item}/close`,{})).status,403);
db.prepare("UPDATE techops_users SET part='SSD' WHERE id=?").run(member);
assert.equal((await asMember(`/daily-items/${item}/close`,{})).status,403);
assert.equal((await post(`/ops/lead/${member}`,{})).status,302);
assert.equal((await asMember(`/daily-items/${item}/close`,{})).status,302);
assert.equal((await asMember(`/daily-items/${item}/reopen`,{})).status,302);
assert.equal((await post(`/ops/unlead/${member}`,{})).status,302);
assert.equal((await asMember(`/daily-items/${item}/close`,{})).status,403);
const owned=db.prepare("SELECT id FROM tech_daily_item WHERE title='Assignment'").get().id;
const ownedPath=`/daily-items/${owned}`;
for(let i=0;i<2;i++) {
  assert.equal((await asMember(ownedPath+"/close",{})).status,302);
  assert.ok(db.prepare("SELECT closed_at FROM tech_daily_item WHERE id=?").get(owned).closed_at);
}
assert.equal((await asMember(ownedPath+"/reopen",{})).status,302);
const report=db.prepare("INSERT INTO tech_daily_update(item_id,report_date,author_id) VALUES (?,date('now'),?)").run(owned,member).lastInsertRowid;
db.prepare("INSERT INTO tech_daily_update_value(update_id,field_id,value) VALUES (?,?,'COMPLETED')").run(report,statusId);
assert.equal((await asMember(`/ops/request/${report}`,{reason:"Wrong entry"})).status,302);
const ticket=db.prepare("SELECT id FROM tech_requests WHERE update_id=?").get(report).id;
assert.equal((await asMember(`/ops/approve/${ticket}`,{})).status,403);
assert.equal((await post(`/ops/approve/${ticket}`,{})).status,302);
const findReport=()=>db.prepare("SELECT value FROM tech_daily_update_value WHERE update_id=?").get(report);
assert.equal(findReport(),undefined);
const trashId=()=>db.prepare("SELECT id FROM tech_trash WHERE item_id=? ORDER BY id DESC").get(owned).id;
assert.equal((await asMember(`/ops/restore/${trashId()}`,{})).status,403);
assert.equal((await post(`/ops/restore/${trashId()}`,{})).status,302);
assert.equal(findReport().value,"COMPLETED");
assert.equal((await post(ownedPath+"/delete",{})).status,302);
assert.equal(findReport(),undefined);
assert.equal((await post(`/ops/restore/${trashId()}`,{})).status,302);
assert.equal(findReport().value,"COMPLETED");
assert.equal(db.prepare("SELECT owner_user_id FROM tech_daily_item WHERE id=?").get(owned).owner_user_id,member);
assert.equal(db.prepare("PRAGMA foreign_key_check").all().length,0);
assert.ok((await (await request("/ops","vi")).text()).includes("Wrong entry"));
assert.equal((await asMember("/daily-reports?mine=1")).status,200);
const editPath=ownedPath+"/updates/"+report+"/edit";
const editForm={submission:"once", [`field_${statusId}`]:"IN_PROGRESS"};
assert.equal((await asMember(editPath,editForm)).status,302);
assert.equal(findReport().value,"IN_PROGRESS");
assert.equal((await asMember(editPath,editForm)).status,409);
assert.equal((await asMember(ownedPath+"?edit="+report)).status,200);
const createForm={...assigned,submission:"single-create",title:"Unique submission",owner_user_id:""};
assert.equal((await post("/daily-items/new",createForm)).status,302);
assert.equal((await post("/daily-items/new",createForm)).status,409);
assert.equal(db.prepare("SELECT COUNT(*) n FROM tech_daily_item WHERE title='Unique submission'").get().n,1);
assert.equal((await post(ownedPath+"/close",{})).status,302);
assert.equal((await asMember(editPath,editForm)).status,409);
assert.equal((await post(ownedPath+"/delete",{})).status,302);
assert.equal((await post(`/ops/restore/${trashId()}`,{})).status,302);
assert.ok(db.prepare("SELECT closed_at FROM tech_daily_item WHERE id=?").get(owned).closed_at);
assert.equal(findReport().value,"IN_PROGRESS");
assert.equal((await asMember("/ops")).status,200);
assert.ok(!(await (await asMember("/ops")).text()).includes(t("vi").trash));
assert.ok(db.prepare("SELECT id FROM tech_activity WHERE target=?").get(editPath));
const concurrent=Array.from({length:12},(_,i)=>post("/daily-items/new",{...createForm,submission:"burst-"+i,title:"Burst "+i}));
assert.ok((await Promise.all(concurrent)).every(r=>r.status===302));
assert.equal(db.prepare("SELECT COUNT(*) n FROM tech_daily_item WHERE title LIKE 'Burst %'").get().n,12);
assert.ok(!(await (await request("/ops","vi")).text()).includes("/ops/assign/"));
assert.equal((await post(`/ops/assign/${item}`,{owner_user_id:member})).status,403);
const history = () => ["item","update","update_value","item_fixed"].map(table=>db.prepare("SELECT * FROM tech_daily_"+table+" ORDER BY rowid").all());
const before = history();
const apply = () => post("/daily-fields/apply-standard",{});
assert.equal((await apply()).status,302);
const counts = () => ["field","field_option"].map(table=>db.prepare("SELECT COUNT(*) AS n FROM tech_daily_"+table).get().n);
const once = counts();
assert.equal((await apply()).status,302);
assert.deepEqual(counts(),once);
assert.deepEqual(history(),before);
const standardCsv = await (await request("/daily-fields/export","en")).text();
const restored = await (await post("/daily-fields/import",{confirm:"1",csv:standardCsv})).text();
assert.ok(restored.includes(t("vi").fieldTransferWords[5]),restored.match(/Lỗi[^<]+/g)?.join(" "));
db.close();
console.log(`${routes.length * LANGS.length} localized page renders and local SQLite checks passed`);
