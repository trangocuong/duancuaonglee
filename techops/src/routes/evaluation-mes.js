
import { lookupMesLots } from '../modules/lot/mes.js';
export async function evaluationMes(request,env,user) {
 const permission = user.role === 'admin' ? {role:'editor',status:'approved'} : await env.DB.prepare('SELECT role,status FROM tech_eval_permissions WHERE user_id=?').bind(user.id).first();
 const reportId=new URL(request.url).searchParams.get('reportId');
 if(reportId){
  if(user.role!=='admin' && permission?.status && permission.status!=='approved')return Response.json({error:'Forbidden'},{status:403});
  const report=await env.DB.prepare('SELECT lots_json FROM qeval_mass_evaluation_reports WHERE id=?').bind(Number(reportId)).first();
  if(!report)return Response.json({error:'Report not found'},{status:404});
  const ids=[...new Set(JSON.parse(report.lots_json).map(l=>l.lotNo).filter(Boolean))];
  const exists=await env.DB.prepare("SELECT name FROM sqlite_master WHERE name='qeval_mes_snapshot'").first();
  const cached=exists?(await env.DB.prepare('SELECT * FROM qeval_mes_snapshot').all()).results.filter(r=>ids.includes(r.lot_id)):[];
  const byId=new Map(cached.map(r=>[r.lot_id,r]));
  const present=()=>({configured:Boolean(env.MES_URL),summaries:ids.flatMap(id=>{
   const row=byId.get(id);
   return row?[{...JSON.parse(row.data_json),syncedAt:row.synced_at}]:[];
  })});
  if(request.method==='GET')return Response.json(present());
  if(request.method!=='POST')return Response.json({error:'Method not allowed'},{status:405});
  const force=new URL(request.url).searchParams.has('refresh');
  const due=ids.filter(id=>force||!byId.has(id)||Date.now()-Date.parse(byId.get(id).synced_at)>=3600000);
  try{
   const fresh=[];
   for(let i=0;i<due.length;i+=50)fresh.push(...await lookupMesLots(due.slice(i,i+50).join(' '),env));
   if(fresh.length){
    await env.DB.prepare('CREATE TABLE IF NOT EXISTS qeval_mes_snapshot(lot_id TEXT PRIMARY KEY,data_json TEXT NOT NULL,synced_at TEXT NOT NULL)').run();
    const now=new Date().toISOString();
    await env.DB.batch(fresh.map(s=>env.DB.prepare('INSERT INTO qeval_mes_snapshot VALUES(?,?,?) ON CONFLICT(lot_id) DO UPDATE SET data_json=excluded.data_json,synced_at=excluded.synced_at').bind(s.lotId,JSON.stringify(s),now)));
    for(const s of fresh)byId.set(s.lotId,{data_json:JSON.stringify(s),synced_at:now});
   }
   return Response.json(present());
  }catch(error){return Response.json({error:error.message},{status:502});}
 }
 if(new URL(request.url).searchParams.has('batch') && request.method==='POST'){
  if(permission?.role!=='editor'||permission?.status!=='approved')return Response.json({error:'Forbidden'},{status:403});
  try{
   const {lotIds}=await request.json();
   if(!Array.isArray(lotIds)||lotIds.length>50)throw Error('Invalid LOT list');
   const summaries=await lookupMesLots(lotIds.join(' '),env);
   return Response.json({summaries});
  }catch(error){return Response.json({error:error.message},{status:502});}
 }
 const evaluationId=new URL(request.url).searchParams.get('evaluationId');
 if(evaluationId){
  if(user.role!=='admin' && permission && permission.status!=='approved')return Response.json({error:'Forbidden'},{status:403});
  const row=await env.DB.prepare('SELECT lot_no FROM qeval_evaluations WHERE id=?').bind(Number(evaluationId)).first();
  if(!row)return Response.json({error:'LOT not found'},{status:404});
  const exists=await env.DB.prepare("SELECT name FROM sqlite_master WHERE name='qeval_mes_snapshot'").first();
  const cached=exists?await env.DB.prepare('SELECT * FROM qeval_mes_snapshot WHERE lot_id=?').bind(row.lot_no).first():null;
  if(request.method==='GET')return Response.json({configured:Boolean(env.MES_URL),summary:cached?JSON.parse(cached.data_json):null,syncedAt:cached?.synced_at||''});
  if(request.method!=='POST')return Response.json({error:'Method not allowed'},{status:405});
  if(cached && Date.now()-Date.parse(cached.synced_at)<3600000 && !new URL(request.url).searchParams.has('refresh'))return Response.json({summary:JSON.parse(cached.data_json),syncedAt:cached.synced_at});
  try{
   const summaries=await lookupMesLots(row.lot_no,env);
   await env.DB.prepare('CREATE TABLE IF NOT EXISTS qeval_mes_snapshot(lot_id TEXT PRIMARY KEY,data_json TEXT NOT NULL,synced_at TEXT NOT NULL)').run();
   const syncedAt=new Date().toISOString();
   await env.DB.batch(summaries.map(s=>env.DB.prepare('INSERT INTO qeval_mes_snapshot VALUES(?,?,?) ON CONFLICT(lot_id) DO UPDATE SET data_json=excluded.data_json,synced_at=excluded.synced_at').bind(s.lotId,JSON.stringify(s),syncedAt)));
   return Response.json({summary:summaries[0],related:summaries.slice(1),syncedAt});
  }catch(error){return Response.json({error:error.message},{status:502});}
 }
 if(request.method!=='GET' && (permission?.role!=='editor'||permission?.status!=='approved')) return Response.json({error:'Forbidden'},{status:403});
 if(request.method==='GET') {
  const exists=await env.DB.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='qeval_mes_snapshot'").first();
  if(!exists)return Response.json({summaries:[],syncedAt:''});
  const rows=(await env.DB.prepare('SELECT data_json,synced_at FROM qeval_mes_snapshot ORDER BY synced_at DESC').all()).results;
  return Response.json({summaries:rows.map(r=>JSON.parse(r.data_json)),syncedAt:rows[0]?.synced_at||''});
 }
 const saved=await env.DB.prepare('SELECT lot_no FROM qeval_evaluations').all();
 const reports=await env.DB.prepare('SELECT lots_json FROM qeval_mass_evaluation_reports').all();
 const lots=[...new Set([...saved.results.map(r=>r.lot_no),...reports.results.flatMap(r=>JSON.parse(r.lots_json).map(l=>l.lotNo))].filter(Boolean))];
 if(!lots.length) return Response.json({summaries:[],syncedAt:new Date().toISOString()});
 try {
  const summaries=[];
  for(let i=0;i<lots.length;i+=50) summaries.push(...await lookupMesLots(lots.slice(i,i+50).join(' '),env));
  const unique=[...new Map(summaries.map(s=>[s.lotId,s])).values()];
  await env.DB.prepare('CREATE TABLE IF NOT EXISTS qeval_mes_snapshot(lot_id TEXT PRIMARY KEY,data_json TEXT NOT NULL,synced_at TEXT NOT NULL)').run();
  const syncedAt=new Date().toISOString();
  await env.DB.batch(unique.map(s=>env.DB.prepare('INSERT INTO qeval_mes_snapshot VALUES(?,?,?) ON CONFLICT(lot_id) DO UPDATE SET data_json=excluded.data_json,synced_at=excluded.synced_at').bind(s.lotId,JSON.stringify(s),syncedAt)));
  return Response.json({summaries:unique,syncedAt});
 } catch(error) { return Response.json({error:error.message},{status:502}); }
}
