export function timestamp(text) {
  const iso = /^(\d{4})-(\d{1,2})-(\d{1,2})[ T](\d{1,2}):(\d{2})(?::(\d{2})(?:\.\d+)?)?$/.exec(text);
  const us = /^(\d{1,2})\/(\d{1,2})\/(\d{2}|\d{4}) (\d{1,2}):(\d{2})(?::(\d{2}))?$/.exec(text);
  if (iso) return Date.UTC(+iso[1], +iso[2] - 1, +iso[3], +iso[4], +iso[5], +(iso[6] || 0));
  if (us) return Date.UTC(us[3].length === 2 ? 2000 + +us[3] : +us[3], +us[1] - 1, +us[2], +us[4], +us[5], +(us[6] || 0));
  return null;
}

export function withoutCancelledEvents(events) {
  const ordered = events.map((event, index) => ({ event, index, time: instant(event.dateTime) }));
  ordered.sort((a, b) => a.time !== null && b.time !== null && a.time !== b.time ? a.time - b.time : b.index - a.index);
  const excluded = new Set(), open = new Map(), outputs = new Map();
  for (const item of ordered) {
    const eventName = String(item.event.eventName || '');
    const cancellation = /cancel/i.test(eventName) || /MULTI_OPERATOR_CANCEL/i.test(String(item.event.comment || ''));
    if (cancellation) {
      excluded.add(item.index);
      if (/TrackOutCancel/i.test(eventName)) {
        const output = outputs.get(item.event.step);
        if (output) { excluded.add(output.index); if (output.input !== undefined) open.set(item.event.step, output.input); }
        outputs.delete(item.event.step);
      }
      if (/TrackInCancel/i.test(eventName)) {
        const input = open.get(item.event.step);
        if (input !== undefined) excluded.add(input);
        open.delete(item.event.step);
      }
      continue;
    }
    if (eventName === 'TrackIn') open.set(item.event.step, item.index);
    if (eventName === 'TrackOut') { outputs.set(item.event.step, { index: item.index, input: open.get(item.event.step) }); open.delete(item.event.step); }
  }
  return events.filter((_, index) => !excluded.has(index));
}
function qty(value) {
  const text = String(value ?? '').replace(/,/g, '').trim();
  return /^\d+(?:\.\d+)?$/.test(text) && Number.isFinite(Number(text)) ? text : '';
}

// See LOT exports are newest first; reverse order breaks equal-minute ties.
export function summarizeStepVisits(events) {
  const ordered = withoutCancelledEvents(events).map((event, index) => ({ ...event, index, time: instant(event.dateTime) }));
  ordered.sort((a, b) => a.time !== null && b.time !== null && a.time !== b.time ? a.time - b.time : b.index - a.index);
  const steps = new Map();
  for (const event of ordered) {
    if (!/^M\d{3}$/.test(event.step) || !['TrackIn', 'TrackOut', 'Scrap'].includes(event.eventName)) continue;
    let visits = steps.get(event.step);
    if (!visits) { visits = []; steps.set(event.step, visits); }
    let visit = visits.at(-1);
    if (event.eventName === 'TrackIn') {
      if (visit && !visit.outAt) visit.state = 'interrupted';
      visit = { eqp: '', inAt: event.dateTime, in: qty(event.qty), outAt: '', out: '', failQty: '', failCodes: '', yld: '', state: 'running' };
      visits.push(visit);
    } else if (event.eventName === 'TrackOut') {
      if (!visit || visit.outAt || !visit.inAt) {
        visit = { eqp: '', inAt: '', in: '', outAt: '', out: '', failQty: '', failCodes: '', yld: '', state: 'outOnly' };
        visits.push(visit);
      }
      visit.outAt = event.dateTime; visit.out = qty(event.qty);
      visit.state = visit.inAt ? 'completed' : 'outOnly';
      visit.yld = yieldText(visit.in,visit.out);
    } else {
      // A scrap outside an open visit cannot be attributed to a paired cycle.
      if (!visit || visit.outAt || !visit.inAt) continue;
      const count = Number(qty(event.changedQty));
      if (count > 0) {
        visit.failQty = String(Number(visit.failQty || 0) + count);
        const code = String(event.comment || '').split(/[\/;]/, 1)[0].trim().slice(0, 80) || 'FAIL';
        visit.failCodes += (visit.failCodes ? '\n' : '') + `${code}*${count}`;
      }
    }
    if (visit && ['TrackIn', 'TrackOut'].includes(event.eventName) && event.eqp && event.eqp !== '-') visit.eqp = event.eqp;
  }
  return Object.fromEntries([...steps].filter(([, visits]) => visits.length));
}

// A receiving Merge carries the cumulative board count. Router processing is a separate visit.
function instant(value) {
  const time=timestamp(value);
  return time==null ? null : time+Number('0.'+(String(value).match(/\.(\d+)$/)?.[1]||0))*1000;
}

export function smtAssembly(summary) {
  const routerIn=(summary.steps?.M033||[]).find(v=>v.inAt)?.inAt;
  const limit=instant(routerIn);
  let last=null;
  for (const r of summary.relations||[]) {
    if(r.eventName!=='Merge'||r.step!=='M033'||!(Number(r.qty)>0)||r.outgoing)continue;
    const at=instant(r.dateTime);
    if(limit!=null && (at==null||at>limit))continue;
    if(!last || (at??0)>(instant(last.dateTime)??0))last=r;
  }
  return last;
}

export function yieldText(input,output){
  return Number(input)>0 && String(output??'')!=='' ? (100*Number(output)/Number(input)).toFixed(1)+'%' : '';
}

export function linkedAssembly(summary,cache){
  const seen=new Set();
  while(summary&&!seen.has(summary.lotId)){
    seen.add(summary.lotId);
    const merge=smtAssembly(summary);
    if(merge)return {merge,source:summary.lotId};
    // A later merge after Router cannot establish the original SMT count.
    if(summary.steps?.M033?.some(v=>v.inAt)) break;
    const sent=(summary.relations||[]).find(r=>r.eventName==='Merge'&&r.step==='M033'&&Number(r.qty)===0);
    const id=summary.mergedInto||sent?.relatedLotId;
    if(!id)break;
    summary=cache.get(id);
  }
  return null;
}

export function reportVisit(summary,step,assembly){
  if(step!=='SMT'){
    const v=summary.steps?.[step]?.at(-1);
    return v?{...v}:null;
  }
  const start=summary.steps?.M010?.at(-1), end=summary.steps?.M015?.at(-1);
  if(!start&&!end)return null;
  const startAt=instant(start?.inAt), endAt=instant(end?.outAt);
  const repeated=startAt!=null && endAt!=null && startAt>endAt;
  const outputVisit=repeated?null:end;
  const failures=[...(summary.steps?.M010||[]),...(summary.steps?.M015||[])];
  const fail=failures.reduce((sum,v)=>sum+(Number(v.failQty)||0),0);
  if(assembly===undefined)assembly=summary.smtReceipt||smtAssembly(summary);
  const assembled=Number(assembly?.qty)||0;
  const input=assembled?String(assembled+fail):start?.in||'';
  const out=outputVisit?.outAt?(assembled?String(assembled):outputVisit.out||''):'';
  return {
    eqp:[...new Set([start?.eqp,outputVisit?.eqp].filter(Boolean))].join(' → '),
    inAt:start?.inAt||'',outAt:outputVisit?.outAt||'',in:input,out,
    failQty:fail?String(fail):'',failCodes:failures.map(v=>v.failCodes).filter(Boolean).join('\n'),
    yld:start?.inAt?yieldText(input,out):''
  };
}
