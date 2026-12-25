import { lookupMesLots } from '../modules/lot/mes.js';

const hour = 3600000;
const reply = (data, status=200) => Response.json(data, {status, headers:{'Cache-Control':'no-store'}});
const validLot = id => typeof id === 'string' && /^[A-Z0-9_-]{1,60}$/.test(id);
const inflight = new Map();

async function cachedRows(db, ids) {
  const rows = new Map();
  let pending = ids;
  // Follow only the stored forward links, including after a server restart.
  for (let depth=0; pending.length && depth<100; depth++) {
    const placeholders = pending.map(()=>'?').join(',');
    const result = await db.prepare(`SELECT * FROM qeval_mes_snapshot WHERE lot_id IN (${placeholders})`).bind(...pending).all();
    const next = new Set();
    for (const row of result.results) {
      const summary = JSON.parse(row.data_json);
      rows.set(row.lot_id, {...summary, syncedAt:row.synced_at});
      if (validLot(summary.mergedInto)) next.add(summary.mergedInto);
    }
    pending = [...next].filter(id=>!rows.has(id));
  }
  return rows;
}

async function refresh(env, ids) {
  // Only raw MES reads are shared across overlapping requests.
  const key = JSON.stringify([env.MES_URL, ids]);
  if (!inflight.has(key)) {
    inflight.set(key, lookupMesLots(ids.join(' '),env).finally(()=>inflight.delete(key)));
  }
  return inflight.get(key);
}

export async function evaluationMes(request,env,user) {
  const db=env.DB, params=new URL(request.url).searchParams;
  const permission = user.role==='admin' ? {role:'editor',status:'approved'} :
    await db.prepare('SELECT role,status FROM tech_eval_permissions WHERE user_id=?').bind(user.id).first();
  if(permission && permission.status!=='approved') return reply({error:'Forbidden'},403);
  const configured=Boolean(env.MES_URL);
  if(params.has('batch') && request.method==='POST'){
    if(permission?.role!=='editor') return reply({error:'Forbidden'},403);
    const ids=(await request.json().catch(()=>null))?.lotIds;
    if(!Array.isArray(ids)||!ids.length||ids.length>50||!ids.every(validLot)) return reply({error:'Invalid LOT list'},400);
    if(!configured)return reply({configured},503);
    try{return reply({summaries:await refresh(env,ids)})}
    catch{return reply({error:'MES unavailable'},502)}
  }
  const report=params.has('reportId');
  const id=Number(params.get(report?'reportId':'evaluationId'));
  if(!Number.isSafeInteger(id)||id<1) return reply({error:'Invalid ID'},400);
  const record=await db.prepare(report?'SELECT lots_json FROM qeval_mass_evaluation_reports WHERE id=?':'SELECT lot_no FROM qeval_evaluations WHERE id=?').bind(id).first();
  if(!record)return reply({error:'Not found'},404);
  const source=report?JSON.parse(record.lots_json).map(l=>l.lotNo):[record.lot_no];
  const ids=[...new Set(source.map(x=>String(x).trim().toUpperCase()))];
  if(!ids.length||ids.length>500||!ids.every(validLot))return reply({error:'Invalid LOT list'},400);
  await db.prepare('CREATE TABLE IF NOT EXISTS qeval_mes_snapshot(lot_id TEXT PRIMARY KEY,data_json TEXT NOT NULL,synced_at TEXT NOT NULL)').run();
  let rows=await cachedRows(db,ids);
  if(request.method==='POST' && configured){
    const due=[...new Set([...ids,...rows.keys()])].filter(lot=>params.has('refresh')||!(Date.now()-Date.parse(rows.get(lot)?.syncedAt)<hour));
    const fresh=new Map();
    try{
      for(let i=0;i<due.length;i+=50){
        const group=due.slice(i,i+50).filter(lot=>!fresh.has(lot));
        if(group.length)for(const s of await refresh(env,group))fresh.set(s.lotId,s);
      }
    }catch{return reply({error:'MES unavailable'},502)}
    if(fresh.size){
      const now=new Date().toISOString();
      await db.batch([...fresh.values()].map(s=>db.prepare('INSERT INTO qeval_mes_snapshot VALUES(?,?,?) ON CONFLICT(lot_id) DO UPDATE SET data_json=excluded.data_json,synced_at=excluded.synced_at').bind(s.lotId,JSON.stringify(s),now)));
      rows=await cachedRows(db,ids);
    }
  }
  const related=[...rows.values()].filter(s=>!ids.includes(s.lotId));
  if(report)return reply({configured,summaries:ids.map(lot=>rows.get(lot)).filter(Boolean),related});
  const summary=rows.get(ids[0])||null;
  return reply({configured,summary,related,syncedAt:summary?.syncedAt||''});
}
