import {useState} from 'react';
import {numberBase,availableNumber} from '../../../src/modules/evaluation-number.js';
import {LotEntry,ScopeFields} from './Entry';
import LotProgress from './LotProgress';
import {passed,visitId} from '../lib/visits';
import {yieldText} from '../../../src/modules/lot/lot-visit.js';
import {translateDynamic} from '../i18n';

const words={
 vi:['Phiếu đánh giá','Dự án sản phẩm mới','Tạo dự án','Người phụ trách','Ngày kế hoạch','Phân loại','Kết luận','Đã gửi báo cáo · Hoàn thành','Xác nhận đã gửi báo cáo bên ngoài và đóng phiếu?','Lưu','Thêm công đoạn','Đã qua M055','Chờ báo cáo','Lỗi','Lịch sử','Chọn MDL hoặc SSD trước khi tạo phiếu','Tên dự án','Xóa LOT?','Số lượng yêu cầu','Đóng','Công đoạn','Hủy đánh giá','Lưu và theo dõi MES','Đánh giá số lượng'],
 en:['Evaluation','New product project','Create project','Owner','Plan date','Classification','Conclusion','Report sent · Complete','Confirm external report sent and close?','Save','Add step','Passed M055','Awaiting report','Defects','History','Select MDL or SSD first','Project name','Remove LOT?','Requested quantity','Close','Process','Cancel evaluation','Save and track MES','Volume evaluation'],
 ko:['평가서','신제품 프로젝트','프로젝트 생성','담당자','계획일','분류','결론','보고 완료 · 종료','외부 보고 후 평가를 종료하시겠습니까?','저장','공정 추가','M055 통과','보고 대기','불량','이력','MDL 또는 SSD를 먼저 선택하세요','프로젝트명','LOT 삭제?','요청 수량','닫기','공정','평가 취소','저장 후 MES 추적','수량 평가']
};
export function Sheet({draft:d,change,lang,info,configured,items,classes,types,steps,forms,lanes,close,save,busy,error,readOnly,onSync,onEdit}:any){
 const w=words[lang as keyof typeof words]||words.en;
 const tr=(s:string)=>s==='Chờ báo cáo'?w[12]:s==='Hủy'?w[21]:translateDynamic(s,lang);
 const [active,select]=useState(''),[extra,setExtra]=useState('');
 const locked=readOnly;
 const patch=(p:any)=>change((old:any)=>({...old,...p}));
 const lots=d.lots;
 function edit(i:number,p:any){patch({lots:lots.map((l:any,j:number)=>i===j?{...l,...p}:l)})}
 const project=d.classification==='NEW PRODUCT';
 const records=info.records||[];
 const previewNo=!d.id&&d.evaluationType?availableNumber(numberBase(d.evaluationType),records.map((r:any)=>r.evaluationNo)):tr('Chọn hoặc nhập No.');
 const prior=records.filter((r:any)=>!d.projectId||r.projectId===d.projectId);
 const numbers=[...new Set<string>(prior.map((r:any)=>r.evaluationNo).filter(Boolean))];
 const specs=(r:any)=>r?{product:r.product||'',formFactor:r.formFactor||'',density:r.density||''}:{};
 const suggestNo=(value:string)=>{
  const hits=prior.filter((r:any)=>r.evaluationNo===value);
  const r=hits[0];
  const same=hits.every((x:any)=>x.projectId===r.projectId&&x.product===r.product&&x.density===r.density&&x.formFactor===r.formFactor);
  if(!r||d.id||!same||d.product&&r.product!==d.product){patch({evaluationNo:value});return}
  const filled=Object.fromEntries(Object.entries(specs(r)).filter(([k])=>!d[k]));
  patch({...filled,evaluationNo:value,...(!d.projectId&&!d.projectName&&r.projectId&&(!d.product||d.product===r.product)?{projectId:r.projectId,classification:d.classification||r.evaluationContent}:{})});
 };
 function selectProject(value:string){
  const p=info.projects.find((p:any)=>p.id===Number(value));
  const recent=p&&records.find((r:any)=>r.projectId===p.id);
  patch({projectId:p?.id,projectName:'',linkKey:'',product:p?.product||'',classification:d.classification||(p?'NEW PRODUCT':''),
   ...(!d.id?{formFactor:(!d.projectId&&d.formFactor)||recent?.formFactor||'',density:(!d.projectId&&d.density)||recent?.density||''}:{})});
 }
 const latest=(l:any)=>l.displayStages||l.stages||{};
 const count=lots.filter((l:any)=>passed(latest(l).M055)).length;
 const options=(list:any[])=>[...new Set(list.filter(Boolean))].map(x=><option key={x} value={x}>{x}</option>);
 const current=lots.findIndex((l:any)=>l.lotNo===active),lot=lots[current];
 const add=(rows:any[])=>{
  const next=[...lots];
  for(const row of rows){
   const i=next.findIndex(l=>l.lotNo===row.lotNo);
   if(i<0)next.push({...row,stages:{}});
   else next[i]={...next[i],quantity:row.quantity||next[i].quantity,partNo:row.partNo||next[i].partNo};
  }
  patch({lots:next});
 };
 const cached=(rows:any[])=>{
  const cache=new Map(rows.map(r=>[r.lotId,r]));
  if(rows.length)onSync(cache);
 };
 const fields=['trackIn','trackOut','input','output','fail','scrap','yield','equipment'];
 function updateStage(step:string,key:string,value:string){
  const original=lot.stages?.[step]||{};
  const visit=visitId(latest(lot)[step]);
  const entry={...(original.visit&&original.visit!==visit?{}:original),[key]:value,visit};
  if(value==='')delete entry[key];
  const next={...lot,stages:{...lot.stages,[step]:entry}};
  const stage={...latest(lot)[step],...entry};
  if(key==='input'||key==='output')stage.yield=entry.yield||yieldText(stage.input,stage.output).replace('%','');
  edit(current,{...next,displayStages:{...latest(lot),[step]:stage}});
 }
 return <div className="modal-backdrop"><form className="qe-sheet" role="dialog" aria-modal="true" onSubmit={e=>{e.preventDefault();if(!locked&&!busy&&(d.status!=='Hủy'||confirm(w[21]+'?')))save(d)}}>
  <header><b>{w[0]} · {d.evaluationNo||d.evaluationType}</b><span>{count}/{lots.length} {w[11]} · {tr(d.status)}</span>
  {onEdit&&<button type="button" onClick={onEdit}>{tr('Update')}</button>}
  <button type="button" disabled={busy} onClick={close}>{w[19]} ×</button></header>
  {error&&<div role="alert" className="form-error">{error}</div>}
  <div className="qe-body">
  <fieldset disabled={locked||busy} className="qe-meta">
  <label>{w[5]}<select required value={d.classification} onChange={e=>patch({classification:e.target.value})}><option value="">—</option>{options([...classes,d.classification])}</select></label>
  {(project||info.projects.length>0)&&<label>{w[1]}<select value={d.projectId||''} onChange={e=>selectProject(e.target.value)}><option value="">{project?'＋ '+w[2]:'—'}</option>{info.projects.map((p:any)=><option key={p.id} value={p.id}>{p.name} · {p.product}</option>)}</select></label>}
  {project&&!d.projectId&&<label>{w[16]}<input required maxLength={120} value={d.projectName||''} onChange={e=>patch({projectName:e.target.value})}/></label>}
  <label>Product / Model<input list="catalog-products" required={project} readOnly={!!d.projectId} value={d.product} onChange={e=>patch({product:e.target.value})}/></label>
  <label>Eval Type<select required value={types.includes(d.evaluationType)?d.evaluationType:'qty'} onChange={e=>patch({evaluationType:e.target.value==='qty'?'':e.target.value})}>{options(types)}<option value="qty">{w[23]}…</option></select></label>
  {!types.includes(d.evaluationType)&&<label>{w[18]}<input required placeholder="4K" maxLength={50} value={d.evaluationType} onChange={e=>patch({evaluationType:e.target.value.toUpperCase()})}/></label>}
  <label>{w[3]}<select required value={d.ownerId||''} onChange={e=>patch({ownerId:+e.target.value})}>{info.people.map((p:any)=><option key={p.id} value={p.id}>{p.name} ({p.username})</option>)}</select></label>
  <label>{w[4]}<input type="date" value={d.targetDate||''} onChange={e=>patch({targetDate:e.target.value})}/></label>
  <label>ASSY Lane<select value={d.lane} onChange={e=>patch({lane:e.target.value})}><option value="">—</option>{options([...lanes,d.lane])}</select></label>
  <label>Form Factor<input list="qe-forms" value={d.formFactor} onChange={e=>patch({formFactor:e.target.value})}/><datalist id="qe-forms">{options(forms)}</datalist></label>
  <label>Density<input list="qe-density" maxLength={100} value={d.density||''} onChange={e=>patch({density:e.target.value})}/><datalist id="qe-density">{options(prior.map((r:any)=>r.density))}</datalist></label>
  <label>No.<input list="qe-numbers" maxLength={50} placeholder={previewNo} value={d.evaluationNo} onChange={e=>patch({evaluationNo:e.target.value})} onBlur={e=>suggestNo(e.target.value.trim())}/></label>
  <datalist id="qe-numbers">{numbers.map(no=>{const r=prior.find((x:any)=>x.evaluationNo===no);return <option key={no} value={no}>{[r.projectName,r.product,r.formFactor,r.density].filter(Boolean).join(' · ')}</option>})}</datalist>
  <label>Start Step<select value={d.startStep} onChange={e=>patch({startStep:e.target.value})}>{options([...steps,d.startStep])}</select></label>
  </fieldset>
  {!locked&&<><ScopeFields hideKey lang={lang} draft={d} change={patch} records={[]} items={items}/>
   <LotEntry configured={configured} lang={lang} busy={busy} initial="" onApply={add}/></>}
  {d.id&&!lots.every((l:any)=>l.snapshot)&&<LotProgress syncOnly onRows={cached} lang={lang} reportId={d.id} lots={lots}/>}
  <div className="qe-grid"><table><thead><tr><th>LOT ID</th><th>Part No.</th><th>Qty</th>{['M050','M055'].flatMap(step=>['IN','OUT',w[13],'Yield'].map(h=><th key={step+h}>{step} {h}</th>))}<th/></tr></thead>
  <tbody>{lots.map((l:any,i:number)=><tr key={l.lotNo} className={active===l.lotNo?'selected':''}>
   <td><button type="button" onClick={()=>select(active===l.lotNo?'':l.lotNo)}>{active===l.lotNo?'▾':'▸'} {l.lotNo}</button></td>
   <td><input disabled={locked} value={l.partNo} onChange={e=>edit(i,{partNo:e.target.value})}/></td>
   <td><input disabled={locked} type="number" min="0" value={l.quantity||''} onChange={e=>edit(i,{quantity:+e.target.value})}/></td>
   {['M050','M055'].flatMap(step=>{const s=latest(l)[step]||{};return [s.trackIn,s.trackOut,s.fail,s.yield].map((v,k)=><td key={step+k} title={s.source||''}>{v==null||v===''?'—':String(v)+(k===3?'%':'')}</td>)})}
   <td>{!locked&&<button type="button" onClick={()=>{if(confirm(w[17]))patch({lots:lots.filter((_:any,j:number)=>i!==j)})}}>×</button>}</td></tr>)}</tbody></table></div>
  {lot&&<fieldset disabled={locked} className="qe-stage"><legend>{active} · {w[20]}</legend>
  <div className="qe-grid"><table><thead><tr>{[w[20],'Track In','Track Out','Input','Output',w[13],'Fail code','Yield %','EQP'].map(x=><th key={x}>{x}</th>)}</tr></thead>
  <tbody>{[...new Set(['M050','M055',...Object.keys(latest(lot)),...Object.keys(lot.stages||{})])].map(step=><tr key={step}><td>{step}<small>{latest(lot)[step]?.source}</small></td>
  {fields.map((key,k)=>{const numeric=[2,3,4,6].includes(k);return <td key={key}><input aria-label={step+' '+key} type={numeric?'number':'text'} min={numeric?0:undefined} step={k===6?'any':undefined} placeholder={k<2?'YYYY-MM-DD HH:mm:ss':'—'} value={latest(lot)[step]?.[key]??''} onChange={e=>updateStage(step,key,e.target.value)}/></td>})}</tr>)}</tbody></table></div>
  {!locked&&<><input list="qe-steps" value={extra} onChange={e=>setExtra(e.target.value)}/><datalist id="qe-steps">{options(steps)}</datalist><button type="button" onClick={()=>{const key=extra.trim();if(key&&!latest(lot)[key])updateStage(key,'equipment','');setExtra('')}}>＋ {w[10]}</button></>}
  </fieldset>}
  <fieldset disabled={locked} className="qe-meta">
   <label>Status<select value={d.status} onChange={e=>patch({status:e.target.value})}>{[...new Set([d.status,'Chờ thực hiện','Đang đánh giá','Hold','ISSUE','Pending','Hủy'])].map(s=><option key={s} value={s}>{tr(s)}</option>)}</select></label>
   <label>PASS / FAIL<select value={d.result||'-'} onChange={e=>patch({result:e.target.value})}>{options(['-','PASS','FAIL'])}</select></label>
   <label>{d.status==='ISSUE'?tr('Sự cố'):'Reason'}<textarea maxLength={500} value={d.reason} onChange={e=>patch({reason:e.target.value})}/></label>
   {(['ISSUE','Hold'].includes(d.status)||d.issueAction)&&<label>{tr('Biện pháp xử lý')}<textarea maxLength={2000} value={d.issueAction||''} onChange={e=>patch({issueAction:e.target.value})}/></label>}
   <label>{w[6]}<textarea value={d.conclusion||''} onChange={e=>patch({conclusion:e.target.value})}/></label>
  </fieldset>
  {!!d.events?.length&&<details><summary>{w[14]}</summary>{d.events.map((e:any,i:number)=><p key={i}>{new Date(e.recorded.replace(' ','T')+'Z').toLocaleString()} · {e.display_name} · {tr(e.event)} {[e.problem,e.action].filter(Boolean).join(' → ')}</p>)}</details>}
  </div>
  {!locked&&<footer><span>{lots.length} LOT · {lots.reduce((n:number,l:any)=>n+Number(l.quantity),0)} PCS</span>
   {d.id&&<button type="button" disabled={busy} onClick={e=>{if(e.currentTarget.form?.reportValidity()&&confirm(w[8]))save({...d,status:'Hoàn thành',confirmSent:true})}}>{w[7]}</button>}
   <button className="primary" disabled={busy||!lots.length} type="submit">{d.id?w[9]:w[22]}</button></footer>}
 </form></div>
}
