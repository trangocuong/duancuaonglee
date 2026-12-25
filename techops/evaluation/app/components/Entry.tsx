import {useState} from 'react';
type Row={lotNo:string;partNo:string;quantity:number};
export function parseLots(text:string):Row[]{
  const rows=text.trim().split(/\r?\n/).filter(s=>s.trim()).flatMap(line=>{
    const cols=line.trim().split(/\t/);
    if(cols.length===1) return cols[0].split(/[,;\s]+/).filter(Boolean).map(lotNo=>({lotNo,partNo:'',quantity:0}));
    if(cols.length>3 || (cols[2] && !/^\d+$/.test(cols[2].trim()))) throw Error('Part No. ⇥ LOT ⇥ Qty');
    return [{partNo:cols[0],lotNo:cols[1],quantity:Number(cols[2])||0}];
  }).map(r=>({...r,lotNo:r.lotNo.trim().toUpperCase(),partNo:r.partNo.trim().toUpperCase()}));
  if(!rows.length||rows.length>50||rows.some(r=>!/^[A-Z0-9_-]{1,60}$/.test(r.lotNo))) throw Error('1–50 LOT');
  if(new Set(rows.map(r=>r.lotNo)).size!==rows.length) throw Error('LOT trùng / Duplicate LOT / 중복 LOT');
  return rows;
}
export function LotEntry({configured,lang,initial,onApply,busy}:{
  configured:boolean;lang:string;initial:string;onApply:(rows:Row[])=>void;busy:boolean
}){
 const [text,setText]=useState(''),[error,setError]=useState(''),[loading,setLoading]=useState(false);
 const words=lang==='vi'?['Dán LOT','Thêm','Lấy MES','Không có dữ liệu']:lang==='en'?['Paste LOTs','Add','Get MES','Missing data']:['LOT 붙여넣기','추가','MES 조회','데이터 없음'];
 async function apply(mes:boolean){
  setLoading(true);setError('');
  try{
    const rows=parseLots(text.trim()||initial);
    if(mes){
      const r=await fetch('/api/evaluation/mes-sync?batch=1',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({lotIds:rows.map(x=>x.lotNo)})});
      const p=await r.json();if(!r.ok)throw Error(p.error);
      for(const row of rows){
        const s=p.summaries.find((x:any)=>x.lotId===row.lotNo);
        if(!s||(!s.partNumber&&!s.initialQty))throw Error(words[3]+': '+row.lotNo);
        if(s.partNumber&&row.partNo&&row.partNo!==s.partNumber)throw Error(row.lotNo+' · Part No. '+row.partNo+' ≠ '+s.partNumber);
        row.partNo ||= s.partNumber||'';row.quantity ||= Number(s.initialQty)||0;
      }
    }
    onApply(rows);setText('');
  }catch(e){setError(String(e))}finally{setLoading(false)}
 }
 return <div className="qe-entry">
  <textarea aria-label={words[0]} rows={2} disabled={loading||busy} placeholder={words[0]+' · LOT1, LOT2 / Excel: Part No. ⇥ LOT ⇥ Qty'} value={text} onChange={e=>setText(e.target.value)}/>
  <button type="button" disabled={busy||loading||!text.trim()} onClick={()=>apply(false)}>{words[1]}</button>
  <button type="button" disabled={!configured||busy||loading||!(text.trim()||initial.trim())} onClick={()=>apply(true)}>{!configured?(lang==='vi'?'Chưa cấu hình MES':lang==='ko'?'MES 미설정':'MES not configured'):loading?'…':words[2]}</button>
  {error&&<span role="alert">{error}</span>}
 </div>
}
export function ScopeFields({hideKey,lang,draft,change,records,items}:any){
 const targets:{line:string;machine:string}[]=JSON.parse(draft.targets||'[]');
 const key=draft.linkKey||'';
 const keys=[...new Set<string>(records.map((r:any)=>r.linkKey).filter(Boolean))];
 const w=lang==='vi'?['Mã liên kết','Để trống nếu độc lập','Thêm line / máy','Liên quan']:lang==='en'?['Group ID','Optional','Add line / EQP','Related']:['연결 코드','선택 사항','라인 / 설비 추가','관련 평가'];
 function save(rows:typeof targets){change({targets:JSON.stringify(rows)})}
 return <div className="qe-scope">
   {!hideKey&&<label>{w[0]} <input maxLength={80} list="qe-links" placeholder={w[1]} value={key} onChange={e=>change({linkKey:e.target.value})}/></label>}
   <datalist id="qe-links">{keys.map(k=><option key={k} value={k}/>)}</datalist>
   <button type="button" onClick={()=>save([...targets,{line:'',machine:''}])}>+ {w[2]}</button>
   {targets.map((row,i)=><div className="qe-pair" key={i}>
     {(['line','machine'] as const).map(k=><input key={k} placeholder={k==='line'?'Line':'EQP'} list={k==='machine'?'qe-machine-'+i:'qe-line'} value={row[k]} onChange={e=>save(targets.map((r,j)=>j===i?{...r,[k]:e.target.value}:r))}/>)}
     <datalist id={'qe-machine-'+i}>{items.filter((x:any)=>x.active&&x.kind==='equipment'&&(!row.line||!x.laneLabel||x.laneLabel===row.line)).map((x:any)=><option key={x.code} value={x.label}/>)}</datalist>
     <button type="button" aria-label="Remove" onClick={()=>save(targets.filter((_,j)=>i!==j))}>×</button>
   </div>)}
   <datalist id="qe-line">{items.filter((x:any)=>x.active&&x.kind==='lane').map((x:any)=><option key={x.code} value={x.label}/>)}</datalist>
   {!hideKey&&key.trim()&&<small>{w[3]} · {[...new Set(records.filter((r:any)=>r.linkKey===key.trim()).map((r:any)=>[r.evaluationType,r.evaluationNo,r.product].join(' ')))].join(' · ')||'—'}</small>}
 </div>
}
