import {useEffect,useState} from 'react';
const kinds=['product','classification','evaluationType','step','equipment','formFactor','lane'];
const labels:Record<string,string[]>={
 vi:['Sản phẩm','Phân loại','Loại đánh giá','Công đoạn','Thiết bị','Form Factor','ASSY Lane'],
 en:['Products','Classification','Evaluation types','Steps','Equipment','Form factors','ASSY Lane'],
 ko:['제품','분류','평가 유형','공정','설비','폼 팩터','ASSY Lane']
};
export default function CatalogSettings({onCatalog}:{onCatalog:(items:any[],links?:any[])=>void}){
 const lang=new URLSearchParams(location.search).get('lang')||'ko';
 const names=labels[lang]||labels.ko;
 const words=lang==='vi'?['Mã','Tên','Thêm mới','Lưu','Sử dụng']:lang==='en'?['Code','Name','New','Save','Active']:['코드','이름','새 항목','저장','사용'];
 const [kind,setKind]=useState('lane'),[items,setItems]=useState<any[]>([]),[code,setCode]=useState(''),[label,setLabel]=useState(''),[active,setActive]=useState(true),[editing,setEditing]=useState(false),[error,setError]=useState('');
 const [laneCode,setLaneCode]=useState(''),[query,setQuery]=useState('');
 const search=lang==='vi'?'Tìm theo mã hoặc tên':lang==='en'?'Search code or name':'코드 또는 이름 검색';
 const apply=(p:any)=>{setItems(p.items);onCatalog(p.items,p.links)};
 useEffect(()=>{fetch('/api/evaluation/catalog').then(r=>{if(!r.ok)throw Error('Catalog');return r.json()}).then(apply).catch(e=>setError(String(e)))},[]);
 const reset=()=>{setLaneCode('');setCode('');setLabel('');setActive(true);setEditing(false);setError('')};
 const save=async(e:React.FormEvent)=>{e.preventDefault();setError('');try{
  const r=await fetch('/api/evaluation/catalog',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({kind,code,label,active,laneCode})});
  const p=await r.json();if(!r.ok)throw Error(p.error);apply(p);reset();
 }catch(e){setError(String(e))}};
 return <section className="card qe-settings"><div className="evaluation-type-tabs">{kinds.map((k,i)=><button type="button" key={k} className={kind===k?'active':''} onClick={()=>{setKind(k);setQuery("");reset()}}>{names[i]}</button>)}</div>
 <form onSubmit={save}><h3>{editing?code:words[2]}</h3>
 <label>{words[0]}<input required pattern="[A-Za-z0-9_.\x2d]{1,60}" maxLength={60} readOnly={editing} value={code} onChange={e=>setCode(e.target.value)}/></label>
 <label>{words[1]}<input required value={label} onChange={e=>setLabel(e.target.value)}/></label>
 {kind==='equipment'&&<label>Line<select value={laneCode} onChange={e=>setLaneCode(e.target.value)}><option value="">—</option>{items.filter(x=>x.kind==='lane'&&x.active).map(x=><option key={x.code} value={x.code}>{x.label}</option>)}</select></label>}
 <label><input type="checkbox" checked={active} onChange={e=>setActive(e.target.checked)}/>{words[4]}</label>
 <button>{words[3]}</button><button type="button" onClick={reset}>{words[2]}</button></form>
 {error&&<p role="alert">{error}</p>}
 <input type="search" aria-label={search} placeholder={search} value={query} onChange={e=>setQuery(e.target.value)}/>
 <table><thead><tr><th>{words[0]}</th><th>{words[1]}</th><th>{words[4]}</th></tr></thead><tbody>{items.filter(x=>x.kind===kind&&[x.code,x.label,x.laneLabel].join(" ").toLowerCase().includes(query.trim().toLowerCase())).map(x=><tr key={x.code}><td><button type="button" onClick={()=>{setLaneCode(x.laneCode||"");setCode(x.code);setLabel(x.label);setActive(!!x.active);setEditing(true)}}>{x.code}</button></td><td>{x.label} {x.laneLabel&&<small> · {x.laneLabel}</small>}</td><td>{x.active?'✓':'—'}</td></tr>)}</tbody></table>
 </section>
}
