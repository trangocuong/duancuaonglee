import assert from "node:assert/strict";
import {openLocal} from "../src/utils/local-db.mjs";
import {numberBase,availableNumber} from "../src/modules/evaluation-number.js";
assert.equal(numberBase("DOE",new Date("2026-12-24T17:00:00Z")),"DOE-261225");
assert.equal(numberBase("DOE",new Date("2026-12-24T16:59:59Z")),"DOE-261224");
assert.equal(availableNumber("DOE-261225",["DOE-261225","DOE-261225-02"]),"DOE-261225-03");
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
async function api(name,part,body,member=false,status=200,method=body?"POST":"GET"){
 const response=await worker.fetch(new Request("http://localhost/api/evaluation/"+name,{
  method,headers:{cookie:"session=eval-"+(member?"member":"admin"),origin:"http://localhost","content-type":"application/json","X-Eval-Part":part},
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
 const {summarizeLotEvents}=await import('../src/modules/lot/lot-tracker.js');
 const again=summarizeLotEvents(['TrackIn','TrackOut','TrackIn'].map((eventName,i)=>({
   eventName,step:'M130',qty:String(100-i),dateTime:'2026-10-01 12:0'+(4-i)+':00',comment:''
 })), 'LOT001.xls');
 assert.equal(again.interface.in,'100');
 assert.equal(again.interface.out,'');
 assert.equal(again.steps.M130.length,2);
 const mock=globalThis.fetch;
 let calls=0;
 globalThis.fetch=async(url,init)=>{
   calls++;
   const result=await (await mock(url,init)).json();
   const page=JSON.parse(result.msg);
   if(page.RESULT[0][1]==='LOT001'){
     page.COLUMNS.push('PARENT_EVENT_OBJECT_ID','RELATED_LOT_ID','LAST_EVENT_OBJECT_ID');
     page.RESULT=[['3','LOT001','TEST','Terminated','2026-10-01 12:06:00',0,'M033','','','2'],
       ['2','LOT001','TEST','Merge','2026-10-01 12:06:00',0,'M033','A','LOT002','1']];
   }
   return Response.json({status:'PASS',msg:JSON.stringify(page)});
 };
 await api(endpoint,'mdl',{},true);
 assert.equal(calls,0);
 const forced=await api(endpoint+'&refresh=1','mdl',{},true);
 assert.equal(calls,2);
 assert.equal(forced.summaries[0].mergedInto,'LOT002');
 assert.deepEqual((await api(endpoint,'mdl')).summaries,forced.summaries);
 globalThis.fetch=async()=>Response.json({status:'PASS',msg:'{"PAGES":2,"PAGENUM":1}'});
 await api(endpoint+'&refresh=1','mdl',{},true,502);
 assert.deepEqual((await api(endpoint,'mdl')).summaries,forced.summaries);
 await api('mes-sync','mdl',null,true,400);
 await api('mes-sync?batch=1','mdl',{lotIds:['LOT A']},true,400);
}finally{globalThis.fetch=realFetch}
const lane={kind:"lane",code:"LN8",label:"LINE-8"};
await api("catalog","mdl",lane);
await api("catalog","mdl",{...lane,label:"overwrite",insertOnly:true},false,409);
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
const batched=await api("manual-batch","ssd",{...draft,rows},true,201);
assert.equal(batched.report.lots.length,2);
assert.equal(batched.report.linkKey,"Trial");assert.equal(JSON.parse(batched.report.targets).length,2);
assert.equal(db.prepare("SELECT COUNT(*) n FROM mdl_qeval_evaluations").get().n,0);
assert.equal(db.prepare("SELECT COUNT(*) n FROM ssd_qeval_evaluations").get().n,0);
const reportCount=(await api("mass-reports","mdl")).reports.length;
await api("manual-batch","mdl",{...draft,rows:[rows[0],rows[0]]},true,400);
assert.equal((await api("mass-reports","mdl")).reports.length,reportCount);
const standalone=await api("manual","mdl",{...draft,lotCurrent:"DDD",quantity:10,classification:"EQUIPMENT MOVE",product:"",linkKey:"",targets:JSON.stringify([{machine:"M4"}])},false,201);
assert.equal(standalone.evaluation.linkKey,"");
const mass=await api("mass-reports","mdl",{...draft,evaluationType:"3K",startStep:"SMT",lots:rows},false,201);
assert.equal(mass.report.linkKey,"Trial");
assert.equal((await api("mass-reports","ssd")).reports.length,0);
const request={...draft,classification:"NEW PRODUCT",projectName:"P1",evaluationType:"PFQ",startStep:"M010",lots:rows};
const created=(await api("mass-reports","mdl",request,true,201)).report;
const job=db.prepare("SELECT i.* FROM tech_eval_work w JOIN tech_daily_item i ON w.item_id=i.id WHERE scope='mdl' AND report_id=?").get(created.id);
assert.equal(job.part,"Module");
assert.equal(job.owner_user_id,db.prepare("SELECT id FROM techops_users WHERE username='eval-member'").get().id);
db.prepare("UPDATE tech_daily_update SET report_date=date(report_date,'-3 days') WHERE item_id=?").run(job.id);
const {rollWork}=await import("../src/modules/evaluation-work.js");
await rollWork(DB);await rollWork(DB);
const statuses=()=>db.prepare("SELECT v.value FROM tech_daily_update_value v JOIN tech_daily_update u ON u.id=v.update_id JOIN tech_daily_field f ON f.id=v.field_id WHERE u.item_id=? AND field_code='status'").all(job.id).map(x=>x.value);
assert.deepEqual(statuses(),Array(4).fill("IN_PROGRESS"));
async function page(path){
 const r=await worker.fetch(new Request("http://localhost"+path,{headers:{cookie:"session=eval-member"}}),{DB,LAN_MODE:true,ALLOW_ALL_IPS:true},{});
 assert.equal(r.status,200,path);
 return r.text();
}
assert.ok((await page("/daily-reports?mine=1")).includes("[Q-EVAL #"+created.id+"]"));
assert.ok((await page("/daily-items/"+job.id)).includes("sheet="+created.id+"&amp;scope=mdl"));
assert.ok((await page("/tasks?section=list&sheet="+created.id+"&scope=mdl")).includes("&amp;sheet="+created.id+"&amp;scope=mdl"));
async function issueFromWork(eval_state,version,expected=302){
 const res=await worker.fetch(new Request("http://localhost/daily-items/"+job.id+"/updates",{
  method:"POST",headers:{cookie:"session=eval-member",origin:"http://localhost"},
  body:new URLSearchParams({eval_state,version,reason:"Line down",issue_action:"Restart EQP"})
 }),{DB,LAN_MODE:true,ALLOW_ALL_IPS:true},{});
 assert.equal(res.status,expected,(await res.text()).slice(0,160));
}
const read=async()=> (await api("mass-reports","mdl")).reports.find(r=>r.id===created.id);
const form=await page("/daily-items/"+job.id);
assert.ok(form.includes('name="eval_state"'));
await issueFromWork("issue",created.updatedAt);
const incident=await read();
assert.equal(incident.status,"ISSUE");
assert.equal(incident.reason,"Line down");
assert.equal(incident.issueAction,"Restart EQP");
assert.equal(statuses().filter(x=>x==="ISSUE").length,1);
assert.equal(db.prepare("SELECT COUNT(*) n FROM tech_daily_update_value v JOIN tech_daily_update u ON v.update_id=u.id JOIN tech_daily_field f ON f.id=v.field_id WHERE field_code='issue_action' AND u.item_id=?").get(job.id).n,1);
await api("mass-reports","mdl",{...created,status:"Hold"},true,400,"PATCH");
await issueFromWork("resume",created.updatedAt,409);
await api("mass-reports","mdl",{...incident,reason:"Line offline",issueAction:"Replace EQP"},true,200,"PATCH");
const detail=await page("/daily-items/"+job.id);
assert.ok(detail.includes('Line offline')&&detail.includes('Replace EQP'));
// Simulate an offline day while work is blocked, then resolve on the next working day.
db.prepare("UPDATE tech_daily_update SET report_date=date(report_date,'-2 day') WHERE item_id=?").run(job.id);
await rollWork(DB);
assert.equal(statuses().filter(x=>x==="ISSUE").length,3);
assert.ok(db.prepare("SELECT value FROM tech_daily_update_value v JOIN tech_daily_update u ON v.update_id=u.id JOIN tech_daily_field f ON f.id=v.field_id WHERE field_code='issue_action' AND u.item_id=?").get(job.id).value.includes("Replace EQP"));
await issueFromWork("hold",(await read()).updatedAt);
assert.equal((await read()).status,"Hold");
await issueFromWork("resume",(await read()).updatedAt);
assert.ok((await read()).events.some(e=>e.action==="Replace EQP"));
assert.equal(statuses().filter(x=>x==="ISSUE").length,2);
assert.equal(statuses().filter(x=>x==="IN_PROGRESS").length,4);
const complete={...await read(),status:"Hoàn thành",result:"FAIL"};
await api("mass-reports","mdl",complete,true,400,"PATCH");
assert.equal(statuses().filter(x=>x==="ISSUE").length,2);
const step={inAt:"2026-12-01 01:00",outAt:"2026-12-01 02:00",state:"completed",in:20,out:19,yld:"95%"};
const snap=(lot,vs)=>db.prepare("INSERT OR REPLACE INTO mdl_qeval_mes_snapshot VALUES(?,?,CURRENT_TIMESTAMP)").run(lot,JSON.stringify({lotId:lot,steps:{M050:[step],M055:vs}}));
snap("AAA",[step]);snap("BBB",[step,{inAt:"2026-12-02",state:"running"}]);
assert.equal((await read()).through,1);
snap("BBB",[step]);
assert.equal((await read()).status,"Chờ báo cáo");
assert.equal((await read()).lots[0].displayStages.M050.yield,"95");
await api("mass-reports","mdl",{...complete,confirmSent:true},true,200,"PATCH");
assert.deepEqual(statuses(),Array(6).fill("COMPLETED"));
assert.ok(db.prepare("SELECT closed_at FROM tech_daily_item WHERE id=?").get(job.id).closed_at);
assert.equal((await read()).status,"Hoàn thành");
assert.ok((await read()).events.some(e=>e.action==="Replace EQP"));
await issueFromWork("issue",(await read()).updatedAt,403);
snap("BBB",[{inAt:"2026-12-02",state:"running"}]);
assert.equal((await read()).through,2);
const again=await api("mass-reports","mdl",{...request,evaluationNo:"",formFactor:"M.2",density:"512 GB",evaluationType:"4K",projectId:created.projectId},true,201);
assert.equal(again.report.evaluationNo,numberBase("4K"));
assert.equal(again.report.density,"512 GB");
const linkedOther=await api("mass-reports","mdl",{...draft,classification:"LINE MOVE",projectId:created.projectId,startStep:"M050",lots:rows},true,201);
assert.equal(linkedOther.report.projectId,created.projectId);
const standaloneSheet=await api("mass-reports","mdl",{...draft,evaluationNo:"",startStep:"M050",lots:rows},true,201);
assert.equal(standaloneSheet.report.evaluationNo,numberBase("FQ"));
const auto={...draft,evaluationNo:"",startStep:"M050",lots:rows};
const second=await api("mass-reports","mdl",auto,true,201);
assert.equal(second.report.evaluationNo,numberBase("FQ")+"-02");
assert.equal((await api("mass-reports","ssd",auto,false,201)).report.evaluationNo,numberBase("FQ"));
assert.equal((await api("mass-reports","mdl",{...second.report,evaluationNo:""},true,200,"PATCH")).report.evaluationNo,second.report.evaluationNo);
assert.equal(created.evaluationNo,draft.evaluationNo);
assert.equal(again.report.projectId,created.projectId);
assert.notEqual(again.report.id,created.id);
const ssd=await api("mass-reports","ssd",request,false,201);
assert.notEqual(ssd.report.projectId,created.projectId);
assert.equal(db.prepare("SELECT part FROM tech_daily_item JOIN tech_eval_work ON item_id=id WHERE scope='ssd' AND report_id=?").get(ssd.report.id).part,"SSD");
assert.equal(db.prepare("SELECT COUNT(*) AS n FROM tech_eval_work WHERE scope='mdl' AND report_id=?").get(created.id).n,1);
await rollWork(DB,"2030-01-01");
assert.deepEqual(statuses(),Array(6).fill("COMPLETED"));
assert.equal(db.prepare("PRAGMA foreign_key_check").all().length,0);
db.close();
fs.mkdirSync("outputs/eval-test",{recursive:true});
await build({entryPoints:["evaluation/app/components/Entry.tsx"],bundle:true,platform:"node",format:"esm",jsx:"automatic",outfile:"outputs/eval-test/entry.mjs"});
const {parseLots}=await import("../outputs/eval-test/entry.mjs");
assert.equal(parseLots("a1,b2 c3\nd4").length,4);
assert.equal(parseLots("PN1\tA1\t50")[0].quantity,50);
assert.throws(()=>parseLots("A1 a1"));
await build({entryPoints:["evaluation/app/components/Sheet.tsx"],bundle:true,platform:"node",external:["react","react/*"],format:"esm",jsx:"automatic",outfile:"outputs/eval-test/sheet.mjs"});
const {Sheet}=await import("../outputs/eval-test/sheet.mjs");
await build({entryPoints:["evaluation/app/components/ProductBoard.tsx"],bundle:true,platform:"node",external:["react","react/*"],format:"esm",outfile:"outputs/eval-test/board.mjs",jsx:"automatic"});
const {ProductBoard,variantKey}=await import("../outputs/eval-test/board.mjs");
const records=[created,again.report,linkedOther.report,standaloneSheet.report].map(r=>({...r,evaluationContent:r.classification,projectName:r.projectId?"P1":"",lotNo:"AAA, BBB"}));
assert.notEqual(variantKey(records[0]),variantKey(records[1]));
assert.equal(variantKey(records[0]),variantKey({...records[0],evaluationNo:"different"}));
await build({entryPoints:["evaluation/app/lib/visits.ts"],bundle:true,platform:"node",format:"esm",outfile:"outputs/eval-test/visits.mjs"});
const {stagesFor}=await import("../outputs/eval-test/visits.mjs");
const {summarizeStepVisits,reportVisit}=await import("../src/modules/lot/lot-step-report.js");
const assembly={lotId:"DEST",relations:[{eventName:"Merge",step:"M033",qty:"1500",dateTime:"2026-12-01 09:01"}],
 steps:summarizeStepVisits([
 {eventName:"TrackOut",step:"M033",qty:"1497",dateTime:"2026-12-01 10:00"},
 {eventName:"Scrap",step:"M033",qty:"1497",changedQty:"3",comment:"ROUTER/test",dateTime:"2026-12-01 09:40"},
 {eventName:"TrackIn",step:"M033",qty:"1500",dateTime:"2026-12-01 09:10"}
 ])};
const board={lotId:"BOARD",mergedInto:"DEST",steps:{M010:[{in:"6",inAt:"2026-12-01 07:00"}],M015:[{out:"6",outAt:"2026-12-01 08:00"}]}};
const steps=stagesFor({lotNo:"BOARD"},new Map([["BOARD",board],["DEST",assembly]]));
assert.deepEqual([steps.SMT.input,steps.SMT.output,steps.SMT.trackIn,steps.SMT.trackOut,steps.SMT.fail],["1500","1500","2026-12-01 07:00","2026-12-01 08:00",""]);
assert.deepEqual([steps.M033.input,steps.M033.output,steps.M033.trackIn,steps.M033.trackOut,steps.M033.fail,steps.M033.yield],["1500","1497","2026-12-01 09:10","2026-12-01 10:00","3","99.8"]);
assert.equal(reportVisit(assembly,"M033").yld,steps.M033.yield+"%");
assert.equal(steps.M015.output,"6");
const {createElement}=await import("react");
const {renderToStaticMarkup}=await import("react-dom/server");
for(const lang of ["vi","en","ko"]){
 const board=renderToStaticMarkup(createElement(ProductBoard,{records,lang,open:()=>{}}));
 for(const field of ["512 GB","4K","LINE MOVE"])assert.ok(board.includes(field),field+" "+board.slice(0,390));
 assert.ok(!board.includes(standaloneSheet.report.evaluationNo));
 assert.equal((board.match(/class="pb-ring"/g)||[]).length,2);
 assert.equal((board.match(/<table>/g)||[]).length,5);
 assert.equal(board.includes("Tiến độ đánh giá sản phẩm mới"),lang==="vi");
 const markup=renderToStaticMarkup(createElement(Sheet,{lang,draft:created,info:{projects:[],people:[],records},items:[],classes:["NEW PRODUCT"],types:["DOE","PFQ"],steps:["M050","M055"],lanes:[],forms:[]}));
 assert.ok(markup.includes('list="qe-numbers"')&&markup.includes('list="qe-density"')&&markup.includes("512 GB"));
 assert.ok(markup.includes("M050 IN")&&markup.includes("M055 OUT")&&markup.includes("AAA")&&markup.includes("BBB"));
 assert.equal(markup.includes("Đã gửi báo cáo"),lang==="vi");
}
console.log("Q-Eval department, catalog, linking, batch rollback and paste checks passed");
