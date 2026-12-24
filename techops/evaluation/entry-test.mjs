import assert from "node:assert/strict";
import {openLocal} from "../src/utils/local-db.mjs";
import worker from "../worker.js";
import {build} from "esbuild";
import fs from "node:fs";
delete process.env.PREVIEW_DB;
const {db,DB,dbPath}=openLocal(true);
assert.equal(dbPath,":memory:");
db.exec(`INSERT INTO techops_sessions(id,user_id,expires_at) SELECT 'eval-admin',id,datetime('now','+1 day') FROM techops_users WHERE role='admin' LIMIT 1;
INSERT INTO techops_users(username,password_hash,password_salt,display_name,role,email_verified_at,part)
VALUES('eval-member','x','x','Member','member',datetime('now'),'Module');
INSERT INTO techops_sessions(id,user_id,expires_at) SELECT 'eval-member',id,datetime('now','+1 day') FROM techops_users WHERE username='eval-member';
INSERT INTO tech_eval_permissions(user_id,role) SELECT id,'editor' FROM techops_users WHERE username='eval-member';`);
async function api(name,part,body,member=false,status=200){
 const response=await worker.fetch(new Request("http://localhost/api/evaluation/"+name,{
  method:body?"POST":"GET",headers:{cookie:"session=eval-"+(member?"member":"admin"),origin:"http://localhost","content-type":"application/json","X-Eval-Part":part},
  body:body?JSON.stringify(body):undefined
 }),{DB,LAN_MODE:true,ALLOW_ALL_IPS:true,MES_URL:'https://mock.invalid'},{});
 const result=await response.json();
 assert.equal(response.status,status,name+" "+JSON.stringify(result).slice(0,200));
 return result;
}
const realFetch=globalThis.fetch;
try {
 globalThis.fetch=async (url,init)=>{
   assert.equal(url,'https://mock.invalid');
   const id=init.body.get('MSG').match(/PARAM=\(([^)]+)\)/)[1];
   const page={STATUS:'PASS',PAGES:1,PAGENUM:1,COLUMNS:['OBJECT_ID','LOT_ID','PROD_ID','EVENT_NAME','EVENT_TMSTP','CHIP_QTY','STEP_SEQ'],RESULT:[['1',id,'TEST111111111','TrackIn','2026-10-01 12:05:00',20,'M130']]};
   return Response.json({status:'PASS',msg:JSON.stringify(page)});
 };
 const mes=await api("mes-sync?batch=1","mdl",{lotIds:["LOT001","LOT002"]},true);
 assert.deepEqual(mes.summaries.map(r=>r.lotId),["LOT001","LOT002"]);
 assert.equal(mes.summaries[0].partNumber,'TEST111111111');
 const demo=await api("mass-reports","mdl",{evaluationNo:"MOCK",evaluationType:"2K",product:"Test",startStep:"SMT",lots:["LOT001","LOT002"].map(lotNo=>({lotNo,partNo:"TEST111111111",quantity:20}))},false,201);
 const endpoint="mes-sync?reportId="+demo.report.id;
 assert.equal((await api(endpoint,"mdl")).summaries.length,0);
 const sync=await api(endpoint,"mdl",{},true);
 assert.equal(sync.summaries.length,2);
 assert.equal(sync.summaries[0].currentStep,"M130");
 assert.ok(sync.summaries[0].syncedAt);
 assert.deepEqual((await api(endpoint,"mdl")).summaries,sync.summaries);
}finally{globalThis.fetch=realFetch}
const lane={kind:"lane",code:"LN8",label:"LINE-8"};
await api("catalog","mdl",lane);
assert(!(await api("catalog","ssd")).items.some(x=>x.code===lane.code));
const machines=await api("catalog","mdl",{kind:"equipment",code:"EQ1",label:"Machine",laneCode:"LN8"});
assert.equal(machines.items.find(x=>x.code==="EQ1").laneLabel,lane.label);
for(const member of [false,true]){
 const res=await worker.fetch(new Request("http://localhost/tasks?section=settings",{headers:{cookie:"session=eval-"+(member?"member":"admin")}}),{DB,LAN_MODE:true,ALLOW_ALL_IPS:true,MES_URL:'https://mock.invalid'},{});
 const html=await res.text();
 assert.equal(html.includes("/evaluation/app?section=settings"),!member);
 assert.equal(html.includes("/tasks?section=settings"),!member);
}
const draft={evaluationNo:"A-1",classification:"NEW LINE",evaluationType:"FQ",product:"Test",lane:lane.label,linkKey:"Trial",targets:JSON.stringify([{line:"L",machine:"M1"},{line:"L",machine:"M2"}])};
const rows=["AAA","BBB"].map(lotNo=>({lotNo,partNo:"TEST111111111",quantity:20}));
await api("manual-batch","ssd",{...draft,rows},true,201);
assert.equal(db.prepare("SELECT COUNT(*) n FROM mdl_qeval_evaluations").get().n,2);
assert.equal(db.prepare("SELECT COUNT(*) n FROM ssd_qeval_evaluations").get().n,0);
const saved=(await api("evaluations","mdl")).evaluations;
assert.equal(saved.length,2);assert.equal(saved[0].linkKey,"Trial");assert.equal(JSON.parse(saved[0].targets).length,2);
await api("manual-batch","mdl",{...draft,rows:[{...rows[0],lotNo:"CCC"},rows[0]]},true,400);
assert.equal((await api("evaluations","mdl")).evaluations.length,2);
assert.equal((await api("evaluations","ssd")).evaluations.length,0);
const standalone=await api("manual","mdl",{...draft,lotCurrent:"DDD",quantity:10,classification:"EQUIPMENT MOVE",product:"",linkKey:"",targets:JSON.stringify([{machine:"M4"}])},false,201);
assert.equal(standalone.evaluation.linkKey,"");
const mass=await api("mass-reports","mdl",{...draft,evaluationType:"3K",startStep:"SMT",lots:rows},false,201);
assert.equal(mass.report.linkKey,"Trial");
assert.equal((await api("mass-reports","ssd")).reports.length,0);
assert.equal(db.prepare("PRAGMA foreign_key_check").all().length,0);
db.close();
fs.mkdirSync("outputs/eval-test",{recursive:true});
await build({entryPoints:["evaluation/app/components/Entry.tsx"],bundle:true,platform:"node",format:"esm",jsx:"automatic",outfile:"outputs/eval-test/entry.mjs"});
const {parseLots}=await import("../outputs/eval-test/entry.mjs");
assert.equal(parseLots("a1,b2 c3\nd4").length,4);
assert.equal(parseLots("PN1\tA1\t50")[0].quantity,50);
assert.throws(()=>parseLots("A1 a1"));
console.log("Q-Eval department, catalog, linking, batch rollback and paste checks passed");
