import {reportVisit,linkedAssembly,yieldText} from '../../../src/modules/lot/lot-visit.js';
export function stagesFor(lot:any, cache:Map<string,any>){
 const stages:any=Object.create(null), ids:string[]=[];
 let id=lot.lotNo, boards:any;
 while(id&&!ids.includes(id)){
  ids.push(id);
  const summary=cache.get(id);
  if(summary){
   if(!boards&&(summary.steps?.M010||summary.steps?.M015))boards=summary;
  }
  for(const step of Object.keys(summary?.steps||{})){
   if((step==='M010'||step==='M015')&&boards!==summary)continue;
   const v=reportVisit(summary,step,null);
   if(v) stages[step]={equipment:v.eqp,trackIn:v.inAt,trackOut:v.outAt,input:v.in,output:v.out,
    fail:v.failQty,scrap:v.failCodes,yield:String(v.yld??'').replace('%',''),state:v.state,source:id,visit:id+'|'+v.inAt};
  }
  id=summary?.mergedInto;
 }
 if(boards){
  const {merge:assembly,source:destination}=linkedAssembly(boards,cache)||{};
  const v=reportVisit(boards,'SMT',assembly||null);
  const source=destination||boards.lotId;
  if(v)stages.SMT={equipment:v.eqp,trackIn:v.inAt,trackOut:v.outAt,input:v.in,output:v.out,
    fail:v.failQty,scrap:v.failCodes,yield:v.yld.replace('%',''),source,visit:source+'|SMT|'+(assembly?.dateTime||v.inAt)};
 }
 for(const [key,manual] of Object.entries(lot.stages||{}) as any){
  if(!manual||typeof manual!=='object')continue;
  const stage=stages[key]||{};
  if(manual.visit && manual.visit!==visitId(stage))continue;
  for(const [k,v] of Object.entries(manual)){
   if(!manual.visit&&stage.source&&stage[k]!=null&&stage[k]!=='')continue;
   if(v!==''&&v!=null&&['trackIn','trackOut','input','output','equipment','fail','scrap','yield'].includes(k))stage[k]=v;
  }
  if((manual.visit||!stage.source)&&(manual.input!=null||manual.output!=null))stage.yield=manual.yield;
  stages[key]=stage;
 }
 for(const stage of Object.values(stages) as any){
  if(!stage.yield&&stage.yield!==0&&Number(stage.input)>0&&String(stage.output??'')!=='')
    stage.yield=yieldText(stage.input,stage.output).replace('%','');
 }
 return stages;
}
export function visitId(stage:any){return stage?.visit||''}
export function passed(v:any){
 if(!v?.trackIn||!v.trackOut||v.state&&v.state!=='completed')return false;
 const millis=(s:string)=>Date.parse(String(s).trim().replaceAll('/','-').replace(' ','T').replace(/(\.\d{3})\d+/, '$1'));
 return millis(v.trackOut)>=millis(v.trackIn);
}
export function decorate(report:any,cache:Map<string,any>){
 const lots=report.lots.map((lot:any)=>{
  const mes=lot.snapshot?null:cache.get(lot.lotNo);
  return {...lot,partNo:lot.partNo||mes?.partNumber||'',quantity:lot.quantity||Number(mes?.initialQty)||0,displayStages:lot.snapshot||stagesFor(lot,cache)};
 });
 const through=lots.filter((l:any)=>passed(l.displayStages.M055)).length;
 const started=lots.some((l:any)=>Object.values(l.displayStages).some((s:any)=>s.trackIn||s.trackOut));
 const automatic=['Chờ thực hiện','Đang đánh giá','Chờ báo cáo'].includes(report.status);
 return {...report,lots,through,quantity:lots.reduce((sum:number,l:any)=>sum+l.quantity,0),status:automatic?(through===lots.length&&lots.length?'Chờ báo cáo':started?'Đang đánh giá':'Chờ thực hiện'):report.status};
}
