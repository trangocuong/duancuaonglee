import {useEffect,useState} from "react";

type Lot = {lotNo:string;partNo:string;quantity:number;status?:string;step?:string;stages?:Record<string,any>};
type Props={lang:string;reportId?:number;evaluationId?:number;lots:Lot[]};
const labels={
 vi:["Công đoạn","Trạng thái","Đồng bộ MES","Dữ liệu đã lưu","Đang lấy MES…","Chưa kết nối MES","Không lấy được MES","Làm mới MES","Chưa có lịch sử","Tìm LOT"],
 ko:["공정","상태","MES 동기화","저장된 데이터","MES 조회 중…","MES 미연결","MES 조회 실패","MES 새로고침","이력 없음","LOT 검색"],
 en:["Step","Status","MES sync","Saved data","Loading MES…","MES offline","MES unavailable","Refresh MES","No history","Find LOT"]
};
function stepFor(lot:Lot,summary:any){
 if(summary) return summary.currentStep||Object.entries(summary.steps||{}).flatMap(([step,vs]:any)=>vs.map((v:any)=>({step,time:v.outAt||v.inAt||""}))).sort((a,b)=>b.time.localeCompare(a.time))[0]?.step||"—";
 const entries=Object.entries(lot.stages||{}).filter(([,v])=>v.trackIn||v.trackOut||v.input||v.output);
 return entries.sort(([,a],[,b])=>String(b.trackOut||b.trackIn||"").localeCompare(String(a.trackOut||a.trackIn||"")))[0]?.[0]||lot.step||"—";
}
export default function LotProgress({lang,reportId,evaluationId,lots}:Props){
 const w=labels[lang as keyof typeof labels]||labels.en;
 const [rows,setRows]=useState<any[]>([]),[loading,setLoading]=useState(true),[offline,setOffline]=useState(false),[error,setError]=useState(false);
 const [query,setQuery]=useState(""),[refresh,setRefresh]=useState(0);
 const url="/api/evaluation/mes-sync?"+(reportId?"reportId="+reportId:"evaluationId="+evaluationId);
 useEffect(()=>{
   const controller=new AbortController();
   const signal=controller.signal;
   let running=false;
   async function read(method:string,force=false){
     const response=await fetch(url+(force?"&refresh=1":""),{method,signal,cache:"no-store"});
     if(!response.ok) throw Error(String(response.status));
     const p=await response.json();
     if(signal.aborted)return false;
     setRows(reportId?p.summaries:p.summary?[{...p.summary,syncedAt:p.syncedAt},...(p.related||[])]:[]);
     setOffline(p.configured===false);
     return p.configured!==false;
   }
   async function sync(force=false){
     if(running)return;
     running=true;setLoading(true);setError(false);
     try{if(await read("GET"))await read("POST",force)}
     catch{if(!signal.aborted)setError(true)}
     finally{running=false;if(!signal.aborted)setLoading(false)}
   }
   void sync(refresh>0);
   const timer=setInterval(()=>{if(!document.hidden)void sync()},3600000);
   return ()=>{controller.abort();clearInterval(timer)};
 },[url,refresh]);
 const byId=new Map(rows.map(s=>[s.lotId,s]));
 const shown=lots.filter(l=>l.lotNo.toUpperCase().includes(query.trim().toUpperCase()));
 return <section className="qe-progress">
   <div className="qe-progress-head"><strong>{shown.length} LOT</strong>
    {lots.length>5&&<input type="search" placeholder={w[9]} value={query} onChange={e=>setQuery(e.target.value)}/>}
    <span role="status">{loading?w[4]:offline?w[5]:error?w[6]:""}</span>
    {!offline&&<button type="button" disabled={loading} onClick={()=>setRefresh(n=>n+1)}>{w[7]}</button>}
   </div>
   <div className="qe-progress-grid"><table><thead><tr><th>LOT</th><th>Part No.</th><th>{w[0]}</th><th>{w[1]}</th><th>Qty</th><th>{w[2]}</th></tr></thead>
    <tbody>{shown.map(l=>{
      const s=byId.get(l.lotNo);
      return <tr key={l.lotNo}><td><strong>{l.lotNo}</strong></td><td>{s?.partNumber||l.partNo||"—"}</td>
       <td><b>{stepFor(l,s)}</b></td><td>{s?.status||(s?"—":l.status||"—")}</td><td>{s?s.currentQty||"—":l.quantity}</td>
       <td>{s?.syncedAt?new Date(s.syncedAt).toLocaleString(lang):s?"MES":w[3]}</td></tr>
    })}</tbody></table></div>
   {shown.map(l=>{
     const s=byId.get(l.lotNo);
     const visits=s?Object.entries(s.steps||{}).flatMap(([step,vs]:any)=>vs.map((v:any)=>({step,...v}))):Object.entries(l.stages||{}).filter(([,v])=>v.trackIn||v.trackOut||v.input||v.output).map(([step,v])=>({step,inAt:v.trackIn,outAt:v.trackOut,in:v.input,out:v.output,state:v.equipment}));
     if(!visits.length)return null;
     return <details key={l.lotNo}><summary>{l.lotNo} · {visits.length} {w[0]}</summary><table><thead><tr><th>{w[0]}</th><th>Track In</th><th>Track Out</th><th>{s?w[1]:"EQP"}</th></tr></thead>
     <tbody>{visits.map((v,i)=><tr key={i}><td>{v.step}</td><td>{v.inAt} · {v.in??"—"}</td><td>{v.outAt} · {v.out??"—"}</td><td>{v.state}</td></tr>)}</tbody></table></details>
   })}
   {!reportId&&rows.slice(1).map(r=><p key={r.lotId}>{r.lotId} · {r.status} · {r.currentQty}</p>)}
 </section>
}
