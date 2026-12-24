// CSV interchange for administrator-managed daily field definitions.
export const FIELD_HEADERS = ["항목명", "영문명", "베트남어명", "입력유형", "순서", "상위항목", "선택값", "선택순서", "상위선택값"];
export const EXTENDED_HEADERS = [...FIELD_HEADERS, "선택값 EN", "선택값 VI"];
export const CODE_HEADERS = [...EXTENDED_HEADERS, "field_code"];
export function fieldCsv(rows, extended = rows.some(row => row.length === EXTENDED_HEADERS.length), coded = rows.some(row => row.length === CODE_HEADERS.length)) {
  const cell = value => {
    let s = String(value ?? "");
    // Excel must treat user-entered formulas as text. The importer reverses this prefix.
    if (/^(?:'|[\s]*[=+@-])/.test(s)) s = "'" + s;
    return '"' + s.replaceAll('"', '""') + '"';
  };
  return '\uFEFF' + [coded ? CODE_HEADERS : extended ? EXTENDED_HEADERS : FIELD_HEADERS, ...rows].map(row => row.map(cell).join(',')).join('\r\n') + '\r\n';
}

export function parseFieldCsv(source) {
  if (new TextEncoder().encode(source).length > 1024 * 1024) throw new Error('size');
  const text = source.replace(/^\uFEFF/, '');
  const rows = []; let row = [], value = '', quoted = false, ended = false;
  const endCell = () => { row.push(value); value = ''; ended = false; };
  const endRow = () => { endCell(); if (row.some(v => v.trim())) rows.push(row); row = []; if (rows.length > 5001) throw new Error('rows'); };
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"') { if (text[i + 1] === '"') { value += '"'; i++; } else { quoted = false; ended = true; } }
      else value += ch;
    } else if (ch === ',') endCell();
    else if (ch === '\n' || ch === '\r') { if (ch === '\r' && text[i + 1] === '\n') i++; endRow(); }
    else if (ch === '"' && !value && !ended) quoted = true;
    else { if (ended || ch === '"') throw new Error('csv'); value += ch; }
  }
  if (quoted) throw new Error('csv');
  if (value || row.length || ended) endRow();
  const headers = rows[0]?.length === CODE_HEADERS.length ? CODE_HEADERS : rows[0]?.length === EXTENDED_HEADERS.length ? EXTENDED_HEADERS : FIELD_HEADERS;
  if (!rows.length || rows.some(row => row.length !== headers.length) || !rows[0].every((v, i) => v.trim() === headers[i])) throw new Error('header');
  return rows.slice(1).map(row => row.map(v => v.replace(/\r\n?/g, '\n').replace(/^'(?='|\s*[=+@-])/, '').trim()));
}
