import {getContext} from '../../../db';
import {numberBase,availableNumber} from '../../../../src/modules/evaluation-number.js';
import {owners,syncWork} from '../../../../src/modules/evaluation-work.js';
import {decorate,stagesFor} from '../../lib/visits';
import { links } from '../../lib/links';
import { desc, eq } from "drizzle-orm";
import { getDb } from "../../../db";
import { massEvaluationReports } from "../../../db/schema";
import { authError, requireRole } from "../../lib/authz";

const clean = (value: unknown, max = 200) => String(value ?? "").trim().slice(0, max);
const allowedStatus = ["Chờ thực hiện", "Đang đánh giá", "Hold", "ISSUE", "Pending", "Chờ báo cáo", "Hủy", "Hoàn thành"];

function reportValues(payload: Record<string, unknown>) {
  const evaluationNo = clean(payload.evaluationNo, 50);
  const evaluationType = clean(payload.evaluationType, 50);
  const product = clean(payload.product, 100);
  const startStep = clean(payload.startStep, 100);
  const status = clean(payload.status, 50) || "Chờ thực hiện";
  const lots = Array.isArray(payload.lots) ? payload.lots : [];
  if(lots.length>500) throw new Error("Tối đa 500 LOT.");

  if (!evaluationType) throw new Error("Vui lòng nhập Eval Type.");
  if (!product && !payload.classification) throw new Error("Không tìm thấy Product theo No đã chọn.");
  if (!startStep) throw new Error("Vui lòng chọn Start Step.");
  if (!lots.length) throw new Error("Vui lòng nhập ít nhất một Lot.");
  if (!allowedStatus.includes(status)) throw new Error("Trạng thái không hợp lệ.");
  const safeLots = lots.map((value) => {
    const row = value && typeof value === "object" ? value as Record<string, unknown> : {};
    return {
      partNo: clean(row.partNo, 100).toUpperCase(), lotNo: clean(row.lotNo, 100).toUpperCase(), quantity: Math.max(0, Number(row.quantity) || 0),
      lane: clean(row.lane, 50),
      status: clean(row.status, 50),
      rawText: clean(row.rawText, 120000), stages: row.stages && typeof row.stages === "object" ? row.stages : {},
    };
  }).filter((row) => /^[A-Z0-9_-]{1,60}$/.test(row.lotNo));
  if(safeLots.length!==lots.length || new Set(safeLots.map(row=>row.lotNo)).size!==lots.length)
    throw new Error("Kiểm tra LOT trùng hoặc thiếu Part No. / LOT.");
  if (!safeLots.length) throw new Error("Part No. và Lot No. không được để trống.");
  return {
    ...links(payload), evaluationNo, evaluationType, classification: clean(payload.classification, 100), product,
    formFactor: clean(payload.formFactor, 50), startStep, partId: clean(payload.partId, 200), density: clean(payload.density, 100),
    lane: clean(payload.lane, 50), quantity: safeLots.reduce((sum, row) => sum + row.quantity, 0), status,
    reason: clean(payload.reason, 500),
    lotsJson: JSON.stringify(safeLots), updatedAt: new Date().toISOString(),
  };
}

const present = ({lotsJson,...row}: typeof massEvaluationReports.$inferSelect) => ({ ...row, lots: JSON.parse(lotsJson || "[]") });
async function snapshots(db:any,lots:any[]){
 const cache=new Map<string,any>();
 let ids=[...new Set(lots.map(l=>l.lotNo))];
 await db.prepare("CREATE TABLE IF NOT EXISTS qeval_mes_snapshot(lot_id TEXT PRIMARY KEY,data_json TEXT NOT NULL,synced_at TEXT NOT NULL)").run();
 while(ids.length){
  const rows=await db.prepare("SELECT lot_id,data_json FROM qeval_mes_snapshot WHERE lot_id IN (SELECT value FROM json_each(?))").bind(JSON.stringify(ids)).all();
  const next=new Set<string>();
  for(const row of rows.results){
   const summary=JSON.parse(row.data_json);
   cache.set(row.lot_id,summary);
   if(summary.mergedInto)next.add(summary.mergedInto);
  }
  ids=[...next].filter(id=>!cache.has(id));
 }
 return cache;
}

function context(request:Request){
 const {env,user}=getContext(request);
 return {db:env.DB,scope:(env as any).evalScope||"legacy",user};
}
async function prepare(request:Request,p:any,id?:number){
 const {db,scope,user}=context(request);
 const old=id?await db.prepare("SELECT status,updated_at,evaluation_no FROM qeval_mass_evaluation_reports WHERE id=?").bind(id).first():null;
 if(id&&!old)throw Error("Unknown evaluation");
 if(old&&["Hoàn thành","Hủy"].includes(old.status))throw Error("Closed");
 if(old&&p.updatedAt&&p.updatedAt!==old.updated_at)throw Error("Reload #"+id);
 const before=id?await db.prepare("SELECT metadata FROM tech_eval_work WHERE scope=? AND report_id=?").bind(scope,id).first():null;
 const previous=JSON.parse(before?.metadata||'{}');
 const ownerId=Number(p.ownerId||previous.ownerId||user.id);
 if(user.role!=="admin"&&[previous.ownerId||user.id,ownerId].some(x=>x!==user.id))throw Error("Owner only");
 if(p.status==="Hoàn thành"&&(!id||p.confirmSent!==true))throw Error("Confirm report sent");
 if(!id&&scope==='legacy'&&(getContext(request).env as any).LAN_MODE)throw Error("MDL / SSD?");
 let projectId=Number(p.projectId)||null;
 if(p.classification==="NEW PRODUCT"||projectId){
  if(!projectId&&clean(p.projectName,120)&&clean(p.product,100)){
   projectId=(await db.prepare("INSERT INTO tech_eval_project(scope,product,name) VALUES(?,?,?) RETURNING id").bind(scope,clean(p.product,100),clean(p.projectName,120)).first()).id;
  }
  const project=await db.prepare("SELECT * FROM tech_eval_project WHERE scope=? AND id=?").bind(scope,projectId).first();
  if(!project)throw Error("New Product?");
  p.product=project.product;p.linkKey="NP-"+project.id;
 }else projectId=null;
 const meta={projectId,ownerId,result:["PASS","FAIL"].includes(p.result)?p.result:"-",targetDate:clean(p.targetDate,10),conclusion:clean(p.conclusion,4000),issueAction:clean(p.issueAction??previous.issueAction,2000)};
 if(!clean(p.evaluationNo,50)&&old)p.evaluationNo=old.evaluation_no;
 if(!old&&!clean(p.evaluationNo,50)){
  // The LAN write transaction serializes selection and insertion in this department.
  const base=numberBase(p.evaluationType);
  const {results}=await db.prepare(`SELECT evaluation_no FROM qeval_mass_evaluation_reports WHERE instr(upper(trim(evaluation_no)),?)=1
    UNION ALL SELECT evaluation_no FROM qeval_evaluations WHERE instr(upper(trim(evaluation_no)),?)=1`).bind(base,base).all();
  p.evaluationNo=availableNumber(base,results.map((r:any)=>r.evaluation_no));
 }
 return meta;
}
export async function GET(request: Request) {
  try {
    await requireRole(request, "viewer");
    const rows = await getDb(request).select().from(massEvaluationReports).orderBy(desc(massEvaluationReports.updatedAt), desc(massEvaluationReports.id));
    const {db,scope}=context(request);
    const people=await owners(db,scope==="mdl"?"Module":scope==="ssd"?"SSD":"");
    const projects=(await db.prepare("SELECT * FROM tech_eval_project WHERE scope=? ORDER BY id DESC").bind(scope).all()).results;
    const metadata=new Map((await db.prepare("SELECT * FROM tech_eval_work WHERE scope=?").bind(scope).all()).results.map((w:any)=>[w.report_id,JSON.parse(w.metadata)]));
    const events=(await db.prepare("SELECT e.*,n.problem,n.action,u.display_name FROM tech_eval_events e LEFT JOIN tech_eval_issue_notes n ON n.event_id=e.rowid LEFT JOIN techops_users u ON u.id=e.actor WHERE scope=? ORDER BY e.rowid DESC").bind(scope).all()).results;
    const records=rows.map(present);
    const cache=await snapshots(db,records.flatMap(row=>row.lots.filter((l:any)=>!l.snapshot)));
    const histories=new Map<number,any[]>();
    for(const event of events){
      if(!histories.has(event.report_id))histories.set(event.report_id,[]);
      histories.get(event.report_id)!.push(event);
    }
    return Response.json({ people,projects,scope,reports:records.map(row=>decorate({...row,...metadata.get(row.id) as any,events:histories.get(row.id)||[]},cache)) });
  } catch (error) { return authError(error, "Không thể tải báo cáo 1K/2K/10K."); }
}

export async function POST(request: Request) {
  try {
    await requireRole(request, "editor");
    const payload = await request.json() as Record<string, unknown>;
    const meta=await prepare(request,payload);
    const [row] = await getDb(request).insert(massEvaluationReports).values(reportValues(payload)).returning();
    const {db,scope,user}=context(request);
    await syncWork(db,scope,row,user,meta);
    return Response.json({ report: {...present(row),...meta} }, { status: 201 });
  } catch (error) {
    if (error instanceof Error && !("status" in error)) return Response.json({ error: error.message }, { status: 400 });
    return authError(error, "Không thể lưu báo cáo.");
  }
}

export async function PATCH(request: Request) {
  try {
    await requireRole(request, "editor");
    const payload = await request.json() as Record<string, unknown>, id = Number(payload.id);
    if (!id) throw new Error("Thiếu mã báo cáo.");
    const meta=await prepare(request,payload,id);
    const values=reportValues(payload);
    if(["Hoàn thành","Hủy"].includes(values.status)){
      const lots=JSON.parse(values.lotsJson);
      const cache=await snapshots(context(request).db,lots);
      values.lotsJson=JSON.stringify(lots.map((l:any)=>({...l,snapshot:stagesFor(l,cache)})));
    }
    const [row] = await getDb(request).update(massEvaluationReports).set(values).where(eq(massEvaluationReports.id, id)).returning();
    if (!row) return Response.json({ error: "Không tìm thấy báo cáo." }, { status: 404 });
    const {db,scope,user}=context(request);
    await syncWork(db,scope,row,user,meta);
    return Response.json({ report: {...present(row),...meta} });
  } catch (error) {
    if (error instanceof Error && !("status" in error)) return Response.json({ error: error.message }, { status: 400 });
    return authError(error, "Không thể cập nhật báo cáo.");
  }
}

export async function DELETE(request: Request) {
  try {
    await requireRole(request, "editor");
    const id = Number(new URL(request.url).searchParams.get("id"));
    if (!Number.isSafeInteger(id) || id < 1) return Response.json({ error: "Thiếu mã báo cáo hợp lệ." }, { status: 400 });
    const {db,scope,user}=context(request);
    const work=await db.prepare("SELECT metadata FROM tech_eval_work WHERE scope=? AND report_id=?").bind(scope,id).first();
    if(work&&user.role!=="admin"&&JSON.parse(work.metadata).ownerId!==user.id)return Response.json({error:"Owner only"},{status:403});
    const [removed] = await getDb(request).delete(massEvaluationReports).where(eq(massEvaluationReports.id, id)).returning({ id: massEvaluationReports.id });
    if (!removed) return Response.json({ error: "Không tìm thấy báo cáo." }, { status: 404 });
    await syncWork(db,scope,removed,user,{},true);
    return Response.json({ id: removed.id });
  } catch (error) { return authError(error, "Không thể xóa báo cáo."); }
}
