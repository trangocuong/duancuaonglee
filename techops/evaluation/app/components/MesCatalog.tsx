
import { useEffect,useRef,useState } from 'react';
const words={
 vi:{title:'Đồng bộ MES và danh mục',sync:'Đồng bộ ngay',auto:'Tự cập nhật mỗi giờ khi mở đánh giá',catalog:'Danh mục',save:'Lưu',code:'Mã cố định',label:'Tên',active:'Đang sử dụng',time:'Cập nhật',product:'Sản phẩm',classification:'Phân loại',evaluationType:'Loại đánh giá',step:'Công đoạn',equipment:'Thiết bị',formFactor:'Form factor',lane:'ASSY Lane'},
 en:{title:'MES sync and catalog',sync:'Sync now',auto:'Refresh every hour while evaluation is open',catalog:'Catalog',save:'Save',code:'Stable code',label:'Name',active:'Active',time:'Updated',product:'Product',classification:'Classification',evaluationType:'Evaluation type',step:'Step',equipment:'Equipment',formFactor:'Form factor',lane:'ASSY Lane'},
 ko:{title:'MES 동기화 및 목록',sync:'지금 동기화',auto:'평가 화면에서 1시간마다 갱신',catalog:'목록',save:'저장',code:'고정 코드',label:'이름',active:'사용',time:'갱신',product:'제품',classification:'분류',evaluationType:'평가 유형',step:'공정',equipment:'설비',formFactor:'폼 팩터',lane:'ASSY Lane'}
};
export default function MesCatalog({language,admin,onCatalog}:{language:string,admin:boolean,onCatalog:(items:any[],links?:any[])=>void}) {
 const w=words[language as keyof typeof words]||words.en;
 const [auto,setAuto]=useState(()=>localStorage.getItem("qeval-auto-sync")==="true"),[busy,setBusy]=useState(false),[error,setError]=useState(''),[snapshot,setSnapshot]=useState<any>(null),[items,setItems]=useState<any[]>([]);
 const [draft,setDraft]=useState({code:'',kind:'product',label:'',active:true});
 const [evaluationId,setEvaluationId]=useState(''),[productCode,setProductCode]=useState('');
 const link=async()=>{
  try{const r=await fetch('/api/evaluation/catalog',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({evaluationId:Number(evaluationId),productCode})});const p=await r.json();if(!r.ok)throw Error(p.error);onCatalog(p.items,p.links);setError('');setEvaluationId('');setProductCode('');}catch(e){setError(String(e))}
 };
 const running=useRef(false);
 const sync=async()=>{
  if(running.current)return;running.current=true;setBusy(true);setError('');
  try{const r=await fetch('/api/evaluation/mes-sync',{method:'POST'});const p=await r.json();if(!r.ok)throw Error(p.error);setSnapshot(p);}
  catch(e){setError(String(e));}finally{running.current=false;setBusy(false);}
 };
 useEffect(()=>{fetch('/api/evaluation/mes-sync').then(r=>r.ok?r.json():null).then(p=>{if(p)setSnapshot(p)}).catch(e=>setError(String(e)));fetch('/api/evaluation/catalog').then(r=>{if(!r.ok)throw Error('Catalog unavailable');return r.json()}).then(p=>{setItems(p.items);onCatalog(p.items,p.links)}).catch(e=>setError(String(e)))},[]);
 const save=async()=>{
  setError('');
  try{const r=await fetch('/api/evaluation/catalog',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(draft)});const p=await r.json();if(!r.ok)throw Error(p.error);setItems(p.items);onCatalog(p.items,p.links);setDraft({...draft,code:'',label:''});}catch(e){setError(String(e))}
 };
 return <details className="card"><summary>{w.title}</summary>
 {error&&<p role="alert">{error}</p>}
 {snapshot&&<><p>{w.time} {snapshot.syncedAt}</p><table><thead><tr><th>LOT</th><th>{w.step}</th><th>Input</th><th>Output</th></tr></thead><tbody>{snapshot.summaries.flatMap((s:any)=>Object.entries(s.steps).flatMap(([step,visits]:any)=>
 visits.map((v:any,i:number)=><tr key={s.lotId+step+i}><td>{s.lotId}</td><td>{step} · {i+1} · {v.state}</td><td>{v.inAt} · {v.in}</td><td>{v.outAt} · {v.out}</td></tr>)))}</tbody></table></>}
 {admin&&<fieldset><legend>{w.catalog}</legend><select value={draft.kind} onChange={e=>setDraft({...draft,kind:e.target.value})}>{['product','classification','evaluationType','step','equipment','formFactor','lane'].map(k=><option key={k} value={k}>{w[k as keyof typeof w]}</option>)}</select>
 <input aria-label={w.code} placeholder={w.code} value={draft.code} onChange={e=>setDraft({...draft,code:e.target.value})}/>
 <input aria-label={w.label} placeholder={w.label} value={draft.label} onChange={e=>setDraft({...draft,label:e.target.value})}/>
 <label><input type="checkbox" checked={draft.active} onChange={e=>setDraft({...draft,active:e.target.checked})}/>{w.active}</label><button type="button" onClick={()=>void save()}>{w.save}</button>
 <div><label>Evaluation ID<input type="number" min="1" value={evaluationId} onChange={e=>setEvaluationId(e.target.value)}/></label><select value={productCode} onChange={e=>setProductCode(e.target.value)}><option value="">{w.product}</option>{items.filter(i=>i.kind==='product'&&i.active).map(i=><option key={i.code} value={i.code}>{i.code} · {i.label}</option>)}</select><button type="button" disabled={!evaluationId||!productCode} onClick={()=>void link()}>{w.save}</button></div>
 <ul>{items.map(item=><li key={item.code}><button type="button" onClick={()=>setDraft({...item,active:!!item.active})}>{item.code} · {item.label} {item.active?'':'—'}</button></li>)}</ul></fieldset>}
 </details>;
}
