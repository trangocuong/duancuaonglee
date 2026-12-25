import { summarizeLotEvents } from './lot-tracker.js';
import { smtAssembly } from './lot-visit.js';

export function parseMesHistory(payload, lotId) {
  if (payload.status !== 'PASS') throw Error('MES request failed');
  const pages = String(payload.msg || '').trim().split(/\r?\n/).filter(Boolean).map(line => JSON.parse(line.slice(line.indexOf('{'))));
  const headers = String(payload.msg).trim().split(/\r?\n/).filter(Boolean).map(line=>line.slice(0,line.indexOf('{')).trim());
  if(new Set(headers).size!==1) throw Error('Mixed MES replies');
  const count = Number(pages[0]?.PAGES);
  if (!count || pages.length !== count || new Set(pages.map(p => p.PAGENUM)).size !== count) throw Error('Incomplete MES history');
  pages.sort((a,b) => a.PAGENUM-b.PAGENUM);
  const columns = pages[0].COLUMNS;
  const ids = new Set();
  return pages.flatMap((page,index) => {
    if (page.STATUS !== 'PASS' || Number(page.PAGES) !== count || Number(page.PAGENUM) !== index+1) throw Error('Invalid MES page');
    const names = page.COLUMNS || columns;
    if (!Array.isArray(names) || !names.includes('OBJECT_ID') || !names.includes('LOT_ID')) throw Error('Invalid MES columns');
    return page.RESULT.map(values => {
      if (values.length !== names.length) throw Error('Invalid MES row');
      const row = Object.fromEntries(names.map((key,i) => [key,values[i]]));
      if (row.LOT_ID !== lotId || !row.OBJECT_ID || ids.has(row.OBJECT_ID)) throw Error('Invalid MES LOT or duplicate event');
      ids.add(row.OBJECT_ID);
      return row;
    });
  });
}

export async function lookupMesLots(input, env, fetcher = fetch) {
  const queue = [...new Set(String(input).toUpperCase().split(/[\s,;]+/).filter(Boolean))];
  if (!queue.length || queue.length > 50 || queue.some(id => !/^[A-Z0-9_-]{1,60}$/.test(id))) throw Error('Invalid LOT list (1–50)');
  if (!env.MES_URL) throw Error('MES_URL is not configured');
  const summaries = [], seen = new Set();
  while (queue.length) {
    const lotId = queue.shift();
    if (seen.has(lotId)) continue;
    if (seen.size >= 100) throw Error('MES follow-up limit exceeded');
    seen.add(lotId);
    const sql = 'SELECT A.LOT_ID,A.OBJECT_ID,A.PROD_ID,A.EVENT_SEQ,A.EVENT_NAME,A.EVENT_TMSTP,A.STEP_SEQ,A.CHIP_QTY,A.EVENT_CHIP_QTY,A.EQP_ID,A.CUR_LINE_ID,A.EVENT_USER_ID,A.CHG_ATTR_NAME,A.CHG_ATTR_VALS,A.EVENT_COMMENT,A.EVENT_COMMENT_VALS,A.PARENT_EVENT_OBJECT_ID,A.CHILD_EVENT_OBJECT_ID,A.LAST_EVENT_OBJECT_ID,B.LOT_ID AS RELATED_LOT_ID,B.EVENT_NAME AS RELATED_EVENT_NAME FROM MC_LOT_HIST A LEFT JOIN MC_LOT_HIST B ON B.OBJECT_ID=COALESCE(A.CHILD_EVENT_OBJECT_ID,A.PARENT_EVENT_OBJECT_ID) AND A.EVENT_NAME IN (\'Split\',\'Merge\') WHERE A.LOT_ID=:lotId ORDER BY A.EVENT_TMSTP DESC,A.EVENT_SEQ DESC,A.OBJECT_ID DESC';
    const body = new FormData();
    body.set('SUBJECT','HVMD.LH.DPIMGR');
    body.set('REPLAYSUBJECT','HVMD.LH.HV.KTSP');
    body.set('MSG',`SQLEXEC HDR=(DPIMGR,HVMD.LH.HV.KTSP,YODSELOT) QUERY="${sql}" PARAM=(${lotId})`);
    const response = await fetcher(env.MES_URL,{method:'POST',body,redirect:'error',signal:AbortSignal.timeout(30000)});
    if (!response.ok) throw Error(`MES HTTP ${response.status}`);
    const rows = parseMesHistory(await response.json(),lotId);
    if (!rows.length || rows.some(r=>!r.EVENT_NAME || !r.EVENT_TMSTP)) throw Error('Missing MES events');
    const events = rows.map(r => ({eventName:r.EVENT_NAME,dateTime:r.EVENT_TMSTP,qty:r.CHIP_QTY,step:r.STEP_SEQ,eqp:r.EQP_ID,line:r.CUR_LINE_ID,operator:r.EVENT_USER_ID,changedItem:r.CHG_ATTR_NAME || '',changedValues:r.RELATED_LOT_ID || r.CHG_ATTR_VALS || '',changedQty:r.EVENT_CHIP_QTY,comment:r.EVENT_COMMENT_VALS || r.EVENT_COMMENT || ''}));
    const summary = summarizeLotEvents(events,`${lotId}.xls`,rows[0]?.PROD_ID || '');
    summary.lotId = lotId;
    const outgoing=new Set(rows.filter(r=>r.EVENT_NAME==='Merge'&&r.PARENT_EVENT_OBJECT_ID).map(r=>r.EVENT_TMSTP+'|'+r.RELATED_LOT_ID));
    for(const r of summary.relations)if(outgoing.has(r.dateTime+'|'+r.relatedLotId))r.outgoing=true;
    const assembly=smtAssembly(summary);
    if (assembly && rows.some(r=>r.EVENT_NAME==='TrackIn' && /^M0[5-7]\d$/.test(r.STEP_SEQ)&&r.EVENT_TMSTP>=assembly.dateTime)) {
      summary.initialQty = String(assembly.qty);
    }
    summary.currentStep = events.find(event=>event.step)?.step || "";
    summaries.push(summary);
    const terminal = rows[0];
    const row = terminal.EVENT_NAME === 'Terminated'
      ? rows.find(r=>r.OBJECT_ID===terminal.LAST_EVENT_OBJECT_ID) : terminal;
    if (row?.EVENT_NAME === 'Merge' && row.PARENT_EVENT_OBJECT_ID && row.RELATED_LOT_ID && String(row.CHIP_QTY)==='0') {
      if (!/^[A-Z0-9_-]{1,60}$/.test(row.RELATED_LOT_ID)) throw Error('Invalid related LOT');
      summary.mergedInto = row.RELATED_LOT_ID;
      if (!seen.has(row.RELATED_LOT_ID)) queue.push(row.RELATED_LOT_ID);
    }
  }
  return summaries;
}
