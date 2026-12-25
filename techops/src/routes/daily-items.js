import { manages, archive, ownerSql } from "./operations.js";
import {
  escapeHtml, html, json, plainText, redirect, isValidIsoDate, businessDateString,
} from "../utils/helpers.js";
import {
  layout, dailyWorkSubtabs, forbiddenResponse,
} from "../views/layout.js";
import {
  DEFAULT_LANG, getLang, t, WORK_CATEGORIES,
  STANDARD_OPTION_LABELS, DAILY_STATUS_LABELS,
} from "../i18n/index.js";
import {
  normalizeDailyStatusCode, translateText,
  warmTranslationCache, buildDisplayTranslationMap, resolveTrilingualText, translatedText,
} from "../modules/translation/translation-service.js";
import { normalizeLotIds, lotInput, lotScript } from "../modules/lot/lot-info.js";
import {
  CLASSIFICATION_CODES, isValidClassification,
} from "../config/daily-config.js";
import {
  loadDailyFields, activeDailyFields, hasDailyClassification,
  resolveFieldLabel, displayOption, resolveOptionValue, isIdentifierField, resolveValueText,
} from "./daily-fields.js";
import {
  attachFieldValues, renderFieldInput, CASCADING_SELECT_SCRIPT,
  dailyClassificationScript, describePartNumberMatches, getUpdateFieldMap,
  firstDailyValue, isIssueStatus, isDoneStatus,
} from "../modules/daily/daily-helpers.js";
import { STALE_THRESHOLD_DAYS } from "./daily-reports.js";

export async function pageDailyItems(request, env, user) {
  if (user.role !== "admin") return redirect("/daily-reports");
  const lang = getLang(request, user);
  const L = t(lang);
  const U = L.dailyUi;
  const url = new URL(request.url);

  const requestedPart = url.searchParams.get("part") || "all";
  const selectedPart = ["SSD", "Module"].includes(requestedPart) ? requestedPart : (!url.searchParams.has("part") && ["SSD","Module"].includes(user.part) ? user.part : "all");
  const activeOnly = url.searchParams.get("active") !== "0";

  let sql = `SELECT i.*, ${ownerSql} AS current_owner,
      (SELECT v.value FROM tech_daily_update u JOIN tech_daily_update_value v ON v.update_id = u.id
         JOIN tech_daily_field f ON f.id = v.field_id AND f.field_code = 'status'
        WHERE u.item_id = i.id ORDER BY u.report_date DESC, u.id DESC LIMIT 1) AS latest_status,
      (SELECT u.report_date FROM tech_daily_update u WHERE u.item_id = i.id ORDER BY u.report_date DESC, u.id DESC LIMIT 1) AS latest_date
    FROM tech_daily_item i WHERE 1=1`;
  const params = [];
  if (selectedPart !== "all") { sql += ` AND i.part = ?`; params.push(selectedPart); }
  if (activeOnly) { sql += ` AND i.closed_at IS NULL`; }
  const page = Math.max(1, Math.min(1000000, parseInt(url.searchParams.get("page"),10)||1));
  const pageLink = n => "/daily-items?" + new URLSearchParams({part:selectedPart,active:activeOnly?"1":"0",page:String(n)});
  sql += ` ORDER BY i.part, i.category, i.id DESC LIMIT 51 OFFSET ?`;
  params.push((page-1)*50);

  const items = await env.DB.prepare(sql).bind(...params).all();
  const nextPage=items.results.length>50;
  if(nextPage) items.results.pop();
  const itemTranslations = await buildDisplayTranslationMap(
    env,
    items.results.flatMap((item) => [item.title, item.latest_status]),
    lang
  );

  const { fields, optionValueById } = await loadDailyFields(env);
  const combinedEntry = hasDailyClassification(fields);
  const fieldTranslations = await buildDisplayTranslationMap(env, [
    ...fields.filter((field) => !((lang === "en" && field.label_en) || (lang === "vi" && field.label_vi))).map((field) => field.label),
    ...fields.flatMap((field) => field.options.map((option) => option.value)),
  ], lang);
  const fixedItemFields = fields.filter(f => f.field_scope === "item");
  const fixedItemInputs = fixedItemFields.map((field) => `
    <div><label>${escapeHtml(resolveFieldLabel(field, lang, fieldTranslations))}${field.is_required ? ' <span style="color:var(--danger)">*</span>' : ''}</label>
    ${renderFieldInput(field, L, "", optionValueById, lang, fieldTranslations, false)}</div>`).join("\n");
  const reportInputs = combinedEntry ? fields.map((field) => `
    <div><label>${escapeHtml(resolveFieldLabel(field, lang, fieldTranslations))}</label>
    ${renderFieldInput(field, L, "", optionValueById, lang, fieldTranslations, combinedEntry)}</div>`).join("\n") : "";

  const rows = items.results.map((it) => {
    const status = resolveOptionValue(it.latest_status || "-", lang, itemTranslations, true);
    const statusClass = isIssueStatus(it.latest_status) ? " issue" : isDoneStatus(it.latest_status) ? " done" : "";
    return `
    <tr>
      <td data-label="${escapeHtml(L.colPart)}">${escapeHtml(it.part)}</td>
      <td data-label="${escapeHtml(L.colCategory)}">${escapeHtml(resolveOptionValue(it.category || "-", lang, itemTranslations))}</td>
      <td data-label="${escapeHtml(L.colTitle)}"><a href="/daily-items/${it.id}">${escapeHtml(translatedText(it.title, itemTranslations))}</a></td>
      <td data-label="${escapeHtml(L.colAssignee)}">${escapeHtml(it.current_owner || it.owner || "-")}</td>
      <td data-label="${escapeHtml(L.colLatestStatus)}">${it.latest_status ? `<span class="status-pill${statusClass}">${escapeHtml(status)}</span>` : "-"}</td>
      <td data-label="${escapeHtml(L.colLastUpdate)}">${escapeHtml(it.latest_date || "-")}</td>
    </tr>`;
  }).join("");

  return html(layout({
    title: L.dailyItemsHeading, user, lang, activeNav: "daily", mainClass: "daily-work-page", body: `
    ${dailyWorkSubtabs(L, "input", user)}
    <header class="daily-heading">
      <div><h2>${escapeHtml(U.write)}</h2><p class="muted">${escapeHtml(U.inputHelp)}</p></div>
    </header>
    <details class="card daily-followup daily-new" ${items.results.length ? "" : "open"}>
      <summary>${escapeHtml(L.newItemHeading)}</summary>
      <form method="post" action="/daily-items/new" class="daily-form">
        <div class="field-grid">
          ${combinedEntry ? "" : `<div><label>${escapeHtml(L.colTitle)}</label><input name="title" required></div>`}
          <div><label>${escapeHtml(L.colAssignee)}</label><input value="${escapeHtml(user.display_name)}" readonly aria-readonly="true"></div>
        </div>
        ${combinedEntry ? `
        <div class="field-grid">
          <div><label>${escapeHtml(L.filterDate)}</label>
          <input type="date" name="report_date" value="${businessDateString()}" required></div>
          ${reportInputs}
        </div>` : `
        <div class="field-grid">${fixedItemInputs}</div>`}
        <div class="daily-form-actions"><button type="submit">${escapeHtml(L.submit)}</button></div>
      </form>
    </details>
    <div class="card daily-part daily-list">
      <div class="daily-part-head"><h3>${escapeHtml(L.itemListHeading)}</h3><span class="daily-count">${items.results.length}</span></div>
      <form method="get" action="/daily-items" class="daily-filter">
        <div>
          <label>${escapeHtml(L.filterPart)}</label>
          <select name="part">
            <option value="all" ${selectedPart === "all" ? "selected" : ""}>${escapeHtml(L.filterPartAll)}</option>
            <option value="SSD" ${selectedPart === "SSD" ? "selected" : ""}>SSD</option>
            <option value="Module" ${selectedPart === "Module" ? "selected" : ""}>Module</option>
          </select>
        </div>
        <div>
          <label>${escapeHtml(L.colStatus)}<select name="active"><option value="1" ${activeOnly ? "selected" : ""}>${escapeHtml(L.activeOnly)}</option><option value="0" ${!activeOnly ? "selected" : ""}>${escapeHtml(U.allItems)}</option></select></label>
        </div>
        <div><button type="submit">${escapeHtml(L.filterApply)}</button></div>
      </form>
      <table class="daily-item-table">
        <thead><tr>
          <th>${escapeHtml(L.colPart)}</th>
          <th>${escapeHtml(L.colCategory)}</th>
          <th>${escapeHtml(L.colTitle)}</th>
          <th>${escapeHtml(L.colAssignee)}</th>
          <th>${escapeHtml(L.colLatestStatus)}</th>
          <th>${escapeHtml(L.colLastUpdate)}</th>
        </tr></thead>
        <tbody>${rows || `<tr><td colspan="6" class="muted">${escapeHtml(L.noItems)}</td></tr>`}</tbody>
      </table>
      ${page>1 || nextPage ? `<nav>${page>1?`<a rel="prev" href="${escapeHtml(pageLink(page-1))}">←</a>`:""} ${page} ${nextPage?`<a rel="next" href="${escapeHtml(pageLink(page+1))}">→</a>`:""}</nav>`:""}
    </div>

    ${CASCADING_SELECT_SCRIPT}${combinedEntry ? dailyClassificationScript(lang) + lotScript(lang) : ""}` }));
}

export async function handleDailyItemCreate(request, env, user) {
  const form = await request.formData();
  const { fields } = await loadDailyFields(env);
  const combinedEntry = hasDailyClassification(fields);
  const classificationValue = (label) => String(form.get(`field_${fields.find((field) => field.field_code === label)?.id}`) || "").trim();

  const partField = fields.find(f => f.field_code === "department");
  const categoryField = fields.find(f => f.field_code === "category");

  const formPart = String(form.get("part") || (partField ? form.get(`field_${partField.id}`) : "") || "").trim();
  const formCategory = String(form.get("category") || (categoryField ? form.get(`field_${categoryField.id}`) : "") || "").trim();

  const part = combinedEntry ? classificationValue(CLASSIFICATION_CODES[0]) : (formPart || "SSD");
  const rawCategory = combinedEntry ? classificationValue(CLASSIFICATION_CODES[1]) : formCategory;
  const lang = getLang(request, user);
  const L = t(lang);
  const allowedCategories = categoryField?.options.length ? categoryField.options.map(o => o.value) : WORK_CATEGORIES;
  if (!combinedEntry && rawCategory && !allowedCategories.includes(rawCategory)) return plainText(L.uiInvalidField, 400);
  const category = rawCategory || null;
  if (!combinedEntry) {
    for (const [field, value] of [[partField, formPart], [categoryField, category]]) {
      if (field?.is_required && !value) return plainText(L.uiInvalidField + " – " + resolveFieldLabel(field, lang), 400);
    }
  }
  async function assignee(key, fallback) {
    const value = form.get(key);
    if (!value) return fallback;
    if (!/^\d+$/.test(value)) return undefined;
    if (Number(value) === user.id) return user;
    return await env.DB.prepare(`SELECT id,display_name FROM techops_users
      WHERE id=? AND part=? AND role='member' AND email_verified_at IS NOT NULL AND blocked_at IS NULL`)
      .bind(Number(value),part).first() || undefined;
  }
  const primary = await assignee("owner_user_id", user);
  const secondary = await assignee("co_owner_user_id", null);
  if (!primary || secondary === undefined || secondary?.id === primary.id)
    return plainText(L.badAssignee, 400);
  const assignment = {
    owner: [primary.display_name, secondary?.display_name].filter(Boolean).join(", "),
    ownerId: primary.id, coOwnerId: secondary?.id ?? null,
  };
  if (!["SSD", "Module"].includes(part)) return plainText(L.uiInvalidField, 400);

  if (combinedEntry) {
    // 제목은 자유 입력이 아니라 saveDailyUpdate 내부에서 분류·파트넘버로 조합한다.
    return saveDailyUpdate(env, user, form, fields, lang, null, { part, category, ...assignment });
  }
  const title = String(form.get("title") || "").trim();
  if (!title) return plainText(L.uiInvalidField + " – " + L.colTitle, 400);

  return saveDailyUpdate(env, user, form, fields, lang, null, { part, category, ...assignment, title });
}


import {syncWork} from "../modules/evaluation-work.js";
async function linkedSheet(env,id,db=env.DB){
  if(!env.LAN_MODE||!env.DB.atomicResponse)return;
  const link=await db.prepare("SELECT scope,report_id,metadata FROM tech_eval_work WHERE item_id=?").bind(id).first();
  if(!link||!["mdl","ssd"].includes(link.scope))return link;
  const table=link.scope+"_qeval_mass_evaluation_reports";
  const report=await db.prepare("SELECT id,evaluation_type AS evaluationType,evaluation_no AS evaluationNo,product,status,reason,updated_at FROM "+table+" WHERE id=?").bind(link.report_id).first();
  return {...link,table,report,meta:JSON.parse(link.metadata)};
}
async function canSetIssue(db,user,link){
  if(!link?.report||["Hoàn thành","Hủy"].includes(link.report.status))return false;
  if(user.role==="admin")return true;
  if(user.id!==link.meta.ownerId||user.part!==(link.scope==="mdl"?"Module":"SSD"))return false;
  return !!await db.prepare("SELECT 1 FROM tech_eval_permissions WHERE user_id=? AND status='approved' AND role='editor'").bind(user.id).first();
}
async function updateSheetIssue(request,env,user,id){
  const L=t(getLang(request,user)), form=await request.formData();
  const result=await env.DB.atomicResponse(async DB=>{
    const link=await linkedSheet(env,id,DB);
    if(!await canSetIssue(DB,user,link))return plainText(L.forbidden,403);
    const {table,report,scope,meta}=link;
    const next={issue:"ISSUE",hold:"Hold",resume:"Đang đánh giá"}[form.get("eval_state")];
    if(!["ISSUE","Hold","Đang đánh giá"].includes(next))return plainText(L.forbidden,400);
    if(report.updated_at!==form.get("version"))return plainText(L.evalConflict,409);
    if(next==="Đang đánh giá"&&!["ISSUE","Hold"].includes(report.status))return plainText(L.forbidden,400);
    const reason=String(form.get("reason")||"").trim().slice(0,500);
    const issueAction=String(form.get("issue_action")||"").trim().slice(0,2000);
    const stamp=new Date(Math.max(Date.now(),Date.parse(report.updated_at)+1)).toISOString();
    await DB.prepare("UPDATE "+table+" SET status=?,reason=?,updated_at=? WHERE id=?").bind(next,reason,stamp,report.id).run();
    await syncWork(DB,scope,{...report,status:next,reason},user,{...meta,issueAction});
    return new Response(null,{status:204});
  });
  return result.ok?redirect("/daily-items/"+id):result;
}
export async function pageDailyItemDetail(request, env, user, id) {
  const lang = getLang(request, user);
  const L = t(lang);
  const item = await env.DB.prepare(`SELECT i.*, ${ownerSql} AS current_owner FROM tech_daily_item i WHERE i.id = ?`).bind(id).first();
  if (!item) return redirect("/daily-reports");

  const { fields, optionValueById } = await loadDailyFields(env, true);

  const updates = await env.DB.prepare(
    `SELECT du.*, u.display_name FROM tech_daily_update du LEFT JOIN techops_users u ON u.id = du.author_id
      WHERE du.item_id = ? ORDER BY du.report_date DESC, du.id DESC`
  ).bind(id).all();

  const values = updates.results.length ? await env.DB.prepare(
    `SELECT * FROM tech_daily_update_value WHERE update_id IN (SELECT id FROM tech_daily_update WHERE item_id=?)`
  ).bind(id).all() : { results: [] };
  const fixed = await env.DB.prepare("SELECT * FROM tech_daily_item_fixed WHERE item_id=? ORDER BY field_id").bind(id).all();
  const valuesByUpdate = {};
  for (const v of values.results) {
    (valuesByUpdate[v.update_id] ||= {})[v.field_id] = v;
  }
  const fieldById = Object.fromEntries(fields.map((f) => [f.id, f]));
  const detailTranslations = await buildDisplayTranslationMap(env, [
    item.title,
    ...fields.filter((field) => !((lang === "en" && field.label_en) || (lang === "vi" && field.label_vi))).map((field) => field.label),
    ...fields.flatMap((field) => field.options.map((option) => option.value)),
    ...[...values.results, ...fixed.results].filter((row) => {
      const field = fieldById[row.field_id];
      if (isIdentifierField(field)) return false;
      return field?.input_type === "select"
        || (lang === "en" && !row.value_en)
        || (lang === "vi" && !row.value_vi);
    }).map((row) => row.value),
  ], lang);
  const displayValue = (row) => {
    const field = fieldById[row.field_id];
    if (isIdentifierField(field)) return row.value;
    if (field?.input_type === "select") {
      const opt = field.options?.find((o) => o.value === row.value);
      return displayOption(opt || row, lang, detailTranslations, field?.field_code === "status");
    }
    return resolveValueText(row, lang, detailTranslations);
  };

  const linked=await linkedSheet(env,id);
  const issueForm=linked&&!item.closed_at&&await canSetIssue(env.DB,user,linked)?`
    <form method="post" action="/daily-items/${item.id}/updates" class="card daily-form" id="progress">
      <input type="hidden" name="version" value="${escapeHtml(linked.report.updated_at)}">
      <h3>Q-EVAL · ${escapeHtml(L.colIssueAction)}</h3>
      <label>${escapeHtml(L.evalIncident)}<textarea name="reason" maxlength="500" rows="2">${escapeHtml(linked.report.reason||"")}</textarea></label>
      <label>${escapeHtml(L.evalAction)}<textarea name="issue_action" maxlength="2000" rows="2">${escapeHtml(linked.meta.issueAction||"")}</textarea></label>
      <button name="eval_state" value="issue">Issue</button>
      <button class="secondary" name="eval_state" value="hold">Hold</button>
      ${["ISSUE","Hold"].includes(linked.report.status)?`<button class="secondary" name="eval_state" value="resume">${escapeHtml(L.evalResume)}</button>`:""}
    </form>`:"";
  const canEdit = u => !linked && !item.closed_at && (u.author_id===user.id || user.role==="admin" || (user.is_lead && user.part===item.part));
  const editId = Number(new URL(request.url).searchParams.get("edit"));
  const editing = updates.results.find(u=>u.id===editId && canEdit(u));
  const editValues = editing ? valuesByUpdate[editing.id] || {} : {};
  const updateRows = updates.results.map((u) => {
    const vals = valuesByUpdate[u.id] || {};
    const lines = Object.entries(vals)
      .map(([fieldId, row]) => [fieldId, displayValue(row)])
      .filter(([, v]) => v)
      .map(([fieldId, v]) => `<div class="muted">${escapeHtml(fieldById[fieldId] ? resolveFieldLabel(fieldById[fieldId], lang, detailTranslations) : "-")}: ${escapeHtml(v).replace(/\n/g, "<br>")}</div>`)
      .join("");
    return `
    <div class="daily-history-entry" id="report-${u.id}">
      <div class="daily-history-meta">📅 ${escapeHtml(u.report_date)} ${u.created_at ? `<span class="muted" style="font-size:12px;">(${u.created_at.slice(11, 16)})</span>` : ""} · <strong>${escapeHtml(L.uiReporter)}:</strong> ${escapeHtml(u.display_name || L.unknown)}</div>
      <div class="daily-history-lines">${lines}</div>
      ${canEdit(u) ? `<a href="/daily-items/${item.id}?edit=${u.id}#progress">${escapeHtml(L.editProgress)}</a>` : ""}
      ${!linked && user.role === "admin" ? `<form method="post" action="/daily-items/${item.id}/updates/${u.id}/delete" data-confirm="${escapeHtml(L.deleteDailyUpdateConfirm)}" onsubmit="return confirm(this.dataset.confirm);">
        <button type="submit" class="danger small">${escapeHtml(L.deleteDailyUpdateBtn)}</button>
      </form>` : !linked && (manages(user,item) || u.author_id===user.id) ? `<details><summary>${escapeHtml(L.requestDelete)}</summary>
        <form method="post" action="/ops/request/${u.id}"><label>${escapeHtml(L.reason)}<input name="reason" maxlength="500" required></label>
        <button class="small">${escapeHtml(L.requestDelete)}</button></form></details>` : ""}
    </div>`;
  }).join("");

  const combinedEntry = hasDailyClassification(fields);
  const today = businessDateString();
  const fieldInputs = activeDailyFields(fields).filter(f => f.field_scope !== "item" ||
    (combinedEntry && CLASSIFICATION_CODES.includes(f.field_code))).map((f) => `
        <div><label>${escapeHtml(resolveFieldLabel(f, lang, detailTranslations))}</label>
        ${renderFieldInput(f, L, combinedEntry && f.field_code === CLASSIFICATION_CODES[0] ? item.part : editValues[f.id]?.value || "", optionValueById, lang, detailTranslations, combinedEntry)}</div>`).join("\n");
  const itemTitle = translatedText(item.title, detailTranslations);

  return html(layout({
    title: `${item.part} · ${itemTitle}`, user, lang, activeNav: "daily", mainClass: "daily-work-page", body: `
    <p class="daily-back"><a href="/daily-reports">← ${escapeHtml(L.tabDailyReport)}</a></p>
    <div class="card daily-item-head${item.closed_at ? " is-closed" : ""}">
      <div class="daily-item-title">
        <h2>${escapeHtml(item.part)} · ${escapeHtml(itemTitle)}</h2>
        <p class="muted">${escapeHtml(resolveOptionValue(item.category || "-", lang, detailTranslations))} · ${escapeHtml(L.colAssignee)}: ${escapeHtml(item.current_owner || item.owner || "-")}</p>
        ${fixed.results.map(row => `<div class="muted">${escapeHtml(resolveFieldLabel(fieldById[row.field_id], lang, detailTranslations))}: ${escapeHtml(displayValue(row))}</div>`).join("")}
        ${item.closed_at ? `<p class="muted daily-closed-note">${escapeHtml(L.itemClosedNotice)}</p>` : ""}
      </div>
      <div class="daily-item-actions">
        ${linked ? `<a class="secondary" href="/tasks?section=list&amp;sheet=${linked.report_id}&amp;scope=${linked.scope}">Q-EVAL #${linked.report_id} ↗</a>` : ""}
        ${!linked && manages(user,item) ? `<form method="post" action="/daily-items/${item.id}/${item.closed_at ? "reopen" : "close"}">
          <button type="submit" class="secondary">${escapeHtml(item.closed_at ? L.reopenItemBtn : L.closeItemBtn)}</button>
        </form>` : ""}
        ${!linked && user.role === "admin" ? `<form method="post" action="/daily-items/${item.id}/delete" data-confirm="${escapeHtml(L.deleteDailyItemConfirm)}" onsubmit="return confirm(this.dataset.confirm);">
          <button type="submit" class="danger small">${escapeHtml(L.deleteDailyItemBtn)}</button>
        </form>` : ""}
      </div>
    </div>
    ${issueForm}
    ${linked || item.closed_at || (!editing && !manages(user,item)) ? "" : `<div class="card daily-part" id="progress">
      <div class="daily-part-head"><h3>${escapeHtml(editing ? L.editProgress : L.addUpdateHeading)}</h3></div>
      <p class="muted">${escapeHtml(L.inputTranslationNotice)}</p>
      <form method="post" action="/daily-items/${item.id}/updates${editing ? `/${editing.id}/edit` : ""}" class="daily-form">
        <div class="field-grid">
          <div><label>${escapeHtml(L.filterDate)}</label>
          <input type="date" name="report_date" value="${editing?.report_date || today}" ${user.role === "admin" && !editing ? "" : "readonly"} required>
          ${user.role === "admin" ? "" : `<p class="muted" style="font-size:12px;margin:3px 0 0;">🕒 ${escapeHtml(L.uiAutoTime)}</p>`}</div>
          ${fieldInputs}
        </div>
        <div class="daily-form-actions"><button type="submit">${escapeHtml(L.submit)}</button></div>
      </form>
    </div>`}
    <div class="card daily-part">
      <div class="daily-part-head"><h3>${escapeHtml(L.updateHistoryHeading)}</h3><span class="daily-count">${updates.results.length}</span></div>
      ${updateRows || `<p class="muted">${escapeHtml(L.noUpdates)}</p>`}
    </div>
    ${CASCADING_SELECT_SCRIPT}
    ${combinedEntry ? dailyClassificationScript(lang) : ""}${lotScript(lang)}` }));
}

export async function handleDailyItemAddUpdate(request, env, user, id, editId=null) {
  if(await linkedSheet(env,id))return editId?plainText("Q-EVAL",409):updateSheetIssue(request,env,user,id);
  const lang = getLang(request, user);
  const L = t(lang);
  const item = await env.DB.prepare(`SELECT * FROM tech_daily_item WHERE id = ?`).bind(id).first();
  if (!item) return redirect("/daily-reports");

  const existing = editId ? await env.DB.prepare("SELECT * FROM tech_daily_update WHERE item_id=? AND id=?").bind(id,editId).first() : null;
  if (editId ? !existing || !(existing.author_id===user.id || user.role==="admin" || (user.is_lead && user.part===item.part)) : !manages(user,item))
    return plainText(L.forbidden,403);
  if (item.closed_at) return plainText(L.itemClosedNotice, 409);
  const form = await request.formData();
  const { fields } = await loadDailyFields(env);
  if (hasDailyClassification(fields)) {
    const dept=fields.find(f=>f.field_code==="department");
    if (form.get(`field_${dept.id}`)!==item.part) return plainText(L.uiInvalidPath,400);
  }
  return saveDailyUpdate(env, user, form, fields, lang, id, null, existing);
}

async function saveDailyUpdate(env, user, form, fields, lang, id, newItem = null, editing = null) {
  const L = t(lang);
  const lotField = fields.find(f => f.field_code === "lot_id");
  if (lotField) {
    try { form.set(`field_${lotField.id}`, normalizeLotIds(form.get(`field_${lotField.id}`) || "")); }
    catch { return plainText(L.uiLotLimit, 400); }
  }
  const requestedDate = String(form.get("report_date") || "").trim();
  const reportDate = (user.role === "admin" && requestedDate) ? requestedDate : businessDateString();
  if (!isValidIsoDate(reportDate)) return plainText(L.invalidReportDate, 400);
  const classificationFields = CLASSIFICATION_CODES.map((label) => fields.find((candidate) => candidate.field_code === label));
  const submittedClassification = classificationFields.map((field) => {
    return field ? String(form.get(`field_${field.id}`) || "").trim() : "";
  });
  if (classificationFields.every(Boolean) && !isValidClassification(submittedClassification)) {
    return plainText(L.uiInvalidPath, 400);
  }
  const combinedEntry = hasDailyClassification(fields);
  if (newItem && combinedEntry) {
    const fieldValue = (label) => {
      const field = fields.find((candidate) => candidate.field_code === label);
      return field ? String(form.get(`field_${field.id}`) || "").trim() : "";
    };
    const [dept, workCategory, , midClass, subClass] = submittedClassification;
    const deptLabel = dept === "Module" ? "MDL" : dept;
    const classificationLabel = [subClass, midClass, workCategory].filter(Boolean).join(" ");
    const additionalInput = fieldValue("additional_input");
    const productMatch = await describePartNumberMatches(env, fieldValue("part_number"));
    const titleSegments = [deptLabel, classificationLabel, additionalInput, productMatch].filter(Boolean);
    newItem = { ...newItem, title: titleSegments.map((segment) => `[${segment}]`).join(" ") };
  }
  const entries = [];
  for (const field of fields) {
    const value = String(form.get(`field_${field.id}`) || "").trim();
    const applies = newItem ? combinedEntry || field.field_scope === "item" : field.field_scope !== "item";
    const legacyKey = !combinedEntry && newItem && (
      (form.has("part") && field.field_code === "department") || (form.has("category") && field.field_code === "category"));
    if ((applies && field.is_required && !value && !legacyKey) ||
        (value && field.input_type === "select" && !field.options.some(o => o.value === value))) {
      return plainText(L.uiInvalidField + " – " + resolveFieldLabel(field, lang), 400);
    }
    if (value && (applies || (!newItem && combinedEntry && (CLASSIFICATION_CODES.includes(field.field_code) || field.field_code==="part_number")))) entries.push({ field, value });
  }
  if (!newItem && !entries.length) return plainText(L.uiEmptyUpdate, 400);
  if (entries.length) {
    await warmTranslationCache(env, entries
      .filter((entry) => entry.field.input_type === "select" && !(entry.field.field_code === "status" && normalizeDailyStatusCode(entry.value)))
      .map((entry) => entry.value));
    // 식별값·숫자는 원문 보존. 자유 텍스트는 SQLite 캐시와 요청 내 Promise를 재사용한다.
    const translations = new Map();
    const resolved = await Promise.all(entries.map(async (e) => {
      if (isIdentifierField(e.field)) return { fieldId: e.field.id, ko: e.value, en: e.value, vi: e.value };
      if (e.field.input_type === "select" || !/\p{L}/u.test(e.value)) {
        const statusCode = e.field.field_code === "status" ? normalizeDailyStatusCode(e.value) : null;
        const storedValue = statusCode || e.value;
        const option = e.field.options.find(o => o.value === e.value);
        const standard = statusCode ? DAILY_STATUS_LABELS[statusCode] : STANDARD_OPTION_LABELS[e.value];
        return {
          fieldId: e.field.id,
          ko: storedValue,
          en: statusCode ? storedValue : (option?.value_en || standard?.en || e.value),
          vi: statusCode ? storedValue : (option?.value_vi || standard?.vi || e.value),
        };
      }
      if (!translations.has(e.value)) translations.set(e.value, resolveTrilingualText(env, e.value));
      const tri = await translations.get(e.value);
      return { fieldId: e.field.id, ko: tri.ko || e.value, en: tri.en, vi: tri.vi };
    }));

    const statements = [];
    const submission = String(form.get("submission") || "");
    if (submission) statements.push(env.DB.prepare("INSERT INTO tech_submissions(token) VALUES (?)").bind(user.id+":"+submission.slice(0,64)));
    if (editing) {
      for (const f of fields) {
        if (f.field_scope==="item" || !form.has(`field_${f.id}`)) continue;
        const value=resolved.find(r=>r.fieldId===f.id);
        if (value) statements.push(env.DB.prepare(`INSERT INTO tech_daily_update_value(update_id,field_id,value,value_en,value_vi)
          SELECT id,?,?,?,? FROM tech_daily_update WHERE id=? AND item_id IN (SELECT id FROM tech_daily_item WHERE closed_at IS NULL)
          ON CONFLICT(update_id,field_id) DO UPDATE SET value=excluded.value,value_en=excluded.value_en,value_vi=excluded.value_vi`)
          .bind(f.id,value.ko,value.en,value.vi,editing.id));
        else statements.push(env.DB.prepare("DELETE FROM tech_daily_update_value WHERE update_id=? AND field_id=? AND EXISTS(SELECT 1 FROM tech_daily_item WHERE id=? AND closed_at IS NULL)").bind(editing.id,f.id,id));
      }
      await env.DB.batch(statements);
      return redirect(`/daily-items/${id}`);
    }
    if (newItem) {
      await warmTranslationCache(env, [newItem.title]);
      statements.push(env.DB.prepare(
        `INSERT INTO tech_daily_item (part, category, title, owner, owner_user_id, co_owner_user_id, created_by) VALUES (?, ?, ?, ?, ?, ?, ?)`
      ).bind(newItem.part, newItem.category, newItem.title, newItem.owner, newItem.ownerId, newItem.coOwnerId, user.id));
    }
    statements.push(newItem
      ? env.DB.prepare(`INSERT INTO tech_daily_update (item_id, report_date, author_id) VALUES ((SELECT MAX(id) FROM tech_daily_item), ?, ?)`).bind(reportDate, user.id)
      : env.DB.prepare(`INSERT INTO tech_daily_update (item_id, report_date, author_id) VALUES (?, ?, ?)`).bind(id, reportDate, user.id));
    // Both IDs are AUTOINCREMENT. Within this single SQLite transaction, MAX(id)
    // identifies the just-inserted parent; other requests cannot interleave writes.
    // Unlike last_insert_rowid(), the update ID remains stable after value inserts.
    statements.push(...resolved.map((r) => env.DB.prepare(
      `INSERT INTO tech_daily_update_value (update_id, field_id, value, value_en, value_vi)
       VALUES ((SELECT MAX(id) FROM tech_daily_update), ?, ?, ?, ?)`
    ).bind(r.fieldId, r.ko, r.en, r.vi)));
    const results = await env.DB.batch(statements);
    if (newItem) id = results[submission ? 1 : 0].meta.last_row_id;
  } else if (newItem) {
    await warmTranslationCache(env, [newItem.title]);
    const insert = env.DB.prepare(
      `INSERT INTO tech_daily_item (part, category, title, owner, owner_user_id, co_owner_user_id, created_by) VALUES (?, ?, ?, ?, ?, ?, ?)`
    ).bind(newItem.part, newItem.category, newItem.title, newItem.owner, newItem.ownerId, newItem.coOwnerId, user.id);
    const submission=String(form.get("submission")||"").slice(0,64);
    const res=submission ? (await env.DB.batch([env.DB.prepare("INSERT INTO tech_submissions(token) VALUES (?)").bind(user.id+":"+submission),insert]))[1] : await insert.run();
    id = res.meta.last_row_id;
  }

  return redirect(`/daily-items/${id}`);
}

export async function handleDailyItemDelete(request, env, user, id, updateId = null) {
  if(await linkedSheet(env,id))return plainText("Q-EVAL",409);
  const lang = getLang(request, user);
  if (user.role !== "admin") return forbiddenResponse(user, lang, t(lang));
  await archive(env.DB,user,id,updateId);
  return redirect("/daily-reports");
}

export async function handleDailyItemClose(request, env, user, id, action) {
  if(await linkedSheet(env,id))return plainText("Q-EVAL",409);
  const item = await env.DB.prepare("SELECT * FROM tech_daily_item WHERE id=?").bind(id).first();
  if (!item) return redirect("/daily-reports");
  const lang = getLang(request,user);
  if (!manages(user,item)) return forbiddenResponse(user,lang,t(lang));
  const sql = action === "reopen"
    ? "UPDATE tech_daily_item SET closed_at=NULL WHERE id=? AND closed_at IS NOT NULL"
    : "UPDATE tech_daily_item SET closed_at=CURRENT_TIMESTAMP WHERE id=? AND closed_at IS NULL";
  await env.DB.prepare(sql).bind(id).run();
  return redirect(`/daily-items/${id}`);
}
