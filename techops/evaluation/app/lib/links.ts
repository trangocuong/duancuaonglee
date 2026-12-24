export function links(payload:Record<string,unknown>) {
  const result:{linkKey?:string;targets?:string}={};
  if (payload.linkKey != null) result.linkKey=String(payload.linkKey).trim().slice(0,80);
  if (payload.targets !== undefined) {
    const rows=JSON.parse(String(payload.targets));
    if (!Array.isArray(rows)||rows.length>100) throw Error('Invalid line / EQP');
    result.targets=JSON.stringify(rows.map(row=>({
      line:String(row.line||'').trim().slice(0,60), machine:String(row.machine||'').trim().slice(0,100)
    })).filter(row=>row.line||row.machine));
  }
  return result;
}
