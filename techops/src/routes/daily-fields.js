import {
  json, html, plainText, redirect,
  escapeHtml,
} from "../utils/helpers.js";
import {
  layout, dailyWorkSubtabs, forbiddenResponse,
} from "../views/layout.js";
import {
  fieldCsv, parseFieldCsv,
} from "../modules/daily/daily-field-csv.js";
import {
  CLASSIFICATION_CODES,
  DAILY_CLASSIFICATION_ROWS,
  classificationOptions,
} from "../config/daily-config.js";
import {
  DEFAULT_LANG,
  STANDARD_OPTION_LABELS,
  DAILY_STATUS_LABELS,
  getLang,
  t,
} from "../i18n/index.js";
import {
  normalizeDailyStatusCode,
  resolveTrilingualText,
  buildDisplayTranslationMap,
  warmTranslationCache,
  translatedText,
} from "../modules/translation/translation-service.js";
import { RETIRED_CODES, lotWords } from "../modules/lot/lot-info.js";

export const DAILY_CLASSIFICATION_VALUES = new Set(DAILY_CLASSIFICATION_ROWS.flat().filter(Boolean));


async function reservedFieldName(env, ...names) {
  const matches = await env.DB.prepare("SELECT code FROM tech_daily_field_alias WHERE alias IN (?,?)")
    .bind(names[0], names[1] || names[0]).all();
  return matches.results.some(({code}) => RETIRED_CODES.has(code) || code === "lot_id");
}

export function resolveFieldLabel(field, lang, translationMap = new Map()) {
  if (lang === "en" && field.label_en) return field.label_en;
  if (lang === "vi" && field.label_vi) return field.label_vi;
  const template = DAILY_REPORT_FIELD_TEMPLATE[TEMPLATE_CODES.indexOf(field.field_code)];
  if (template && lang !== "ko") return template[lang === "vi" ? 2 : 1];
  return translatedText(field.label, translationMap) || field.label;
}

// tech_daily_update_value 한 행(value/value_en/value_vi)을 뷰어의 화면 언어에 맞는
// 텍스트로 바꾼다 — resolveFieldLabel과 완전히 같은 패턴(번역이 없으면 원문 폴백).
export function resolveValueText(row, lang, translationMap = new Map()) {
  if (lang === "en" && row.value_en) return row.value_en;
  if (lang === "vi" && row.value_vi) return row.value_vi;
  return translatedText(row.value, translationMap) || row.value;
}

export const IDENTIFIER_DAILY_FIELDS = new Set(["lot_id", "lot_number", "part_number"]);
export const isIdentifierField = (field) => IDENTIFIER_DAILY_FIELDS.has(field?.field_code);

export function displayOption(option, lang, translations, status = false) {
  const custom = lang === "ko" ? null : option?.[`value_${lang}`];
  return custom && custom !== option.value ? custom : resolveOptionValue(option.value, lang, translations, status);
}

export function resolveOptionValue(value, lang, translationMap = new Map(), isStatus = false) {
  const code = isStatus ? normalizeDailyStatusCode(value) : null;
  if (!isStatus && lang === "ko" && DAILY_CLASSIFICATION_VALUES.has(value)) return value;
  const standard = code
    ? (DAILY_STATUS_LABELS[code]?.[lang] || DAILY_STATUS_LABELS[code]?.ko || value)
    : (STANDARD_OPTION_LABELS[value]?.[lang] || value);
  return standard !== value ? standard : (translatedText(value, translationMap) || value);
}

// updates: tech_daily_update 행 배열(각 .id 필요). 각 행에 .fieldValues(뷰어 언어로 이미

export async function loadDailyFields(env, includeRetired = false) {
  const fields = await env.DB.prepare(`SELECT * FROM tech_daily_field ORDER BY sort_order, id`).all();
  const options = await env.DB.prepare(`SELECT * FROM tech_daily_field_option ORDER BY field_id, sort_order, id`).all();
  const optionsByField = {};
  const optionValueById = {};
  for (const o of options.results) {
    (optionsByField[o.field_id] ||= []).push(o);
    optionValueById[o.id] = o.value;
  }
  const populated = fields.results.map(f => ({ ...f, options: optionsByField[f.id] || [] }));
  return { fields: includeRetired ? populated : activeDailyFields(populated), optionValueById };
}

export function activeDailyFields(fields) {
  if (!hasDailyClassification(fields)) return fields;
  return fields.filter(f => !RETIRED_CODES.has(f.field_code) && f.field_code !== "category").map(field => {
    const level = CLASSIFICATION_CODES.indexOf(field.field_code);
    if (level < 0) return field;
    const allowed = new Set(classificationOptions(level));
    return { ...field, options: field.options?.filter(o => allowed.has(o.value)) };
  });
}

export function hasDailyClassification(fields) {
  return CLASSIFICATION_CODES.every(code => fields.some(field => field.field_code === code));
}

const TEMPLATE_CODES = [...CLASSIFICATION_CODES, "additional_input", "part_number", "lot_id"];
export const DAILY_REPORT_FIELD_TEMPLATE = [
  ["소속부서", "Department", "Bộ phận", "select", 10, "item"],
  ["업무구분", "Work Category", "Phân loại công việc", "select", 20, "update"],
  ["업무유형", "Work Type", "Loại công việc", "select", 30, "update"],
  ["중분류", "Subcategory", "Phân loại phụ", "select", 40, "update"],
  ["소분류", "Detail Category", "Phân loại chi tiết", "select", 50, "update"],
  ["추가입력", "Additional Input", "Thông tin bổ sung", "text", 60, "item"],
  ["파트넘버", "Part Number", "Mã linh kiện", "textarea", 70, "item"],
  ["LOTID", "LOTID", "LOTID", "textarea", 80, "update"],
];

export async function applyDailyReportFieldTemplate(env) {
  const statements = [];
  for (const [index, [label, en, vi, inputType, order, scope]] of DAILY_REPORT_FIELD_TEMPLATE.entries()) {
    statements.push(env.DB.prepare(`INSERT INTO tech_daily_field
      (field_code,label,label_en,label_vi,input_type,sort_order,field_scope)
      VALUES (?,?,?,?,?,?,?)
      ON CONFLICT(field_code) DO UPDATE SET input_type=excluded.input_type,
        label_en=COALESCE(NULLIF(tech_daily_field.label_en,''),excluded.label_en),
        label_vi=COALESCE(NULLIF(tech_daily_field.label_vi,''),excluded.label_vi)`)
      .bind(TEMPLATE_CODES[index], label, en, vi, inputType, order, scope));
  }
  CLASSIFICATION_CODES.forEach((code, level) => {
    classificationOptions(level).forEach((value, index) => statements.push(env.DB.prepare(
      `INSERT INTO tech_daily_field_option(field_id,value,sort_order)
       SELECT id,?,? FROM tech_daily_field f WHERE field_code=?
       AND NOT EXISTS(SELECT 1 FROM tech_daily_field_option WHERE field_id=f.id AND value=?)`
    ).bind(value, (index + 1) * 10, code, value)));
  });
  await env.DB.batch(statements);
}

export async function handleDailyFieldTemplateApply(request, env, user) {
  if (user.role !== "admin") return forbiddenResponse(user, getLang(request, user), t(getLang(request, user)));
  await applyDailyReportFieldTemplate(env);
  return redirect("/daily-fields?standardApplied=1");
}

export async function fieldTransfer(request, env, user, exporting) {
  const lang = getLang(request, user), L = t(lang);
  if (user.role !== "admin") return forbiddenResponse(user, lang, L);
  const words = L.fieldTransferWords;
  const fields = (await loadDailyFields(env)).fields;
  const options = (await env.DB.prepare("SELECT * FROM tech_daily_field_option ORDER BY sort_order,id").all()).results;
  const byId = new Map(fields.map(f => [f.id, f]));
  if (exporting) {
    const rows = new URL(request.url).searchParams.get("template") === "1" ? [] : fields.flatMap(f => {
      const metadata = [f.label, f.label_en, f.label_vi, f.input_type, f.sort_order, byId.get(f.depends_on_field_id)?.label || ""];
      const choices = f.options;
      return choices.length ? choices.map(o => [...metadata, o.value, o.sort_order, options.find(p => p.id === o.parent_option_id)?.value || "", o.value_en, o.value_vi, f.field_code]) : [[...metadata, "", "", "", "", "", f.field_code]];
    });
    const output = fieldCsv(rows, true, true);
    try { parseFieldCsv(output); } catch { return plainText(L.csvLimit, 413); }
    return new Response(output, { headers: { "content-type": "text/csv; charset=utf-8", "content-disposition": 'attachment; filename="daily-field-settings.csv"', "cache-control": "no-store" } });
  }
  let notice = "", source = "", preview = [], valid = false;
  if (request.method === "POST") {
    try {
      const reader = request.body.getReader(), chunks = []; let size = 0;
      while (true) { const { done, value } = await reader.read(); if (done) break; size += value.length; if (size > 2 * 1024 * 1024) { await reader.cancel(); throw Error("1MB"); } chunks.push(value); }
      const form = await new Response(new Blob(chunks), { headers: { "content-type": request.headers.get("content-type") || "" } }).formData();
      const confirm = form.get("confirm") === "1";
      if (confirm) source = String(form.get("csv") || "");
      else {
        const file = form.get("file");
        if (!file || typeof file.arrayBuffer !== "function" || !file.name.toLowerCase().endsWith(".csv") || file.size > 1024 * 1024) throw Error("CSV UTF-8 / 1MB");
        source = new TextDecoder("utf-8", { fatal: true }).decode(await file.arrayBuffer());
      }
      const rows = parseFieldCsv(source);
      if (!rows.length) throw Error(L.uiNoRows);
      const aliases = new Map((await env.DB.prepare("SELECT alias,code FROM tech_daily_field_alias").all()).results.map(row => [row.alias,row.code]));
      const existing = new Map();
      for (const f of fields) { if (existing.has(f.label)) throw Error(`${L.uiDuplicateField}: ${f.label}`); existing.set(f.label, f); }
      // Resolve identifiers before validating parent links, even when a label was renamed locally.
      const byCode = new Map(fields.map(f => [f.field_code, f]));
      const localNames = new Map(), codes = new Map();
      for (const row of rows) {
        const name = row[0], code = row[11];
        if (!code) continue;
        const match = byCode.get(code);
        if (match && /^custom_[0-9]+$/.test(code) && match.label !== name)
          throw Error(`${L.uiCsvConflict}: ${code} (${match.label} / ${name})`);
        if (!match && ((!/^custom_(?:[0-9]+|[a-f0-9]{32})$/.test(code) && aliases.get(name) !== code) || existing.has(name))) throw Error(`${L.uiCsvConflict}: ${code}`);
        if ((codes.has(code) && codes.get(code) !== name) || (localNames.has(name) && localNames.get(name) !== (match?.label || name))) throw Error(`${L.uiCsvConflict}: ${name}`);
        codes.set(code, name);
        localNames.set(name, match?.label || name);
      }
      for (const row of rows) {
        row[0] = localNames.get(row[0]) || row[0];
        row[5] = localNames.get(row[5]) || row[5];
      }
      const incoming = new Map(), choices = [];
      rows.forEach((r, index) => {
        const [name, en, vi, type, order, parent, value, optionOrder, parentValue, valueEn, valueVi] = r;
        const fail = reason => { throw Error(`${index + 2}: ${reason}`); };
        if (!name || name.length > 200 || r.some(v => v.length > 2000 || /[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(v)) || !["text", "textarea", "select"].includes(type) || !/^\d{1,6}$/.test(order)) fail(L.uiCsvHelp);
        const code = r[11] || existing.get(name)?.field_code || aliases.get(name);
        if (hasDailyClassification(fields) && RETIRED_CODES.has(code)) fail(lotWords[lang].retired);
        if (code === "lot_id" && (type !== "textarea" || parent)) fail(L.uiLotType);
        const metadata = { field_code: r[11] || null, label: name, label_en: en, label_vi: vi, input_type: type, sort_order: Number(order), parent };
        if (incoming.has(name) && JSON.stringify(incoming.get(name)) !== JSON.stringify(metadata)) fail(`${L.uiCsvConflict}: ${name}`);
        const old = existing.get(name);
        if (old && old.input_type !== type) fail(`${L.uiCsvType}: ${name}`);
        if (type !== "select" && (parent || value || parentValue)) fail(L.uiCsvSelect);
        incoming.set(name, metadata);
        if (value) {
          if (!/^\d{1,6}$/.test(optionOrder)) fail(L.uiOptionOrder);
          if (!!parent !== !!parentValue) fail(L.uiParentOption);
          if (code === "status" && !options.some(o => o.field_id === old?.id && o.value === value)) fail(L.uiManagedStatus);
          const choice = { name, value, order: Number(optionOrder), parentValue, valueEn, valueVi };
          if (choices.some(c => c.name === name && c.value === value && c.parentValue === parentValue)) fail(`${L.uiDuplicateOption}: ${value}`);
          choices.push(choice);
        } else if (optionOrder || parentValue) fail(L.uiOptionValue);
        preview.push({ r, status: old ? words[8] : words[7] });
      });
      const all = new Map([...existing].map(([name, f]) => [name, { ...f, parent: byId.get(f.depends_on_field_id)?.label || "" }]));
      for (const [name, f] of incoming) all.set(name, f);
      // Strictly increasing order makes parent links acyclic, including existing children.
      for (const f of all.values()) if (f.parent) {
        const parent = all.get(f.parent);
        if (f.input_type !== "select" || !parent || parent.input_type !== "select" || parent.sort_order >= f.sort_order) throw Error(`${L.uiParentFirst}: ${f.label}`);
      }
      const parentIdFor = c => {
        const name = all.get(c.name).parent;
        return options.filter(o => o.field_id === existing.get(name)?.id && o.value === c.parentValue);
      };
      for (const c of choices) if (c.parentValue) {
        const old = parentIdFor(c);
        const added = choices.filter(p => p.name === all.get(c.name).parent && p.value === c.parentValue);
        if (!old.length && !added.length) throw Error(`${L.uiMissingParent}: ${c.parentValue}`);
      }
      valid = true;
      if (confirm) {
        const statements = [];
        for (const f of [...incoming.values()].sort((a,b) => a.sort_order - b.sort_order)) {
          const old = existing.get(f.label);
          if (old) statements.push(env.DB.prepare("UPDATE tech_daily_field SET label_en=?,label_vi=?,sort_order=?,depends_on_field_id=(SELECT id FROM tech_daily_field WHERE label=?) WHERE id=?").bind(f.label_en || null, f.label_vi || null, f.sort_order, f.parent, old.id));
          else statements.push(env.DB.prepare("INSERT INTO tech_daily_field(field_code,label,label_en,label_vi,input_type,sort_order,depends_on_field_id) SELECT ?,?,?,?,?,?,(SELECT id FROM tech_daily_field WHERE label=?) WHERE NOT EXISTS(SELECT 1 FROM tech_daily_field WHERE label=?)").bind(f.field_code, f.label, f.label_en || null, f.label_vi || null, f.input_type, f.sort_order, f.parent, f.label));
        }
        const claimedOrphans = new Set();
        for (const c of choices.sort((a,b) => all.get(a.name).sort_order - all.get(b.name).sort_order)) {
          const old = options.filter(o => o.field_id === existing.get(c.name)?.id && o.value === c.value && (options.find(p => p.id === o.parent_option_id)?.value || "") === c.parentValue);
          for (const item of old) statements.push(env.DB.prepare("UPDATE tech_daily_field_option SET sort_order=? WHERE id=?").bind(c.order, item.id));
          if (c.parentValue) {
            const orphan = options.find(o => o.field_id === existing.get(c.name)?.id && o.value === c.value && !o.parent_option_id && !claimedOrphans.has(o.id));
            if (!old.length && orphan) {
              claimedOrphans.add(orphan.id);
              statements.push(env.DB.prepare(`UPDATE tech_daily_field_option SET sort_order=?,parent_option_id=(
                SELECT MIN(po.id) FROM tech_daily_field_option po JOIN tech_daily_field pf ON pf.id=po.field_id WHERE pf.label=? AND po.value=?
              ) WHERE id=?`).bind(c.order, all.get(c.name).parent, c.parentValue, orphan.id));
            }
            statements.push(env.DB.prepare(`INSERT INTO tech_daily_field_option(field_id,value,sort_order,parent_option_id)
              SELECT f.id,?,?,po.id FROM tech_daily_field f
              JOIN tech_daily_field pf ON pf.label=?
              JOIN tech_daily_field_option po ON po.field_id=pf.id AND po.value=?
              WHERE f.label=? AND NOT EXISTS(
                SELECT 1 FROM tech_daily_field_option o WHERE o.field_id=f.id AND o.value=? AND o.parent_option_id=po.id
              )`).bind(c.value, c.order, all.get(c.name).parent, c.parentValue, c.name, c.value));
          } else if (!old.length) {
            statements.push(env.DB.prepare(`INSERT INTO tech_daily_field_option(field_id,value,sort_order,parent_option_id)
              SELECT f.id,?,?,NULL FROM tech_daily_field f WHERE f.label=?
              AND NOT EXISTS(SELECT 1 FROM tech_daily_field_option o WHERE o.field_id=f.id AND o.value=? AND o.parent_option_id IS NULL)`)
              .bind(c.value, c.order, c.name, c.value));
          }
        }
        for (const c of choices) {
          if (c.valueEn === undefined) continue; // Legacy files leave existing translations intact.
          statements.push(env.DB.prepare(`UPDATE tech_daily_field_option SET value_en=?,value_vi=?
            WHERE field_id=(SELECT id FROM tech_daily_field WHERE label=?) AND value=?
            AND COALESCE((SELECT p.value FROM tech_daily_field_option p WHERE p.id=tech_daily_field_option.parent_option_id),'')=?`)
            .bind(c.valueEn || null, c.valueVi || null, c.name, c.value, c.parentValue));
        }
        await env.DB.batch(statements);
        notice = `${words[5]} (${incoming.size})`; preview = []; valid = false;
      }
    } catch (error) { valid = false; notice = words[6] + (error instanceof Error ? error.message : "CSV"); }
  }
  return html(layout({ title: words[0], user, lang, activeNav: "daily", mainClass: "daily-work-page", body: `
    ${dailyWorkSubtabs(L, "settings", user)}<h2>${escapeHtml(words[0])}</h2><div class="card"><p>${escapeHtml(words[1])}</p>
    <p><a href="/daily-fields/export?template=1">${escapeHtml(words[2])}</a> · <a href="/daily-fields/export">${escapeHtml(L.uiCsvExport)}</a> · <a href="/daily-fields">${escapeHtml(words[10])}</a></p>
    <p>${escapeHtml(L.uiCsvHelp)}</p>
    <form method="post" enctype="multipart/form-data"><label>CSV UTF-8<input type="file" name="file" accept=".csv" required></label><button>${escapeHtml(words[3])}</button></form></div>
    ${notice ? `<p role="status">${escapeHtml(notice)}</p>` : ""}
    ${preview.length ? `<div class="card" style="overflow-x:auto;"><table><thead><tr>${L.uiCsvHeaders.slice(0, preview[0].r.length).map(h => `<th>${escapeHtml(h)}</th>`).join("")}<th></th></tr></thead><tbody>${preview.map(p => `<tr>${p.r.map(v => `<td>${escapeHtml(v)}</td>`).join("")}<td>${escapeHtml(p.status)}</td></tr>`).join("")}</tbody></table>
    ${valid ? `<form method="post" enctype="multipart/form-data"><input type="hidden" name="confirm" value="1"><textarea name="csv" hidden>${escapeHtml(source)}</textarea><button>${escapeHtml(words[4])}</button></form>` : ""}</div>` : ""}` }));
}

export async function pageDailyFields(request, env, user) {
  const lang = getLang(request, user);
  const L = t(lang);
  if (user.role !== "admin") return forbiddenResponse(user, lang, L);

  const { fields } = await loadDailyFields(env);
  const url = new URL(request.url);
  const standardApplied = url.searchParams.has("standardApplied");
  const cardSaved = url.searchParams.has("cardSaved");
  const fieldById = Object.fromEntries(fields.map((f) => [f.id, f]));
  const fieldTranslations = await buildDisplayTranslationMap(
    env,
    fields.filter((field) => !((lang === "en" && field.label_en) || (lang === "vi" && field.label_vi))).map((field) => field.label),
    lang
  );

  const itemFields = fields.filter((f) => f.field_scope === "item");
  const updateFields = fields.filter((f) => f.field_scope !== "item");

  const renderFieldRow = (f, i, list, scopeName) => `
    <tr>
      <td>
        <form method="post" action="/daily-fields/${f.id}/move" class="inline">
          <input type="hidden" name="direction" value="up">
          <input type="hidden" name="scope" value="${scopeName}">
          <button type="submit" class="secondary" title="${escapeHtml(L.moveUpTitle)}" ${i === 0 ? "disabled" : ""}>▲</button>
        </form>
        <form method="post" action="/daily-fields/${f.id}/move" class="inline">
          <input type="hidden" name="direction" value="down">
          <input type="hidden" name="scope" value="${scopeName}">
          <button type="submit" class="secondary" title="${escapeHtml(L.moveDownTitle)}" ${i === list.length - 1 ? "disabled" : ""}>▼</button>
        </form>
      </td>
      <td><strong>${f.field_code === "lot_id" ? "LOTID" : `<a href="/daily-fields/${f.id}">${escapeHtml(resolveFieldLabel(f, lang, fieldTranslations))}</a>`}</strong></td>
      <td>${escapeHtml(f.label_en || "-")}</td>
      <td>${escapeHtml(f.label_vi || "-")}</td>
      <td>${escapeHtml(L["inputType" + f.input_type[0].toUpperCase() + f.input_type.slice(1)])}</td>
      <td>${f.input_type === "select" ? `<a href="/daily-fields/${f.id}" style="font-weight:600;">${f.options.length} ${escapeHtml(L.colOptions)} ⚙️</a>` : "-"}</td>
      <td>${f.depends_on_field_id && fieldById[f.depends_on_field_id] ? escapeHtml(resolveFieldLabel(fieldById[f.depends_on_field_id], lang, fieldTranslations)) : "-"}</td>
      <td><span class="status-pill" style="font-size:11px;">${escapeHtml(f.card_position === "badge" ? L.uiShortBadge : f.card_position === "highlight" ? L.uiShortHighlight : f.card_position === "hidden" ? L.uiShortHidden : L.uiShortBody)}</span></td>
      <td style="text-align:center;">${f.is_required ? `<span style="color:var(--danger);font-weight:bold;">✓</span>` : "-"}</td>
      <td><a href="/daily-fields/${f.id}" class="secondary small">✏️ ${escapeHtml(L.uiSettings)}</a></td>
    </tr>`;

  const itemRows = itemFields.map((f, i) => renderFieldRow(f, i, itemFields, "item")).join("");
  const updateRows = updateFields.map((f, i) => renderFieldRow(f, i, updateFields, "update")).join("");

  const selectFields = fields.filter((f) => f.input_type === "select");
  const dependsOnOptions = selectFields.map((f) =>
    `<option value="${f.id}">${escapeHtml(resolveFieldLabel(f, lang, fieldTranslations))}</option>`
  ).join("");

  // Designer Field Items
  const designerFieldItems = fields.map((f) => {
    const label = resolveFieldLabel(f, lang, fieldTranslations);
    const pos = f.card_position || "body";
    const scopeLabel = f.field_scope === "item" ? (L.uiItem) : (L.uiProgress);
    return `
    <div class="designer-card-field" id="field-card-${f.id}" draggable="true" data-field-id="${f.id}" data-label="${escapeHtml(label)}" style="padding:10px 12px; background:var(--card-bg, #1e293b); border:1px solid var(--border); border-radius:8px; cursor:grab;">
      <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:6px;">
        <span style="font-weight:600; font-size:13px;">${escapeHtml(label)}</span>
        <span class="status-pill" style="font-size:10px; padding:1px 6px; background:${f.field_scope === "item" ? "rgba(59,130,246,0.15)" : "rgba(16,185,129,0.15)"}; color:${f.field_scope === "item" ? "#60a5fa" : "#34d399"};">${escapeHtml(scopeLabel)}</span>
      </div>
      <input type="hidden" name="pos_${f.id}" id="input_pos_${f.id}" value="${pos}">
      <div style="display:grid; grid-template-columns: repeat(4, 1fr); gap:4px;">
        <button type="button" class="designer-pos-btn pos-badge ${pos === "badge" ? "active" : ""}" data-id="${f.id}" data-pos="badge" style="font-size:10px; padding:4px 2px; border-radius:4px; border:1px solid var(--border); background:${pos === "badge" ? "var(--accent)" : "transparent"}; color:${pos === "badge" ? "#fff" : "inherit"}; cursor:pointer;">${escapeHtml(L.uiShortBadge)}</button>
        <button type="button" class="designer-pos-btn pos-highlight ${pos === "highlight" ? "active" : ""}" data-id="${f.id}" data-pos="highlight" style="font-size:10px; padding:4px 2px; border-radius:4px; border:1px solid var(--border); background:${pos === "highlight" ? "var(--accent)" : "transparent"}; color:${pos === "highlight" ? "#fff" : "inherit"}; cursor:pointer;">${escapeHtml(L.uiShortHighlight)}</button>
        <button type="button" class="designer-pos-btn pos-body ${pos === "body" ? "active" : ""}" data-id="${f.id}" data-pos="body" style="font-size:10px; padding:4px 2px; border-radius:4px; border:1px solid var(--border); background:${pos === "body" ? "var(--accent)" : "transparent"}; color:${pos === "body" ? "#fff" : "inherit"}; cursor:pointer;">${escapeHtml(L.uiShortBody)}</button>
        <button type="button" class="designer-pos-btn pos-hidden ${pos === "hidden" ? "active" : ""}" data-id="${f.id}" data-pos="hidden" style="font-size:10px; padding:4px 2px; border-radius:4px; border:1px solid var(--border); background:${pos === "hidden" ? "var(--accent)" : "transparent"}; color:${pos === "hidden" ? "#fff" : "inherit"}; cursor:pointer;">${escapeHtml(L.uiShortHidden)}</button>
      </div>
    </div>`;
  }).join("");

  return html(layout({
    title: L.dailyFieldsHeading, user, lang, activeNav: "daily", mainClass: "daily-work-page", body: `
    ${dailyWorkSubtabs(L, "settings", user)}

    <nav id="field-tabs" aria-label="${escapeHtml(L.dailyFieldsHeading)}">
      ${[["section-item",L.uiItem],["section-update",L.uiProgress],["card-designer",L.cardTab],["section-new",L.newTab],["section-standard",L.standardTab]].map(([id,label]) => `<a href="#${id}">${escapeHtml(label)}</a>`).join("")}
    </nav>
    <!-- Thông báo kết quả -->
    ${cardSaved ? `<div class="card" style="background:var(--accent-soft);color:var(--accent-soft-text);padding:12px 18px;border-radius:8px;font-weight:600;margin-bottom:16px;">✅ ${escapeHtml(L.uiDesignSaved)}</div>` : ""}
    ${standardApplied ? `<div class="card" style="background:var(--accent-soft);color:var(--accent-soft-text);padding:12px 18px;border-radius:8px;font-weight:600;margin-bottom:16px;">${escapeHtml(L.standardAppliedNotice)}</div>` : ""}

    <!-- VÙNG 1: Cài đặt thông tin khi tạo mục mới -->
    <div class="card" id="section-item" style="border-top: 4px solid var(--accent, #3b82f6);">
      <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px; margin-bottom:10px;">
        <div>
          <h2 style="margin:0; font-size:18px;">📋 ${escapeHtml(L.uiItemSetup)}</h2>
          <p class="muted" style="margin:4px 0 0; font-size:13px;">${escapeHtml(L.uiItemHelp)}</p>
        </div>
        <span class="status-pill" style="font-weight:600;">${itemFields.length} ${escapeHtml(L.uiItemCount)}</span>
      </div>
      <table>
        <thead><tr><th>${escapeHtml(L.colSortOrder)}</th><th>${escapeHtml(L.fieldLabel)}</th><th>${escapeHtml(L.colLabelEn)}</th><th>${escapeHtml(L.colLabelVi)}</th><th>${escapeHtml(L.fieldInputType)}</th><th>${escapeHtml(L.colOptions)}</th><th>${escapeHtml(L.dependsOnLabel)}</th><th>${escapeHtml(L.uiPosition)}</th><th>${escapeHtml(L.uiRequired)}</th><th></th></tr></thead>
        <tbody>${itemRows || `<tr><td colspan="10" class="muted">${escapeHtml(L.noItems)}</td></tr>`}</tbody>
      </table>
    </div>

    <!-- VÙNG 2: Cài đặt nội dung báo cáo tiến độ hàng ngày -->
    <div class="card" id="section-update" style="border-top: 4px solid #10b981; margin-top:24px;">
      <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px; margin-bottom:10px;">
        <div>
          <h2 style="margin:0; font-size:18px;">📝 ${escapeHtml(L.uiProgressSetup)}</h2>
          <p class="muted" style="margin:4px 0 0; font-size:13px;">${escapeHtml(L.uiProgressHelp)}</p>
        </div>
        <span class="status-pill" style="font-weight:600;">${updateFields.length} ${escapeHtml(L.uiProgressCount)}</span>
      </div>
      <table>
        <thead><tr><th>${escapeHtml(L.colSortOrder)}</th><th>${escapeHtml(L.fieldLabel)}</th><th>${escapeHtml(L.colLabelEn)}</th><th>${escapeHtml(L.colLabelVi)}</th><th>${escapeHtml(L.fieldInputType)}</th><th>${escapeHtml(L.colOptions)}</th><th>${escapeHtml(L.dependsOnLabel)}</th><th>${escapeHtml(L.uiPosition)}</th><th>${escapeHtml(L.uiRequired)}</th><th></th></tr></thead>
        <tbody>${updateRows || `<tr><td colspan="10" class="muted">${escapeHtml(L.noItems)}</td></tr>`}</tbody>
      </table>
    </div>

    <!-- VÙNG 3: Card Designer Trực Quan -->
    <div class="card" id="card-designer" style="margin-top:24px; border: 2px solid var(--accent, #3b82f6); border-radius: 12px; padding: 20px;">
      <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:12px; margin-bottom:16px;">
        <div>
          <h2 style="margin:0; font-size:18px; display:flex; align-items:center; gap:8px;">🎨 ${escapeHtml(L.uiDesigner)}</h2>
          <p class="muted" style="margin:4px 0 0; font-size:13px;">${escapeHtml(L.uiDesignHelp)}</p>
        </div>
        <button type="submit" form="card-designer-form" class="daily-primary" style="padding:10px 22px; font-weight:bold; font-size:14px; cursor:pointer;">💾 ${escapeHtml(L.uiSaveDesign)}</button>
      </div>

      <form id="card-designer-form" method="post" action="/daily-fields/card-designer">
        <div style="display:grid; grid-template-columns: minmax(280px, 340px) 1fr; gap:20px; align-items:start;">
          
          <!-- Cột 1: Danh sách trường (Palette) -->
          <div style="background:var(--bg, #0f172a); border:1px solid var(--border); border-radius:10px; padding:16px;">
            <h3 style="margin:0 0 10px; font-size:13px; text-transform:uppercase; letter-spacing:0.5px; color:var(--muted);">${escapeHtml(L.uiFields)} (${fields.length})</h3>
            <p class="muted" style="font-size:11px; margin-bottom:12px;">${escapeHtml(L.uiDragHelp)}</p>
            <div style="display:flex; flex-direction:column; gap:8px; max-height:540px; overflow-y:auto; padding-right:4px;">
              ${designerFieldItems}
            </div>
          </div>

          <!-- Cột 2: Khung xem trước Card trực quan (Interactive Live Card Preview) -->
          <div style="background:var(--bg, #0f172a); border:1px solid var(--border); border-radius:10px; padding:16px;">
            <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:12px;">
              <h3 style="margin:0; font-size:14px; text-transform:uppercase; letter-spacing:0.5px; color:var(--accent); font-weight:bold;">📱 ${escapeHtml(L.uiPreview)}</h3>
              <span class="muted" style="font-size:11px;">${escapeHtml(L.uiLive)}</span>
            </div>

            <!-- Khung Card mẫu -->
            <article class="daily-overview" style="margin:0; border:1px solid var(--border); border-radius:10px; padding:16px; background:var(--card-bg, #1e293b); box-shadow:0 4px 14px rgba(0,0,0,0.25);">
              
              <!-- Header Card -->
              <div class="daily-overview-head" style="display:flex; justify-content:space-between; border-bottom:1px solid var(--border); padding-bottom:10px; margin-bottom:12px;">
                <div>
                  <div class="muted" style="font-size:12px;">${escapeHtml(L.uiPreviewCategory)}</div>
                  <h4 style="margin:4px 0 0; font-size:16px; color:var(--text, #fff);"><a href="#preview" onclick="event.preventDefault();" style="text-decoration:none; color:inherit; font-weight:bold;">${escapeHtml(L.uiPreviewTitle)}</a></h4>
                </div>
                <div style="text-align:right;">
                  <span class="status-pill done" style="font-size:12px;">${escapeHtml(L.uiPreviewStatus)}</span>
                  <div class="muted" style="font-size:11px; margin-top:4px;">${escapeHtml(L.uiPreviewOwner)}</div>
                  <div class="muted" style="font-size:11px;">🕒 2026-11-02 (09:30)</div>
                </div>
              </div>

              <!-- Zone 1: Badges -->
              <div style="margin-bottom:12px;">
                <div style="font-size:11px; font-weight:700; color:var(--accent); text-transform:uppercase; margin-bottom:6px;">
                  🏷️ ${escapeHtml(L.uiBadgeZone)}
                </div>
                <div id="dropzone-badge" class="designer-dropzone" data-pos="badge" style="min-height:38px; border:2px dashed var(--accent-soft, #3b82f6); border-radius:8px; padding:6px; display:flex; flex-wrap:wrap; gap:6px; background:rgba(59,130,246,0.06); align-items:center;"></div>
              </div>

              <!-- Zone 2: Highlight -->
              <div style="margin-bottom:12px;">
                <div style="font-size:11px; font-weight:700; color:var(--warning, #eab308); text-transform:uppercase; margin-bottom:6px;">
                  ⭐ ${escapeHtml(L.uiHighlightZone)}
                </div>
                <div id="dropzone-highlight" class="designer-dropzone" data-pos="highlight" style="min-height:42px; border:2px dashed var(--warning, #eab308); border-radius:8px; padding:8px; display:flex; flex-direction:column; gap:6px; background:rgba(234,179,8,0.06);"></div>
              </div>

              <!-- Zone 3: Body Content -->
              <div style="margin-bottom:12px;">
                <div style="font-size:11px; font-weight:700; color:var(--text, #cbd5e1); text-transform:uppercase; margin-bottom:6px;">
                  📄 ${escapeHtml(L.uiBodyZone)}
                </div>
                <div id="dropzone-body" class="designer-dropzone" data-pos="body" style="min-height:60px; border:2px dashed var(--border); border-radius:8px; padding:8px; display:flex; flex-direction:column; gap:6px; background:rgba(255,255,255,0.02);"></div>
              </div>

              <!-- Zone 4: Hidden -->
              <div>
                <details style="border:1px solid var(--border); border-radius:8px; padding:8px 12px; background:rgba(0,0,0,0.2);">
                  <summary style="cursor:pointer; font-size:12px; font-weight:600; color:var(--muted);">${escapeHtml(L.uiHiddenZone)}</summary>
                  <div id="dropzone-hidden" class="designer-dropzone" data-pos="hidden" style="min-height:36px; border:2px dashed var(--muted); border-radius:6px; padding:6px; display:flex; flex-wrap:wrap; gap:6px; margin-top:8px; background:rgba(0,0,0,0.1); align-items:center;"></div>
                </details>
              </div>

            </article>

          </div>
        </div>
      </form>
    </div>

    <!-- VÙNG 4: Thêm trường mới -->
    <div class="card" id="section-new" style="margin-top:24px;">
      <h2 style="margin-top:0;">➕ ${escapeHtml(L.newFieldHeading)}</h2>
      <form method="post" action="/daily-fields/new">
        <label>${escapeHtml(L.fieldNameLabel)}</label>
        <input name="name" required placeholder="${escapeHtml(L.uiFieldName)}">
        <p class="muted">${escapeHtml(L.fieldNameHint)}</p>
        <details style="margin: 10px 0; padding: 10px 14px; background: var(--bg-card); border: 1px solid var(--border); border-radius: 8px;">
          <summary style="cursor: pointer; font-weight: 600; color: var(--accent);">🌐 ${escapeHtml(L.uiLabelSettings)}</summary>
          <div style="margin-top: 10px; display: grid; grid-template-columns: repeat(auto-fit, minmax(200px, 1fr)); gap: 10px;">
            <div><label style="font-size: 13px; color: var(--muted);">${escapeHtml(L.uiKorean)}</label><input name="name_ko" placeholder="예: 소속부서"></div>
            <div><label style="font-size: 13px; color: var(--muted);">${escapeHtml(L.uiEnglish)}</label><input name="name_en" placeholder="e.g. Department"></div>
            <div><label style="font-size: 13px; color: var(--muted);">${escapeHtml(L.uiVietnamese)}</label><input name="name_vi" placeholder="Ví dụ: Bộ phận"></div>
          </div>
          <p class="muted" style="margin: 8px 0 0; font-size: 12px;">${escapeHtml(L.uiLabelHelp)}</p>
        </details>
        <div class="row">
          <div><label>${escapeHtml(L.fieldInputType)}</label>
            <select name="input_type" id="new-field-input-type">
              <option value="text">${escapeHtml(L.inputTypeText)}</option>
              <option value="textarea">${escapeHtml(L.inputTypeTextarea)}</option>
              <option value="select">${escapeHtml(L.inputTypeSelect)}</option>
            </select>
          </div>
          <div id="new-field-depends-box" style="display:none;"><label>${escapeHtml(L.dependsOnLabel)}</label>
            <select name="depends_on_field_id">
              <option value="">${escapeHtml(L.dependsOnNone)}</option>
              ${dependsOnOptions}
            </select>
            <p class="muted" style="margin-top:4px;">${escapeHtml(L.dependsOnHint)}</p>
          </div>
        </div>
        <script>
        (function(){
          var sel = document.getElementById('new-field-input-type');
          var dep = document.getElementById('new-field-depends-box');
          if (!sel || !dep) return;
          function sync(){ dep.style.display = (sel.value === 'select') ? '' : 'none'; }
          sel.addEventListener('change', sync);
          sync();
        })();
        </script>
        <div class="row" style="margin:12px 0;">
          <div>
            <label style="font-weight:600;">${escapeHtml(L.uiScope)}</label>
            <select name="field_scope">
              <option value="item">${escapeHtml(L.uiFixed)}</option>
              <option value="update" selected>${escapeHtml(L.uiUpdates)}</option>
            </select>
          </div>
          <div>
            <label style="font-weight:600;">${escapeHtml(L.uiCardStyle)}</label>
            <select name="card_position">
              <option value="body">${escapeHtml(L.uiBody)}</option>
              <option value="badge">${escapeHtml(L.uiBadge)}</option>
              <option value="highlight">${escapeHtml(L.uiHighlight)}</option>
              <option value="hidden">${escapeHtml(L.uiHidden)}</option>
            </select>
          </div>
        </div>
        <div style="display:flex;gap:20px;align-items:center;margin:12px 0;">
          <label style="display:flex;align-items:center;gap:6px;cursor:pointer;font-weight:600;">
            <input type="checkbox" name="is_required" style="width:auto;margin:0;">
            <span>${escapeHtml(L.uiRequiredInput)}</span>
          </label>
        </div>
        <div style="margin-top:16px;"><button type="submit">${escapeHtml(L.submit)}</button></div>
      </form>
    </div>

    <!-- Tiêu chuẩn phân loại chuẩn -->
    <div class="card" id="section-standard" style="margin-top:24px;">
      <h2 style="margin-top:0;">${escapeHtml(L.classificationStandardHeading)}</h2>
      <p class="muted">${escapeHtml(L.standardDesc)}</p>
      <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin:12px 0;">
        ${[...DAILY_REPORT_FIELD_TEMPLATE.slice(0, 5).map(([label, label_en, label_vi]) => resolveFieldLabel({label, label_en, label_vi}, lang)), L.uiProduct, "LOTID", L.uiLotResult].map((label, index, all) => `<span style="display:flex;gap:8px;align-items:center;"><strong style="padding:8px 12px;background:var(--accent-soft);color:var(--accent-soft-text);border-radius:6px;">${escapeHtml(label)}</strong>${index < all.length - 1 ? "→" : ""}</span>`).join("")}
      </div>
      <form method="post" action="/daily-fields/apply-standard" onsubmit="return confirm('${escapeHtml(L.applyStandardConfirm)}');">
        <button type="submit" class="secondary">${escapeHtml(L.applyStandardBtn)}</button>
      </form>
      <p style="margin-top:16px;"><a href="/daily-fields/import">${escapeHtml(L.uiCsvImport)}</a> · <a href="/daily-fields/export">${escapeHtml(L.uiCsvExport)}</a></p>
    </div>

    <!-- Client-side script cho Card Designer -->
    <script>
    (function() {
      const tabs = Array.from(document.querySelectorAll("#field-tabs a"));
      function showPanel() {
        const active = tabs.find(link => link.hash === location.hash) || tabs[${standardApplied ? 4 : 0}];
        for (const link of tabs) {
          document.getElementById(link.hash.slice(1)).hidden = link !== active;
          link.setAttribute("aria-current", link === active ? "page" : "false");
        }
      }
      window.addEventListener("hashchange", showPanel);
      showPanel();
      var fieldsData = ${JSON.stringify(fields.map(f => ({
        id: f.id,
        label: resolveFieldLabel(f, lang, fieldTranslations),
        pos: f.card_position || "body"
      })))};

      function escapeText(s) {
        var el = document.createElement('div');
        el.textContent = s;
        return el.innerHTML;
      }

      function renderDesignerZones() {
        var badgeZone = document.getElementById("dropzone-badge");
        var highlightZone = document.getElementById("dropzone-highlight");
        var bodyZone = document.getElementById("dropzone-body");
        var hiddenZone = document.getElementById("dropzone-hidden");
        if (!badgeZone || !highlightZone || !bodyZone || !hiddenZone) return;

        badgeZone.innerHTML = "";
        highlightZone.innerHTML = "";
        bodyZone.innerHTML = "";
        hiddenZone.innerHTML = "";

        fieldsData.forEach(function(f) {
          var input = document.getElementById("input_pos_" + f.id);
          var pos = input ? input.value : f.pos;

          var cardEl = document.getElementById("field-card-" + f.id);
          if (cardEl) {
            cardEl.querySelectorAll(".designer-pos-btn").forEach(function(btn) {
              if (btn.dataset.pos === pos) {
                btn.style.background = "var(--accent)";
                btn.style.color = "#fff";
                btn.classList.add("active");
              } else {
                btn.style.background = "transparent";
                btn.style.color = "inherit";
                btn.classList.remove("active");
              }
            });
          }

          if (pos === "badge") {
            var item = document.createElement("span");
            item.className = "status-pill";
            item.style.cssText = "background:var(--accent-soft);color:var(--accent-soft-text);border:1px solid var(--border);padding:3px 8px;font-size:12px;display:inline-flex;align-items:center;gap:4px;cursor:pointer;";
            item.innerHTML = "<strong>" + escapeText(f.label) + ":</strong> <span>${escapeHtml(L.uiSample)}</span> <span style='font-size:11px;opacity:0.7;' title='${escapeHtml(L.uiHideAction)}'>✕</span>";
            item.onclick = function() { setFieldPos(f.id, "hidden"); };
            badgeZone.appendChild(item);
          } else if (pos === "highlight") {
            var item = document.createElement("div");
            item.style.cssText = "font-size:14px;font-weight:600;color:var(--accent);display:flex;justify-content:space-between;align-items:center;background:rgba(234,179,8,0.08);padding:4px 8px;border-radius:4px;border:1px solid rgba(234,179,8,0.2);";
            item.innerHTML = "<span>⚡ " + escapeText(f.label) + ": <strong>${escapeHtml(L.uiSampleHighlight)}</strong></span> <button type='button' style='background:none;border:none;cursor:pointer;color:inherit;font-size:12px;' title='${escapeHtml(L.uiHideAction)}'>✕</button>";
            item.querySelector("button").onclick = function() { setFieldPos(f.id, "hidden"); };
            highlightZone.appendChild(item);
          } else if (pos === "body") {
            var item = document.createElement("div");
            item.style.cssText = "font-size:13px;display:flex;justify-content:space-between;align-items:center;padding:3px 6px;border-bottom:1px solid var(--border);";
            item.innerHTML = "<span>• <strong>" + escapeText(f.label) + "</strong>: ${escapeHtml(L.uiSampleDetail)}</span> <button type='button' style='background:none;border:none;cursor:pointer;color:var(--muted);font-size:12px;' title='${escapeHtml(L.uiHideAction)}'>✕</button>";
            item.querySelector("button").onclick = function() { setFieldPos(f.id, "hidden"); };
            bodyZone.appendChild(item);
          } else if (pos === "hidden") {
            var item = document.createElement("span");
            item.className = "status-pill";
            item.style.cssText = "font-size:11px;padding:2px 6px;background:rgba(255,255,255,0.05);color:var(--muted);border:1px solid var(--border);display:inline-flex;align-items:center;gap:4px;cursor:pointer;";
            item.innerHTML = escapeText(f.label) + " <span title='${escapeHtml(L.uiRestoreBody)}'>+</span>";
            item.onclick = function() { setFieldPos(f.id, "body"); };
            hiddenZone.appendChild(item);
          }
        });

        if (!badgeZone.children.length) badgeZone.innerHTML = "<span class='muted' style='font-size:12px;padding:4px;'>${escapeHtml(L.uiEmptyBadge)}</span>";
        if (!highlightZone.children.length) highlightZone.innerHTML = "<span class='muted' style='font-size:12px;padding:4px;'>${escapeHtml(L.uiEmptyHighlight)}</span>";
        if (!bodyZone.children.length) bodyZone.innerHTML = "<span class='muted' style='font-size:12px;padding:4px;'>${escapeHtml(L.uiEmptyBody)}</span>";
        if (!hiddenZone.children.length) hiddenZone.innerHTML = "<span class='muted' style='font-size:12px;padding:4px;'>${escapeHtml(L.uiEmptyHidden)}</span>";
      }

      function setFieldPos(fieldId, newPos) {
        var input = document.getElementById("input_pos_" + fieldId);
        if (input) input.value = newPos;
        var f = fieldsData.find(function(x) { return x.id === fieldId; });
        if (f) f.pos = newPos;
        renderDesignerZones();
      }

      document.querySelectorAll(".designer-pos-btn").forEach(function(btn) {
        btn.addEventListener("click", function(e) {
          e.preventDefault();
          setFieldPos(Number(this.dataset.id), this.dataset.pos);
        });
      });

      var draggedFieldId = null;
      document.querySelectorAll(".designer-card-field").forEach(function(el) {
        el.addEventListener("dragstart", function(e) {
          draggedFieldId = Number(this.dataset.fieldId);
          e.dataTransfer.setData("text/plain", draggedFieldId);
        });
      });

      document.querySelectorAll(".designer-dropzone").forEach(function(zone) {
        zone.addEventListener("dragover", function(e) {
          e.preventDefault();
          this.style.borderColor = "var(--accent)";
        });
        zone.addEventListener("dragleave", function(e) {
          this.style.borderColor = "";
        });
        zone.addEventListener("drop", function(e) {
          e.preventDefault();
          this.style.borderColor = "";
          var fieldId = draggedFieldId || Number(e.dataTransfer.getData("text/plain"));
          var targetPos = this.dataset.pos;
          if (fieldId && targetPos) {
            setFieldPos(fieldId, targetPos);
          }
        });
      });

      renderDesignerZones();
    })();
    </script>
` }));
}


export async function handleDailyFieldCreate(request, env, user) {
  if (user.role !== "admin") return redirect("/daily-fields");
  const form = await request.formData();
  const name = String(form.get("name") || "").trim();
  const inputType = ["text", "textarea", "select"].includes(String(form.get("input_type"))) ? String(form.get("input_type")) : "text";
  if (!name) return redirect("/daily-fields");

  // depends_on 은 select 타입 필드에만 의미가 있고, 대상도 반드시 실제 존재하는 select 필드여야 한다.
  let dependsOnFieldId = null;
  const rawDependsOn = String(form.get("depends_on_field_id") || "").trim();
  if (inputType === "select" && rawDependsOn) {
    const target = await env.DB.prepare(`SELECT id FROM tech_daily_field WHERE id = ? AND input_type = 'select'`).bind(rawDependsOn).first();
    if (target) dependsOnFieldId = target.id;
  }

  const nameKo = String(form.get("name_ko") || "").trim();
  const nameEn = String(form.get("name_en") || "").trim();
  const nameVi = String(form.get("name_vi") || "").trim();

  let label, labelEn, labelVi;
  if (nameKo || nameEn || nameVi) {
    label = nameKo || name;
    labelEn = nameEn || null;
    labelVi = nameVi || null;
  } else {
    const tri = await resolveTrilingualText(env, name);
    label = tri.ko || name;
    labelEn = tri.en;
    labelVi = tri.vi;
  }
  if (hasDailyClassification((await loadDailyFields(env)).fields) && await reservedFieldName(env, label, name)) return plainText(lotWords[getLang(request, user)].retired, 400);

  const isRequired = form.get("is_required") === "on" || form.get("is_required") === "1" ? 1 : 0;
  const fieldScope = form.get("field_scope") === "item" ? "item" : "update";
  const cardPosition = ["badge", "highlight", "body", "hidden"].includes(String(form.get("card_position"))) ? String(form.get("card_position")) : "body";
  const showInCard = cardPosition === "hidden" ? 0 : 1;
  const max = await env.DB.prepare(`SELECT COALESCE(MAX(sort_order), 0) AS m FROM tech_daily_field`).first();
  await env.DB.prepare(
    `INSERT INTO tech_daily_field (label, label_en, label_vi, input_type, sort_order, depends_on_field_id, is_required, show_in_card, field_scope, card_position) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).bind(label, labelEn, labelVi, inputType, (max.m || 0) + 10, dependsOnFieldId, isRequired, showInCard, fieldScope, cardPosition).run();

  return redirect("/daily-fields");
}

export async function pageDailyFieldDetail(request, env, user, id) {
  const lang = getLang(request, user);
  const L = t(lang);
  if (user.role !== "admin") return forbiddenResponse(user, lang, L);

  const field = await env.DB.prepare(`SELECT * FROM tech_daily_field WHERE id = ?`).bind(id).first();
  if (!field) return html(layout({ title: L.notFoundTitle, user, lang, body: `<div class="card">${escapeHtml(L.fieldNotFound)}</div>` }), 404);

  const url = new URL(request.url);
  const importNotice = url.searchParams.has("imported")
    ? L.importResultTemplate
        .replace("{added}", url.searchParams.get("imported"))
        .replace("{skipped}", url.searchParams.get("skipped") || "0")
    : null;
  const deleteBlockedNotice = url.searchParams.has("deleteBlocked")
    ? L.deleteFieldInUse.replace("{count}", url.searchParams.get("deleteBlocked") || "0")
    : null;

  // depends_on 후보: 자기 자신을 제외한 select 필드 중, 자기보다 먼저 만들어진(=sort_order가
  // 더 작은) 필드만 — 이래야 상위 필드가 반드시 먼저 존재해서 순환 참조가 생기지 않는다.
  const { fields: allFields } = await loadDailyFields(env);
  const parentCandidates = allFields.filter((f) => f.input_type === "select" && f.id !== field.id && f.sort_order < field.sort_order);
  const dependsOnField = field.depends_on_field_id ? allFields.find((f) => f.id === field.depends_on_field_id) : null;
  const parentOptions = dependsOnField ? dependsOnField.options : [];
  const settingsTranslations = await buildDisplayTranslationMap(env, [
    ...allFields.filter((candidate) => !((lang === "en" && candidate.label_en) || (lang === "vi" && candidate.label_vi))).map((candidate) => candidate.label),
    ...allFields.flatMap((candidate) => candidate.options.map((option) => option.value)),
  ], lang);
  const parentRequiredNotice = (url.searchParams.has("needsParent") && dependsOnField)
    ? L.parentOptionRequiredNotice.replace("{label}", resolveFieldLabel(dependsOnField, lang, settingsTranslations))
    : null;

  const options = await env.DB.prepare(`SELECT * FROM tech_daily_field_option WHERE field_id = ? ORDER BY sort_order, id`).bind(id).all();
  const isManagedStatusField = field.field_code === "status";
  const parentValueById = Object.fromEntries(parentOptions.map((o) => [o.id, displayOption(o, lang, settingsTranslations, dependsOnField?.field_code === "status")]));
  const optionRows = options.results.map((o, i) => `
    <tr>
      <td>
        <form method="post" action="/daily-fields/${field.id}/options/${o.id}/move" class="inline">
          <input type="hidden" name="direction" value="up">
          <button type="submit" class="secondary" title="${escapeHtml(L.moveUpTitle)}" ${i === 0 ? "disabled" : ""}>▲</button>
        </form>
        <form method="post" action="/daily-fields/${field.id}/options/${o.id}/move" class="inline">
          <input type="hidden" name="direction" value="down">
          <button type="submit" class="secondary" title="${escapeHtml(L.moveDownTitle)}" ${i === options.results.length - 1 ? "disabled" : ""}>▼</button>
        </form>
      </td>
      ${dependsOnField ? `<td>${escapeHtml(o.parent_option_id ? (parentValueById[o.parent_option_id] || "-") : "-")}</td>` : ""}
      <td><strong>${escapeHtml(o.value)}</strong></td>
      <td>${escapeHtml(o.value_en || "-")}</td>
      <td>${escapeHtml(o.value_vi || "-")}</td>
      <td>${isManagedStatusField ? "" : `<form method="post" action="/daily-fields/${field.id}/options/${o.id}/delete" onsubmit="return confirm('${escapeHtml(L.deleteOptionConfirm)}');">
        <button type="submit" class="danger small">${escapeHtml(L.deleteBtn)}</button>
      </form>`}</td>
    </tr>`).join("");

  const dependsOnOptionsHtml = parentCandidates.map((f) =>
    `<option value="${f.id}" ${field.depends_on_field_id === f.id ? "selected" : ""}>${escapeHtml(resolveFieldLabel(f, lang, settingsTranslations))}</option>`
  ).join("");

  const parentOptionSelect = dependsOnField ? `<select name="parent_option_id" required>
      <option value="">-</option>
      ${parentOptions.map((o) => `<option value="${o.id}">${escapeHtml(displayOption(o, lang, settingsTranslations, dependsOnField?.field_code === "status"))}</option>`).join("")}
    </select>` : "";

  const canAddOptions = !isManagedStatusField && (!dependsOnField || parentOptions.length > 0);
  const addOptionForm = isManagedStatusField
    ? `<p class="muted">${escapeHtml(L.statusOptionsManagedNotice)}</p>`
    : !canAddOptions
    ? `<p class="muted">${escapeHtml(L.noParentOptionsNotice.replace("{label}", resolveFieldLabel(dependsOnField, lang, settingsTranslations)))}</p>`
    : `<form method="post" action="/daily-fields/${field.id}/options/new" style="margin-bottom:16px;">
        <div class="row">
          ${dependsOnField ? `<div><label>${escapeHtml(L.parentOptionLabel)}</label>${parentOptionSelect}</div>` : ""}
          <div style="flex:1;"><label>${escapeHtml(L.addOptionPlaceholder)} (${escapeHtml(L.uiOriginal)})</label><input name="value" placeholder="${escapeHtml(L.addOptionPlaceholder)}" required></div>
          <div style="flex:0;align-self:end;"><button type="submit">${escapeHtml(L.submit)}</button></div>
        </div>
        <details style="margin-top:8px;padding:8px 12px;background:var(--bg-card);border:1px solid var(--border);border-radius:6px;">
          <summary style="cursor:pointer;font-weight:600;color:var(--accent);font-size:13px;">🌐 ${escapeHtml(L.uiOptionSettings)}</summary>
          <div style="margin-top:8px;display:grid;grid-template-columns:1fr 1fr;gap:10px;">
            <div><label style="font-size:12px;color:var(--muted);">${escapeHtml(L.colLabelEn)}</label><input name="value_en" placeholder="e.g. Assessment"></div>
            <div><label style="font-size:12px;color:var(--muted);">${escapeHtml(L.colLabelVi)}</label><input name="value_vi" placeholder="Ví dụ: Đánh giá"></div>
          </div>
          <p class="muted" style="margin:6px 0 0;font-size:12px;">${escapeHtml(L.uiOriginalHelp)}</p>
        </details>
      </form>`;

  const bulkImportForm = !canAddOptions ? "" : `
    <div class="card">
      <h3 style="margin-top:0;">${escapeHtml(L.bulkAddOptionsHeading)}</h3>
      <p class="muted">${escapeHtml(L.bulkAddNotice)}</p>
      <form method="post" action="/daily-fields/${field.id}/options/import" enctype="multipart/form-data">
        ${dependsOnField ? `<label>${escapeHtml(L.parentOptionLabel)}</label>${parentOptionSelect}` : ""}
        <label>${escapeHtml(L.bulkAddFileLabel)}</label>
        <input type="file" name="csv_file" accept=".csv,.txt">
        <label>${escapeHtml(L.bulkAddPasteLabel)}</label>
        <textarea name="csv_text" placeholder="${L.uiCsvExample}"></textarea>
        <label><input type="checkbox" name="skip_header" style="width:auto;"> ${escapeHtml(L.skipHeaderLabel)}</label>
        <div style="margin-top:8px;"><button type="submit">${escapeHtml(L.submit)}</button></div>
      </form>
    </div>`;

  return html(layout({
    title: resolveFieldLabel(field, lang, settingsTranslations), user, lang, activeNav: "daily", mainClass: "daily-work-page", body: `
    <p><a href="/daily-fields">${escapeHtml(L.backToList)}</a></p>
    <div class="card">
      <h2 style="margin-top:0;">${escapeHtml(resolveFieldLabel(field, lang, settingsTranslations))}</h2>
      ${deleteBlockedNotice ? `<p class="err">${escapeHtml(deleteBlockedNotice)}</p>` : ""}
      <form method="post" action="/daily-fields/${field.id}">
        <label>${escapeHtml(L.fieldNameLabel)}</label>
        <input name="name" value="${escapeHtml(resolveFieldLabel(field, lang, settingsTranslations))}" required>
        <p class="muted">${escapeHtml(L.fieldNameHint)}</p>
        <details style="margin: 10px 0; padding: 10px 14px; background: var(--bg-card); border: 1px solid var(--border); border-radius: 8px;">
          <summary style="cursor: pointer; font-weight: 600; color: var(--accent);">🌐 ${escapeHtml(L.uiLabelSettings)}</summary>
          <div style="margin-top: 10px; display: grid; grid-template-columns: repeat(auto-fit, minmax(200px, 1fr)); gap: 10px;">
            <div><label style="font-size: 13px; color: var(--muted);">${escapeHtml(L.uiKorean)}</label><input name="name_ko" value="${escapeHtml(field.label || "")}" placeholder="예: 소속부서"></div>
            <div><label style="font-size: 13px; color: var(--muted);">${escapeHtml(L.uiEnglish)}</label><input name="name_en" value="${escapeHtml(field.label_en || "")}" placeholder="e.g. Department"></div>
            <div><label style="font-size: 13px; color: var(--muted);">${escapeHtml(L.uiVietnamese)}</label><input name="name_vi" value="${escapeHtml(field.label_vi || "")}" placeholder="Ví dụ: Bộ phận"></div>
          </div>
        </details>
        <div class="row">
          <div><label>${escapeHtml(L.fieldInputType)}</label>
            <select name="input_type" id="edit-field-input-type">
              <option value="text" ${field.input_type === "text" ? "selected" : ""}>${escapeHtml(L.inputTypeText)}</option>
              <option value="textarea" ${field.input_type === "textarea" ? "selected" : ""}>${escapeHtml(L.inputTypeTextarea)}</option>
              <option value="select" ${field.input_type === "select" ? "selected" : ""}>${escapeHtml(L.inputTypeSelect)}</option>
            </select>
          </div>
          <div id="edit-field-depends-box" style="${field.input_type === "select" ? "" : "display:none;"}"><label>${escapeHtml(L.dependsOnLabel)}</label>
            <select name="depends_on_field_id">
              <option value="">${escapeHtml(L.dependsOnNone)}</option>
              ${dependsOnOptionsHtml}
            </select>
            <p class="muted" style="margin-top:4px;">${escapeHtml(L.dependsOnHint)}</p>
          </div>
        </div>
        <script>
        (function(){
          var sel = document.getElementById('edit-field-input-type');
          var dep = document.getElementById('edit-field-depends-box');
          if (!sel || !dep) return;
          function sync(){ dep.style.display = (sel.value === 'select') ? '' : 'none'; }
          sel.addEventListener('change', sync);
          sync();
        })();
        </script>
        <div class="row" style="margin:12px 0;">
          <div>
            <label style="font-weight:600;">${escapeHtml(L.uiFormScope)}</label>
            <select name="field_scope">
              <option value="item" ${field.field_scope === "item" ? "selected" : ""}>${escapeHtml(L.uiFixed)}</option>
              <option value="update" ${field.field_scope !== "item" ? "selected" : ""}>${escapeHtml(L.uiUpdates)}</option>
            </select>
          </div>
          <div>
            <label style="font-weight:600;">${escapeHtml(L.uiCardStyle)}</label>
            <select name="card_position">
              <option value="body" ${field.card_position === "body" || !field.card_position ? "selected" : ""}>${escapeHtml(L.uiBody)}</option>
              <option value="badge" ${field.card_position === "badge" ? "selected" : ""}>${escapeHtml(L.uiBadge)}</option>
              <option value="highlight" ${field.card_position === "highlight" ? "selected" : ""}>${escapeHtml(L.uiHighlight)}</option>
              <option value="hidden" ${field.card_position === "hidden" ? "selected" : ""}>${escapeHtml(L.uiHidden)}</option>
            </select>
          </div>
        </div>
        <div style="display:flex;gap:20px;align-items:center;margin:12px 0;">
          <label style="display:flex;align-items:center;gap:6px;cursor:pointer;font-weight:600;">
            <input type="checkbox" name="is_required" ${field.is_required ? "checked" : ""} style="width:auto;margin:0;">
            <span>${escapeHtml(L.uiRequiredInput)}</span>
          </label>
        </div>
        <div style="margin-top:12px;"><button type="submit">${escapeHtml(L.save)}</button></div>
      </form>
      <form method="post" action="/daily-fields/${field.id}/delete" style="margin-top:12px;" onsubmit="return confirm('${escapeHtml(L.deleteFieldConfirm)}');">
        <button type="submit" class="danger">${escapeHtml(L.deleteBtn)}</button>
      </form>
    </div>
    ${field.input_type === "select" ? `
    <div class="card">
      <h3 style="margin-top:0;">${escapeHtml(L.optionsHeading)}</h3>
      ${importNotice ? `<p class="muted">${escapeHtml(importNotice)}</p>` : ""}
      ${parentRequiredNotice ? `<p class="err">${escapeHtml(parentRequiredNotice)}</p>` : ""}
      ${addOptionForm}
      <table>
        <thead>
          <tr>
            <th style="width:70px;">${escapeHtml(L.colSortOrder)}</th>
            ${dependsOnField ? `<th>${escapeHtml(L.colParentOption)}</th>` : ""}
            <th>${escapeHtml(L.uiOriginalKo)}</th>
            <th>${escapeHtml(L.colLabelEn)}</th>
            <th>${escapeHtml(L.colLabelVi)}</th>
            <th style="width:70px;"></th>
          </tr>
        </thead>
        <tbody>${optionRows || `<tr><td colspan="${dependsOnField ? 6 : 5}" class="muted">${escapeHtml(L.noItems)}</td></tr>`}</tbody>
      </table>
    </div>
    ${bulkImportForm}` : `
    <div class="card">
      <p class="muted" style="margin:0;">ℹ️ ${escapeHtml(L.uiSelectHelp)}</p>
    </div>`}` }));
}

export async function handleDailyFieldUpdate(request, env, user, id) {
  if (user.role !== "admin") return redirect("/daily-fields");
  const lang = getLang(request, user);
  const form = await request.formData();
  const name = String(form.get("name") || "").trim();
  const inputType = ["text", "textarea", "select"].includes(String(form.get("input_type"))) ? String(form.get("input_type")) : "text";
  if (!name) return redirect(`/daily-fields/${id}`);

  const field = await env.DB.prepare(`SELECT * FROM tech_daily_field WHERE id = ?`).bind(id).first();
  if (!field) return redirect("/daily-fields");

  let dependsOnFieldId = null;
  const rawDependsOn = String(form.get("depends_on_field_id") || "").trim();
  if (inputType === "select" && rawDependsOn) {
    const target = await env.DB.prepare(
      `SELECT id FROM tech_daily_field WHERE id = ? AND input_type = 'select' AND id != ? AND sort_order < ?`
    ).bind(rawDependsOn, id, field.sort_order).first();
    if (target) dependsOnFieldId = target.id;
  }

  // 관리자가 지금 보고 있던(=현재 화면 언어로 보이던) 이름 그대로 다시 제출했다면 이름은
  // 안 바꾼 것이므로 재번역하지 않는다 — input_type만 바꾸는 흔한 경우에 매번 AI를
  // 호출해서 저장이 느려지는 걸 막기 위함.
  const nameKo = String(form.get("name_ko") || "").trim();
  const nameEn = String(form.get("name_en") || "").trim();
  const nameVi = String(form.get("name_vi") || "").trim();

  let label, labelEn, labelVi;
  if (nameKo || nameEn || nameVi) {
    label = nameKo || name;
    labelEn = nameEn || null;
    labelVi = nameVi || null;
  } else {
    const unchanged = name === resolveFieldLabel(field, lang);
    const tri = unchanged
      ? { ko: field.label, en: field.label_en, vi: field.label_vi }
      : await resolveTrilingualText(env, name);
    label = tri.ko || name;
    labelEn = tri.en;
    labelVi = tri.vi;
  }
  if (hasDailyClassification((await loadDailyFields(env)).fields) && await reservedFieldName(env, label, name)) return plainText(lotWords[lang].retired, 400);

  const isRequired = form.get("is_required") === "on" || form.get("is_required") === "1" ? 1 : 0;
  const fieldScope = form.get("field_scope") === "item" ? "item" : "update";
  const cardPosition = ["badge", "highlight", "body", "hidden"].includes(String(form.get("card_position"))) ? String(form.get("card_position")) : "body";
  const showInCard = cardPosition === "hidden" ? 0 : 1;
  await env.DB.prepare(`UPDATE tech_daily_field SET label = ?, label_en = ?, label_vi = ?, input_type = ?, depends_on_field_id = ?, is_required = ?, show_in_card = ?, field_scope = ?, card_position = ? WHERE id = ?`)
    .bind(label, labelEn, labelVi, inputType, dependsOnFieldId, isRequired, showInCard, fieldScope, cardPosition, id).run();

  // 이 필드가 더 이상 select 타입이 아니면, 이 필드에 의존하던 다른 필드들은 상위 항목을 잃는다.
  if (inputType !== "select") {
    await env.DB.prepare(`UPDATE tech_daily_field SET depends_on_field_id = NULL WHERE depends_on_field_id = ?`).bind(id).run();
  }

  return redirect(`/daily-fields/${id}`);
}

export async function handleDailyFieldDelete(request, env, user, id) {
  if (user.role !== "admin") return redirect("/daily-fields");
  const { count } = await env.DB.prepare(
    `SELECT (SELECT COUNT(*) FROM tech_daily_update_value WHERE field_id=?) + (SELECT COUNT(*) FROM tech_daily_item_fixed WHERE field_id=?) +
     (SELECT COUNT(*) FROM tech_trash b, json_tree(b.payload) j WHERE j.key='field_id' AND j.atom=CAST(? AS INTEGER)
       AND b.created_at>=datetime('now','-30 days')) AS count`
  ).bind(id,id,id).first();
  if (count > 0) return redirect(`/daily-fields/${id}?deleteBlocked=${count}`);
  await env.DB.prepare(`DELETE FROM tech_daily_field WHERE id = ?`).bind(id).run();
  return redirect("/daily-fields");
}

// 인접한 필드와 sort_order 를 맞바꿔서 순서를 한 칸 옮긴다. 전역 정렬 기준인
// `ORDER BY sort_order, id`와 동일한 규칙으로 "바로 앞/뒤" 필드를 찾는다.
export async function handleDailyFieldMove(request, env, user, id) {
  if (user.role !== "admin") return redirect("/daily-fields");
  const form = await request.formData();
  const direction = String(form.get("direction") || "");
  const scope = String(form.get("scope") || ""); // "item" or "update" or ""

  const field = await env.DB.prepare(`SELECT id, sort_order, field_scope FROM tech_daily_field WHERE id = ?`).bind(id).first();
  if (!field) return redirect("/daily-fields");

  let scopeCondition = "";
  if (scope === "item") {
    scopeCondition = "AND field_scope = 'item'";
  } else if (scope === "update") {
    scopeCondition = "AND field_scope <> 'item'";
  }

  const neighbor = direction === "up"
    ? await env.DB.prepare(
        `SELECT id, sort_order FROM tech_daily_field WHERE ((sort_order < ?) OR (sort_order = ? AND id < ?)) ${scopeCondition} ORDER BY sort_order DESC, id DESC LIMIT 1`
      ).bind(field.sort_order, field.sort_order, field.id).first()
    : direction === "down"
    ? await env.DB.prepare(
        `SELECT id, sort_order FROM tech_daily_field WHERE ((sort_order > ?) OR (sort_order = ? AND id > ?)) ${scopeCondition} ORDER BY sort_order ASC, id ASC LIMIT 1`
      ).bind(field.sort_order, field.sort_order, field.id).first()
    : null;

  if (neighbor) {
    await env.DB.batch([
      env.DB.prepare(`UPDATE tech_daily_field SET sort_order = ? WHERE id = ?`).bind(neighbor.sort_order, field.id),
      env.DB.prepare(`UPDATE tech_daily_field SET sort_order = ? WHERE id = ?`).bind(field.sort_order, neighbor.id),
    ]);
  }

  return redirect(scope ? `/daily-fields#section-${scope}` : "/daily-fields");
}

// depends_on_field_id 가 있는 필드는 반드시 그 상위 필드에 실제로 속한 선택지 id 를
// 받아야 한다 — 그래야 다른 필드의 선택지 id 를 잘못 넣는 걸 막을 수 있다.
export async function resolveParentOptionId(env, field, rawParentOptionId) {
  if (!field.depends_on_field_id) return null;
  const parentId = String(rawParentOptionId || "").trim();
  if (!parentId) return undefined; // 상위 선택지가 필요한데 안 골랐음 — 호출부에서 거부 처리
  const parentOption = await env.DB.prepare(
    `SELECT id FROM tech_daily_field_option WHERE id = ? AND field_id = ?`
  ).bind(parentId, field.depends_on_field_id).first();
  return parentOption ? parentOption.id : undefined;
}

export async function handleDailyFieldOptionCreate(request, env, user, id) {
  if (user.role !== "admin") return redirect("/daily-fields");
  const field = await env.DB.prepare(`SELECT * FROM tech_daily_field WHERE id = ?`).bind(id).first();
  if (!field) return redirect("/daily-fields");
  if (field.field_code === "status") return redirect(`/daily-fields/${id}`);

  const form = await request.formData();
  const value = String(form.get("value") || "").trim();
  const parentOptionId = await resolveParentOptionId(env, field, form.get("parent_option_id"));

  if (parentOptionId === undefined) return redirect(`/daily-fields/${id}?needsParent=1`);

  const valueEn = String(form.get("value_en") || "").trim() || null;
  const valueVi = String(form.get("value_vi") || "").trim() || null;

  if (value) {
    if (!valueEn || !valueVi) {
      await warmTranslationCache(env, [value]);
    }
    const max = await env.DB.prepare(
      `SELECT COALESCE(MAX(sort_order), 0) AS m FROM tech_daily_field_option WHERE field_id = ?`
    ).bind(id).first();
    await env.DB.prepare(
      `INSERT INTO tech_daily_field_option (field_id, value, value_en, value_vi, sort_order, parent_option_id) VALUES (?, ?, ?, ?, ?, ?)`
    ).bind(id, value, valueEn, valueVi, (max.m || 0) + 10, parentOptionId).run();
  }
  return redirect(`/daily-fields/${id}`);
}

export async function handleDailyFieldOptionDelete(request, env, user, fieldId, optionId) {
  if (user.role !== "admin") return redirect("/daily-fields");
  const field = await env.DB.prepare(`SELECT field_code FROM tech_daily_field WHERE id = ?`).bind(fieldId).first();
  if (field?.field_code === "status") return redirect(`/daily-fields/${fieldId}`);
  await env.DB.prepare(`DELETE FROM tech_daily_field_option WHERE id = ? AND field_id = ?`).bind(optionId, fieldId).run();
  return redirect(`/daily-fields/${fieldId}`);
}

// 한 줄에 값 하나. 쉼표가 있으면 첫 번째 칸만 값으로 쓴다(간단한 선택지 목록용이라
// 따옴표로 감싼 필드 안의 쉼표 같은 완전한 CSV 이스케이프 규칙까지는 다루지 않는다).
export function parseCsvValues(text) {
  return String(text || "")
    .split(/\r?\n/)
    .map((line) => line.split(",")[0].trim().replace(/^"(.*)"$/, "$1").trim())
    .filter((v) => v);
}

export async function handleDailyFieldOptionImport(request, env, user, id) {
  if (user.role !== "admin") return redirect("/daily-fields");
  const field = await env.DB.prepare(`SELECT * FROM tech_daily_field WHERE id = ?`).bind(id).first();
  if (!field) return redirect("/daily-fields");
  if (field.field_code === "status") return redirect(`/daily-fields/${id}`);

  const form = await request.formData();
  const file = form.get("csv_file");
  const pasted = String(form.get("csv_text") || "");
  const skipHeader = form.get("skip_header") === "on";
  const parentOptionId = await resolveParentOptionId(env, field, form.get("parent_option_id"));

  if (parentOptionId === undefined) return redirect(`/daily-fields/${id}?needsParent=1`);

  const text = (file && typeof file.text === "function" && file.size > 0) ? await file.text() : pasted;
  let values = parseCsvValues(text);
  if (skipHeader) values = values.slice(1);
  await warmTranslationCache(env, values);

  // 중복 체크는 (field_id, parent_option_id) 조합 안에서만 한다 — 같은 값이라도
  // 다른 상위 선택지 아래에서는 별개의 선택지로 취급되어야 하기 때문.
  const [existing, max] = await Promise.all([
    parentOptionId === null
      ? env.DB.prepare(`SELECT value FROM tech_daily_field_option WHERE field_id = ? AND parent_option_id IS NULL`).bind(id).all()
      : env.DB.prepare(`SELECT value FROM tech_daily_field_option WHERE field_id = ? AND parent_option_id = ?`).bind(id, parentOptionId).all(),
    env.DB.prepare(`SELECT COALESCE(MAX(sort_order), 0) AS m FROM tech_daily_field_option WHERE field_id = ?`).bind(id).first(),
  ]);
  const existingSet = new Set(existing.results.map((o) => o.value));
  let order = max.m || 0;
  let skipped = 0;
  const seen = new Set();
  const inserts = [];
  for (const v of values) {
    if (existingSet.has(v) || seen.has(v)) { skipped++; continue; }
    seen.add(v);
    order += 10;
    inserts.push(env.DB.prepare(
      `INSERT INTO tech_daily_field_option (field_id, value, sort_order, parent_option_id) VALUES (?, ?, ?, ?)`
    ).bind(id, v, order, parentOptionId));
  }
  // 한 묶음으로 저장해 중간 실패 시 일부 선택지만 남지 않게 한다.
  if (inserts.length) await env.DB.batch(inserts);

  return redirect(`/daily-fields/${id}?imported=${inserts.length}&skipped=${skipped}`);
}

// #endregion

export async function handleDailyFieldOptionMove(request, env, user, fieldId, optionId) {
  if (user.role !== "admin") return redirect(`/daily-fields/${fieldId}`);
  const form = await request.formData();
  const direction = String(form.get("direction") || "");

  const option = await env.DB.prepare(
    `SELECT id, field_id, sort_order, parent_option_id FROM tech_daily_field_option WHERE id = ? AND field_id = ?`
  ).bind(optionId, fieldId).first();
  if (!option) return redirect(`/daily-fields/${fieldId}`);

  const parentClause = option.parent_option_id === null
    ? `parent_option_id IS NULL`
    : `parent_option_id = ?`;
  const parentParams = option.parent_option_id === null ? [] : [option.parent_option_id];

  const neighbor = direction === "up"
    ? await env.DB.prepare(
        `SELECT id, sort_order FROM tech_daily_field_option 
          WHERE field_id = ? AND ${parentClause} AND ((sort_order < ?) OR (sort_order = ? AND id < ?))
          ORDER BY sort_order DESC, id DESC LIMIT 1`
      ).bind(fieldId, ...parentParams, option.sort_order, option.sort_order, option.id).first()
    : direction === "down"
    ? await env.DB.prepare(
        `SELECT id, sort_order FROM tech_daily_field_option 
          WHERE field_id = ? AND ${parentClause} AND ((sort_order > ?) OR (sort_order = ? AND id > ?))
          ORDER BY sort_order ASC, id ASC LIMIT 1`
      ).bind(fieldId, ...parentParams, option.sort_order, option.sort_order, option.id).first()
    : null;

  if (neighbor) {
    await env.DB.batch([
      env.DB.prepare(`UPDATE tech_daily_field_option SET sort_order = ? WHERE id = ?`).bind(neighbor.sort_order, option.id),
      env.DB.prepare(`UPDATE tech_daily_field_option SET sort_order = ? WHERE id = ?`).bind(option.sort_order, neighbor.id),
    ]);
  }

  return redirect(`/daily-fields/${fieldId}`);
}


export async function handleDailyCardDesignerSave(request, env, user) {
  if (user.role !== "admin") return redirect("/daily-fields");
  const form = await request.formData();
  const { fields } = await loadDailyFields(env);
  const statements = [];
  for (const f of fields) {
    const pos = form.get(`pos_${f.id}`);
    if (pos && ["badge", "highlight", "body", "hidden"].includes(String(pos))) {
      const showInCard = pos === "hidden" ? 0 : 1;
      statements.push(
        env.DB.prepare(`UPDATE tech_daily_field SET card_position = ?, show_in_card = ? WHERE id = ?`)
          .bind(String(pos), showInCard, f.id)
      );
    }
  }
  if (statements.length) {
    await env.DB.batch(statements);
  }
  return redirect("/daily-fields?cardSaved=1#card-designer");
}
