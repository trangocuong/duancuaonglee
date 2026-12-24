import assert from "node:assert/strict";
import { once } from "node:events";
import { openLocal } from "../src/utils/local-db.mjs";
import { createLanServer } from "../src/utils/lan-server.mjs";
import { lanPeer } from "../src/utils/lan-helpers.js";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";

const dir=fs.mkdtempSync(path.join(os.tmpdir(),"ops-lan-"));
const file=path.join(dir,"fresh.db");
execFileSync(process.execPath,["--input-type=module","-e","import {openLocal} from './src/utils/local-db.mjs'; openLocal(false).db.close()"],{env:{...process.env,DB_PATH:file}});
process.env.PREVIEW_DB=file;
const {db,DB}=openLocal(true);
const server=createLanServer(DB);
server.listen(0,"127.0.0.1");
await once(server,"listening");
const base="http://127.0.0.1:"+server.address().port;
const localFetch=globalThis.fetch;
globalThis.fetch=(url,opts)=>{
  assert.equal(new URL(url).origin,base,"External request");
  return localFetch(url,opts);
};
const send=(url,body,cookie="")=>fetch(base+url,{method:body?"POST":"GET",body:body?new URLSearchParams(body):undefined,headers:{cookie,origin:base},redirect:"manual",signal:AbortSignal.timeout(25000)});
const check=async(res,status)=>{assert.equal(res.status,status);await res.arrayBuffer();};
const logins=[];
try {
  assert.equal(lanPeer("107.5.2.8",[]),false);
  assert.equal(lanPeer("107.5.2.8",[{address:"107.5.2.7",netmask:"255.255.255.0"}]),true);
  assert.equal(db.prepare("SELECT COUNT(*) n FROM techops_users").get().n,0);
  await check(await send("/signup",{}),303);
  const setup=await (await send("/setup")).text();
  const setup_token=setup.match(/name="setup_token" value="([^"]+)"/)[1];
  const admin={username:"offline",password:crypto.randomUUID()};
  await check(await send("/setup",{...admin,setup_token,display_name:"Offline"}),302);
  await check(await send("/setup"),403);
  const adminLogin=await send("/login",admin);
  const cookie=adminLogin.headers.get("set-cookie").split(";")[0];
  await check(adminLogin,302);
  await check(await send("/api/ops/events"),204);
  assert.throws(()=>db.exec("UPDATE techops_users SET blocked_at=CURRENT_TIMESTAMP WHERE role='admin'"),/last active admin/);
  const events=await send("/api/ops/events",null,cookie);
  const reader=events.body.pipeThrough(new TextDecoderStream()).getReader();
  assert.match((await reader.read()).value,/"pending":0/);
  await check(await send("/signup",{username:"testuser",password:crypto.randomUUID(),display_name:"Test"}),302);
  assert.match((await reader.read()).value,/"pending":1/);
  const id=db.prepare("SELECT id FROM techops_users WHERE username='testuser'").get().id;
  await check(await send("/admin/users/"+id+"/approve",{},cookie),302);
  assert.match((await reader.read()).value,/"pending":0/);
  await reader.cancel();
  const history=db.prepare("SELECT * FROM tech_activity WHERE entity='techops_users' AND action='UPDATE' ORDER BY id DESC").get();
  assert.equal(history.actor,"offline");
  assert.equal(JSON.parse(history.before_data).email_verified_at,null);
  assert.ok(JSON.parse(history.after_data).email_verified_at);
  assert.doesNotMatch(history.after_data,/password|salt|token/i);
  await check(await send("/forgot-password",{username:"offline"}),200);
  assert.equal(db.prepare("SELECT COUNT(*) n FROM techops_password_resets").get().n,0);
  for(let i=0;i<24;i++){
    const name="client-"+i;
    const uid=db.prepare("INSERT INTO techops_users(username,display_name,password_hash,password_salt,email_verified_at,part) VALUES (?,?,'x','x',CURRENT_TIMESTAMP,'SSD')").run(name,name).lastInsertRowid;
    db.prepare("INSERT INTO techops_sessions(id,user_id,expires_at) VALUES (?,?,datetime('now','+1 hour'))").run(name,uid);
    logins.push("session="+name);
  }
  const second=await send("/login",admin);
  const otherCookie=second.headers.get("set-cookie").split(";")[0];
  await check(second,302);
  const password=crypto.randomUUID();
  await check(await send("/api/user/change-password",{current_password:admin.password,new_password:password,confirm_password:password},cookie),200);
  await check(await send("/ops",null,otherCookie),302);
  await check(await send("/ops",null,cookie),200);
  const evaluate=lotNo=>fetch(base+"/api/evaluation/evaluations",{method:"POST",headers:{cookie,origin:base,"content-type":"application/json"},
    body:JSON.stringify({evaluationType:"PFQ",lotNo,product:"Test"})});
  db.exec(`CREATE TRIGGER fail_log BEFORE INSERT ON qeval_evaluation_logs WHEN NEW.lot_no='ROLLBACK'
    BEGIN SELECT RAISE(ABORT,'synthetic log failure'); END;`);
  const [fail,success]=await Promise.all([evaluate("ROLLBACK"),evaluate("SAVE")]);
  assert.equal(fail.status,400);
  assert.equal(success.status,201);
  assert.deepEqual(db.prepare("SELECT lot_no FROM qeval_evaluations").all().map(x=>x.lot_no),["SAVE"]);
  const evalChanges=db.prepare("SELECT after_data FROM tech_activity WHERE entity='qeval_evaluations'").all();
  assert.deepEqual(evalChanges.map(r=>JSON.parse(r.after_data).lot_no),["SAVE"]);
  const start=performance.now();
  const times=[];
  await Promise.all(logins.map(async(session,i)=>{
    for(let n=0;n<4;n++){
      const begin=performance.now();
      const title="LAN-"+i+"-"+n;
      const result=await send("/daily-items/new",{title,part:"SSD",category:"평가",submission:title},session);
      const location=result.headers.get("location");
      await check(result,302);
      const detail=await send(location,null,session);
      assert.equal(detail.status,200);
      assert.ok((await detail.text()).includes(title));
      times.push(performance.now()-begin);
    }
  }));
  const elapsed=performance.now()-start;
  const rows=db.prepare("SELECT target,actor,after_data FROM tech_activity WHERE entity='tech_daily_item' AND action='INSERT'").all();
  assert.equal(rows.length,96);
  for(const row of rows) assert.equal(row.actor,"client-"+JSON.parse(row.after_data).title.split("-")[1]);
  assert.equal(db.prepare("PRAGMA foreign_key_check").all().length,0);
  console.log("24 HTTP clients, 96 writes + 96 reads, elapsed",Math.round(elapsed),"ms, p95 pair",Math.round(times.sort((a,b)=>a-b)[91]),"ms");
} finally {
  globalThis.fetch=localFetch;
  server.close();server.closeAllConnections();
  db.close();
  fs.rmSync(dir,{recursive:true,force:true});
}
