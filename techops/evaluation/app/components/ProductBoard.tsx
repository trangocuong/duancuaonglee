import {useState} from "react";


const labels={
 vi:["Dự án","Tất cả","Tìm No., sản phẩm, Part No. hoặc LOT","Tiến độ đánh giá sản phẩm mới","Đánh giá hiện tại","Công đoạn","Trạng thái","Lý do","Tổng hợp theo loại đánh giá","Kết quả đánh giá","Chưa có kết quả","Chi tiết đánh giá sản phẩm mới","Chi tiết các đánh giá khác","Không có dữ liệu phù hợp","Phiếu","Chưa bắt đầu","Đang đánh giá","Hoàn thành","Quá hạn","Chờ báo cáo","Phân loại","Bắt đầu thực tế","Người phụ trách","Tổng","Hủy","Đặt lại","Tìm kiếm & Lọc"],
 en:["Project","All","Find No., product, Part No. or LOT","New product progress","Current evaluation","Step","Status","Reason","Summary by evaluation type","Evaluation results","No result","New product evaluation details","Other evaluation details","No matching records","Evaluations","Not started","In progress","Completed","Overdue","Awaiting report","Classification","Actual start","Owner","Total","Cancelled","Reset","Search & filters"],
 ko:["프로젝트","전체","No., 제품, Part No. 또는 LOT 검색","신제품 평가 진행 현황","현재 평가","공정","상태","사유","평가 유형별 요약","평가 결과","결과 없음","신제품 평가 상세","기타 평가 상세","해당 데이터 없음","평가 건수","시작 전","진행 중","완료","지연","보고 대기","분류","실제 시작","담당자","합계","취소","초기화","검색 및 필터"]
};
const core=["DOE","PFQ","PRQ","FQ"];
const volume=["1K","2K","3K","5K","10K"];
const unique=(a:string[])=>[...new Set(a.filter(Boolean))];
const order=(r:any)=>String(r.updatedAt||r.createdAt||"");
function last(rows:any[]){return [...rows].sort((a,b)=>order(b).localeCompare(order(a)))[0]}
function key(r:any){
 return r.projectId?"project:"+r.projectId:r.linkKey?"link:"+r.linkKey:r.linkKey==null&&r.evaluationNo?"no:"+r.evaluationNo:"id:"+r.id;
}
export function projectLabel(r:any){
 const fallback=/^EV-[0-9A-F]{8}$/i.test(r.evaluationNo)?[r.evaluationType,r.product||r.lotNo].filter(Boolean).join(" · "):r.evaluationNo;
 return r.projectName||r.linkKey||fallback||r.product||r.lotNo;
}
export function variantKey(r:any){
 return JSON.stringify([key(r),r.product,r.formFactor||"",r.density||""]);
}
const dates=(v:any)=>Object.values(v||{}).map((s:any)=>s.trackIn).filter(Boolean).sort();
const stepsOf=(l:any)=>l.displayStages||l.stages||{};
const labelStep=(r:any)=>{
 const latest=(r.lots||[]).flatMap((l:any)=>Object.entries(stepsOf(l)).map(([name,v]:any)=>({name,when:v.trackOut||v.trackIn||""}))).filter((s:any)=>s.when).sort((a:any,b:any)=>b.when.localeCompare(a.when))[0];
 return latest?.name||r.currentStep||r.step||"—";
};
export function ProductBoard({records,lang,open}:any){
 const w=labels[lang as keyof typeof labels]||labels.en;
 const [project,choose]=useState(""),[query,search]=useState("");
 const groups=new Map<string,any[]>();
 const isNew=(r:any)=>/NEW[ _-]*PRODUCT/i.test(r.evaluationContent)||Boolean(r.legacyProduct);
 const valid=new Set(records.filter((r:any)=>r.projectId||isNew(r)).map(key));
 for(const r of records){
  const k=key(r);
  if(!valid.has(k))continue;
  if(!groups.has(k))groups.set(k,[]);
  groups.get(k)!.push(r);
 }
 const groupTitle=(rows:any[])=>unique([projectLabel(rows[0]),rows[0].product]).join(" · ");
 const selected=[...groups].filter(([k])=>!project||k===project).flatMap(([,rows])=>rows)
   .filter(r=>[r.projectName,r.evaluationNo,r.product,r.partNo,r.lotNo,r.density,r.formFactor,r.linkKey,...(r.lots||[]).map((l:any)=>l.partNo)].join(" ").toLowerCase().includes(query.trim().toLowerCase()));
 const variants=new Map<string,any[]>();
 for(const r of selected){
  const id=variantKey(r);
  if(!variants.has(id))variants.set(id,[]);
  variants.get(id)!.push(r);
 }
 const types=unique([...core,...volume,...selected.map(r=>r.evaluationType)]);
 const today=new Intl.DateTimeFormat("sv-SE",{timeZone:"Asia/Ho_Chi_Minh"}).format(new Date());
 const state=(r:any)=>{
  if(!r)return w[15];
  if(r.status==="Hoàn thành")return w[17];
  if(r.status==="Hủy")return w[24];
  if(["Hold","ISSUE","Pending"].includes(r.status))return r.status;
  if(r.status==="Delay"||(r.targetDate&&r.targetDate.slice(0,10)<today))return w[18];
  if(r.status==="Chờ báo cáo")return w[19];
  return r.status==="Chờ thực hiện"?w[15]:w[16];
 };
 const colors:Record<string,string>={[w[15]]:"#8093ad",[w[16]]:"#168cda",[w[17]]:"#14995b",[w[18]]:"#df394c",[w[19]]:"#7858bc",ISSUE:"#bc2039",Hold:"#c9770b",Pending:"#a26c11",PASS:"#119460",FAIL:"#d62b47"};
 const color=(s:string)=>colors[s]||"#8293aa";
 const status=(r:any)=><span style={{color:color(state(r)),fontWeight:700}}>{state(r)}</span>;
 const reason=(r:any)=>[r.reason,r.issueAction].filter(Boolean).join(" · ")||r.note?.match(/Status Reason: ([^·]+)/)?.[1]||"—";
 const grid=(result:boolean)=>{
  const get=(r:any)=>result?(["PASS","FAIL"].includes(r.result)?r.result:w[10]):state(r);
  const keys=result?["PASS","FAIL",w[10]]:unique([w[16],w[17],w[18],...selected.map(state)]);
  const totals=keys.map(k=>selected.filter(r=>get(r)===k).length);
  let edge=0;
  const slices=keys.map((k,i)=>{const start=edge;edge+=totals[i]*100/(selected.length||1);return color(k)+" "+start+"% "+edge+"%"});
  return <section className="new-product-section"><div className="new-product-section-title"><strong>✧ {w[result?9:8]}</strong></div>
   <div className="pb-summary"><div className="pb-scroll"><table><thead><tr><th>{result?"PASS / FAIL":w[6]}</th>{types.map(t=><th key={t}>{t}</th>)}<th>{w[23]}</th></tr></thead>
   <tbody>{[...keys,w[23]].map((k,i)=>{const list=i===keys.length?selected:selected.filter(r=>get(r)===k);
    return <tr key={k}><td>{k}</td>{types.map(t=><td key={t}>{list.filter(r=>r.evaluationType===t).length||"–"}</td>)}<td><b>{list.length}</b></td></tr>})}</tbody></table></div>
   <div className="pb-chart"><div className="pb-ring" style={{background:selected.length?"conic-gradient("+slices.join(",")+")":"#e4ebf2"}}><strong>{selected.length}<small>{w[14]}</small></strong></div>
    <div>{keys.map((k,i)=><div key={k}><i style={{background:color(k)}}/>{k} · {selected.length?Math.round(totals[i]*100/selected.length):0}%</div>)}</div></div></div></section>;
 };
 const details=(main:boolean)=>{
  const list=selected.filter(r=>(isNew(r)&&core.includes(r.evaluationType))===main)
   .sort((a,b)=>types.indexOf(a.evaluationType)-types.indexOf(b.evaluationType)||order(b).localeCompare(order(a)));
  const rows=list.flatMap(r=>(r.lots||[{lotNo:r.lotNo,partNo:r.partNo}]).map((l:any)=>({r,l})));
  const steps=unique(["M050","M055",...rows.flatMap(({l})=>Object.keys(stepsOf(l)))]).sort((a,b)=>a==="SMT"?-1:b==="SMT"?1:a.localeCompare(b));
  const columns=["No.","Eval Type","Product","F/F",w[20],"Density","Part No.","SMT LOT","LOT",w[21],...steps,w[6],"PASS / FAIL",w[7],w[22]];
  return <section className="new-product-section"><div className="new-product-section-title"><strong>✧ {w[main?11:12]} · {list.length} {w[14]} / {rows.length} LOT</strong><span>{main?core.join(" → "):unique(list.map(r=>r.evaluationType)).join(" · ")}</span></div>
   <div className="pb-scroll"><table><thead><tr>{columns.map((c,i)=><th key={i} className={steps.includes(c)?"pb-step":c===w[6]?"pb-status":c===w[7]?"pb-reason":""}>{c}</th>)}</tr></thead>
   <tbody>{rows.map(({r,l})=>{
    const stages=stepsOf(l),smt=stages.M010?.source||stages.M015?.source||r.note?.match(/SMT Lot: ([^·]+)/)?.[1]||"—";
    return <tr key={r.id+"-"+l.lotNo}><td><button onClick={()=>open(r)}>{r.evaluationNo||projectLabel(r)}</button></td><td>{r.evaluationType}</td><td>{r.product}</td><td>{r.formFactor||"—"}</td><td>{r.evaluationContent}</td><td>{r.density||"—"}</td><td>{l.partNo||"—"}</td><td>{smt}</td><td><button onClick={()=>open(r)}>{l.lotNo}</button></td>
     <td>{dates(stages)[0]||(!r.lots&&r.startDate)||"—"}</td>
     {steps.map(t=>{const v=stages[t];return <td key={t} title={v?[v.trackIn,v.trackOut,v.equipment,v.scrap].filter(Boolean).join(" · "):""}>
      {!v?"—":<><b style={{color:Number(v.fail)>0?"#bc2039":undefined}}>{v.input||"–"} → {v.output||"–"}</b><small>{v.fail!==""&&v.fail!=null?v.fail+" F · ":""}{v.yield!==""&&v.yield!=null?v.yield+"%":"—"}</small></>}</td>})}
     <td>{status(r)}</td><td>{r.result}</td><td>{reason(r)}</td><td>{r.owner||"—"}</td></tr>})}
     {!rows.length&&<tr><td colSpan={columns.length}>{w[13]}</td></tr>}</tbody></table></div></section>;
 };
 return <section className="new-product-workspace pb">
  <section className="new-product-search-card"><strong>⌕ {w[26]}</strong>
   <label>{w[0]}<select value={project} onChange={e=>choose(e.target.value)}><option value="">{w[1]}</option>{[...groups].map(([k,rows])=><option key={k} value={k}>{groupTitle(rows)}</option>)}</select></label>
   <label>No. / LOT<input type="search" list="pb-nos" placeholder={w[2]} value={query} onChange={e=>search(e.target.value)}/></label>
   <datalist id="pb-nos">{[...groups].filter(([k])=>!project||k===project).flatMap(([,rows])=>unique(rows.map(r=>r.evaluationNo)).map(no=><option key={key(rows[0])+no} value={no}>{groupTitle(rows)}</option>))}</datalist>
   <button onClick={()=>{choose("");search("")}}>{w[25]}</button>
  </section>
  <section className="new-product-section"><div className="new-product-section-title"><strong>✧ {w[3]}</strong><span>{[w[17],w[16],w[18],w[15]].map(k=><b key={k} style={{color:color(k)}}> ● {k} </b>)}</span></div>
  <div className="pb-scroll"><table><thead><tr><th>{w[0]} / No.</th><th>Product</th><th>F/F</th><th>Density</th>{types.map(t=><th className="pb-step" key={t}>{t}</th>)}<th>{w[4]}</th><th>{w[5]}</th><th className="pb-status">{w[6]}</th><th className="pb-reason">{w[7]}</th></tr></thead>
   <tbody>{[...variants].map(([id,list])=>{const r=last(list);return <tr key={id}>
    <td><button onClick={()=>{choose(key(r));search("")}}>{projectLabel(r)}</button>{projectLabel(r)!==r.evaluationNo&&<small>{r.evaluationNo}</small>}</td><td>{r.product}</td><td>{r.formFactor||"—"}</td><td>{r.density||"—"}</td>
    {types.map(t=>{const matches=list.filter(x=>x.evaluationType===t),x=last(matches);return <td key={t}>{x?<button onClick={()=>open(x)} title={[x.evaluationNo,state(x),x.result].join(" · ")} style={{color:color(state(x))}}>{x.status==="Hoàn thành"?"✓":state(x)===w[18]||x.status==="ISSUE"?"!":state(x)===w[15]?"○":"●"}{matches.length>1?" ×"+matches.length:""}</button>:"–"}</td>})}
    <td>{r.evaluationType}</td><td>{labelStep(r)}<small>{r.lots&&r.through+"/"+r.lots.length+" M055"}</small></td><td>{status(r)}</td><td>{reason(r)}</td></tr>})}
    {!selected.length&&<tr><td colSpan={types.length+8}>{w[13]}</td></tr>}</tbody></table></div></section>
  <div className="pb-pair">{grid(false)}{grid(true)}</div>
  {details(true)}{details(false)}
 </section>
}
