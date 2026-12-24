
import { getContext } from '../../../db';
import { requireRole } from '../../lib/authz';
async function database(request:Request) {
 const {env}=getContext(request);
 await env.DB.prepare('CREATE TABLE IF NOT EXISTS qeval_catalog (code TEXT PRIMARY KEY, kind TEXT NOT NULL, label TEXT NOT NULL, active INTEGER NOT NULL DEFAULT 1)').run();
 await env.DB.prepare('CREATE TABLE IF NOT EXISTS qeval_product_links (evaluation_id INTEGER PRIMARY KEY, product_code TEXT NOT NULL REFERENCES qeval_catalog(code))').run();
 for(const lane of ['SM-SA','SM-SB','SM-SC','SM-SD','SM-SE','SM-SF','SM-SG'])
  await env.DB.prepare("INSERT OR IGNORE INTO qeval_catalog(code,kind,label,active) VALUES(?,'lane',?,1)").bind(lane,lane).run();
 return env.DB;
}
export async function GET(request:Request) {
 await requireRole(request,'viewer');
 const db=await database(request);
 return Response.json({items:(await db.prepare('SELECT * FROM qeval_catalog ORDER BY kind,label').all()).results, links:(await db.prepare('SELECT * FROM qeval_product_links').all()).results});
}
export async function POST(request:Request) {
 const value=await request.json() as any;
 const actor=await requireRole(request,value.createOnly===true?'editor':'admin');
 if(value.createOnly===true){
  const code=String(value.code||'').trim(),label=String(value.label||'').trim(),kind=String(value.kind||'');
  if(!/^[A-Za-z0-9_.-]{1,60}$/.test(code)||!label||label.length>200||!['product','step','equipment'].includes(kind))return Response.json({error:'Invalid code'},{status:400});
  const db=await database(request);
  const existing=await db.prepare('SELECT * FROM qeval_catalog WHERE code=?').bind(code).first();
  if(existing && (existing.kind!==kind || !existing.active))return Response.json({error:'Code already exists'},{status:409});
  await db.prepare('INSERT OR IGNORE INTO qeval_catalog(code,kind,label,active) VALUES(?,?,?,1)').bind(code,kind,label).run();
  return GET(request);
 }
 if(value.evaluationId !== undefined) {
  const db=await database(request);
  const id=Number(value.evaluationId), code=String(value.productCode||'');
  const product=await db.prepare("SELECT code FROM qeval_catalog WHERE code=? AND kind='product' AND active=1").bind(code).first();
  const evaluation=await db.prepare('SELECT id FROM qeval_evaluations WHERE id=?').bind(id).first();
  if(!Number.isSafeInteger(id)||!product||!evaluation)return Response.json({error:'Invalid product link'},{status:400});
  await db.prepare('INSERT INTO qeval_product_links VALUES(?,?) ON CONFLICT(evaluation_id) DO UPDATE SET product_code=excluded.product_code').bind(id,code).run();
  return GET(request);
 }
 const code=String(value.code||'').trim(),label=String(value.label||'').trim(),kind=String(value.kind||'');
 if(!/^[A-Za-z0-9_.-]{1,60}$/.test(code)||!label||label.length>200||!['product','classification','evaluationType','step','equipment','formFactor','lane'].includes(kind)) return Response.json({error:'Invalid catalog entry'},{status:400});
 const db=await database(request);
 const existing=await db.prepare('SELECT kind FROM qeval_catalog WHERE code=?').bind(code).first();
 if(existing && existing.kind!==kind) return Response.json({error:'Code belongs to another category'},{status:409});
 await db.prepare('INSERT INTO qeval_catalog(code,kind,label,active) VALUES(?,?,?,?) ON CONFLICT(code) DO UPDATE SET label=excluded.label,active=excluded.active').bind(code,kind,label,value.active===false?0:1).run();
 return GET(request);
}
