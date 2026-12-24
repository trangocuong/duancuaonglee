import * as catalog from './app/api/catalog/route';
import { setEvaluationAccess } from '../src/modules/evaluation-access.js';
import { bindContext,getContext } from './db';
import { authError,getAppUser,requireRole } from './app/lib/authz';
import * as evaluations from './app/api/evaluations/route';
import * as history from './app/api/history/route';
import * as timeline from './app/api/timeline/route';
import * as manual from './app/api/manual/route';
import * as imports from './app/api/import/route';
import * as massReports from './app/api/mass-reports/route';
const handlers:Record<string,Record<string,Function>> = {catalog,evaluations,history,timeline,manual,import:imports,'mass-reports':massReports};
// All writes are enclosed by the LAN worker's atomicResponse transaction.
async function manualBatch(request:Request) {
  await requireRole(request,'editor');
  const body=await request.json() as any;
  if(!Array.isArray(body.rows)||!body.rows.length||body.rows.length>50||body.evaluationId)
    return Response.json({error:'1–50 LOT'},{status:400});
  const {rows,...common}=body;
  for(const row of rows) {
    const lot=String(row.lotNo||'').trim().toUpperCase();
    if(!/^[A-Z0-9_-]{1,60}$/.test(lot)) return Response.json({error:'Invalid LOT: '+lot},{status:400});
    const child=new Request(request.url,{method:'POST',body:JSON.stringify({
      ...common,createOnly:true,lotCurrent:lot,smtLot:'',partNo:row.partNo,
      quantity:row.quantity,density:String(row.partNo||'').slice(5,8)||common.density,
      stages:[],splitLots:[]
    })});
    bindContext(child,getContext(request));
    const response=await manual.POST(child);
    if(!response.ok) return response;
  }
  return Response.json({count:rows.length},{status:201});
}
async function users(request:Request) {
  await requireRole(request,'admin');
  const {env,user:actor} = getContext(request);
  if (request.method === 'PATCH') {
    const {id,role,status} = await request.json() as any;
    const code = await setEvaluationAccess(env.DB,actor,Number(id),role,status);
    if (code !== 200) return Response.json({error:'Invalid evaluation permission'},{status:code});
  } else if (request.method !== 'GET') return Response.json({error:'허용되지 않은 요청입니다.'},{status:405});
  const {results} = await env.DB.prepare(`SELECT u.id,u.username,u.username AS email,u.display_name AS displayName,COALESCE(u.part,'') AS department,'' AS requestNote,
    CASE WHEN u.role='admin' THEN 'admin' ELSE COALESCE(p.role,'viewer') END AS role,
    CASE WHEN u.blocked_at IS NOT NULL THEN 'rejected' WHEN u.email_verified_at IS NULL THEN 'pending' WHEN u.role='admin' THEN 'approved' ELSE COALESCE(p.status,'approved') END AS status,
    COALESCE(p.approved_by,'') AS approvedBy,COALESCE(p.approved_at,'') AS approvedAt,u.created_at AS createdAt
    FROM techops_users u LEFT JOIN tech_eval_permissions p ON p.user_id=u.id ORDER BY u.id`).all();
  return Response.json({users:results,ok:true});
}
export async function handleEvaluationApi(request:Request,env:any,user:any) {
  bindContext(request,{env,user});
  try {
    const name = new URL(request.url).pathname.slice('/api/evaluation/'.length);
    let response:Response;
    if (name==='auth/session' && request.method==='GET') { await requireRole(request,'viewer'); response = Response.json(await getAppUser(request)); }
    else if (name==='manual-batch' && request.method==='POST') response=await manualBatch(request);
    else if (name==='users') response = await users(request);
    else {
      const handler = handlers[name]?.[request.method];
      response = handler ? await handler(request) : Response.json({error:'지원하지 않는 평가 요청입니다.'},{status:404});
    }
    const headers = new Headers(response.headers); headers.set('cache-control','no-store'); headers.set('x-content-type-options','nosniff');
    return new Response(response.body,{status:response.status,headers});
  } catch(error) { return authError(error,'평가관리 요청을 처리할 수 없습니다.'); }
}
