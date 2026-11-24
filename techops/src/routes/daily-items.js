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
  normalizeDailyStatusCode, resolveStandardOptionValue, translateText,
  warmTranslationCache, buildDisplayTranslationMap, resolveTrilingualText, translatedText,
} from "../modules/translation/translation-service.js";
import { normalizeLotIds, lotInput, lotScript } from "../modules/lot/lot-info.js";
import {
  DAILY_CLASSIFICATION_FIELDS, isValidClassification,
} from "../config/daily-config.js";
import {
  loadDailyFields, activeDailyFields, hasDailyClassification,
  resolveFieldLabel, resolveOptionValue, isIdentifierField, resolveValueText,
} from "./daily-fields.js";
import {
  attachFieldValues, renderFieldInput, CASCADING_SELECT_SCRIPT,
  dailyClassificationScript, describePartNumberMatches, getUpdateFieldMap,
  firstDailyValue, isIssueStatus, isDoneStatus,
} from "../modules/daily/daily-helpers.js";
import { STALE_THRESHOLD_DAYS } from "./daily-reports.js";

export async function pageDailyItems(request, env, user) {
  const lang = getLang(request);
  const L = t(lang);
  const U = L.dailyUi;
  const url = new URL(request.url);

  const requestedPart = url.searchParams.get("part") || "all";
  const selectedPart = ["SSD", "Module"].includes(requestedPart) ? requestedPart : "all";
  const activeOnly = url.searchParams.get("active") !== "0";

  // "최근 상태"는 기본 시드 필드인 라벨 '상태'의 최신 값을 찾아 보여주는 참고용 요약이다.
  // 관리자가 그 필드 라벨을 바꾸거나 지우면 이 열은 그냥 "-"로 빠진다(별도 처리 불필요).
  // lang은 getLang()이 반환하는 고정된 3개 값(ko/en/vi) 중 하나뿐이라 SQL에 직접 넣어도 안전함 —
  // 값 자체가 아니라 "어느 번역 컬럼을 볼지"라서 바인딩 파라미터로는 표현할 수 없음.
  const statusValueCol = lang === "en" ? "COALESCE(v.value_en, v.value)" : lang === "vi" ? "COALESCE(v.value_vi, v.value)" : "v.value";
  let sql = `SELECT i.*,
      (SELECT ${statusValueCol} FROM tech_daily_update u JOIN tech_daily_update_value v ON v.update_id = u.id
         JOIN tech_daily_field f ON f.id = v.field_id AND (f.label = '상태' OR f.label_en = 'Status' OR f.label_vi = 'Trạng thái')
        WHERE u.item_id = i.id ORDER BY u.report_date DESC, u.id DESC LIMIT 1) AS latest_status,
      (SELECT u.report_date FROM tech_daily_update u WHERE u.item_id = i.id ORDER BY u.report_date DESC, u.id DESC LIMIT 1) AS latest_date
    FROM tech_daily_item i WHERE 1=1`;
  const params = [];
  if (selectedPart !== "all") { sql += ` AND i.part = ?`; params.push(selectedPart); }
  if (activeOnly) { sql += ` AND i.closed_at IS NULL`; }
  sql += ` ORDER BY i.part, i.category, i.id DESC`;

  const items = await env.DB.prepare(sql).bind(...params).all();
  const itemTranslations = await buildDisplayTranslationMap(
    env,
    items.results.flatMap((item) => [item.title, item.latest_status]),
    lang
  );

  // 대분류는 표준 4종으로 통제하고 화면에서만 번역한다. 담당자는 로그인 계정의
  // 표시 이름으로 고정하며 서버도 제출값을 신뢰하지 않는다.
  const categorySelectOptions = WORK_CATEGORIES.map((value) =>
    `<option value="${escapeHtml(value)}">${escapeHtml(resolveStandardOptionValue(value, lang))}</option>`
  ).join("");
  const { fields, optionValueById } = await loadDailyFields(env);
  const combinedEntry = hasDailyClassification(fields);
  const fieldTranslations = combinedEntry ? await buildDisplayTranslationMap(env, [
    ...fields.filter((field) => !((lang === "en" && field.label_en) || (lang === "vi" && field.label_vi))).map((field) => field.label),
    ...fields.flatMap((field) => field.options.map((option) => option.value)),
  ], lang) : new Map();
  const fixedItemFields = fields.filter(f => f.field_scope === "item" && f.label !== "업무구분" && f.label !== "Phân loại công việc");
  const partField = fields.find(f => f.label === "소속부서" || f.label === "Bộ phận" || f.label === "부서" || f.label_vi === "Bộ phận" || f.label_en === "Department" || f.label === "Part");
  const deptFieldName = partField ? `field_${partField.id}` : "part";
  const fixedItemInputs = fixedItemFields.map((field) => `
    <div><label>${escapeHtml(resolveFieldLabel(field, lang, fieldTranslations))}${field.is_required ? ' <span style="color:var(--danger)">*</span>' : ''}</label>
    ${renderFieldInput(field, L, "", optionValueById, lang, fieldTranslations, false)}</div>`).join("\n");
  const reportInputs = combinedEntry ? fields.map((field) => `
    <div><label>${escapeHtml(resolveFieldLabel(field, lang, fieldTranslations))}</label>
    ${renderFieldInput(field, L, "", optionValueById, lang, fieldTranslations, combinedEntry)}</div>`).join("\n") : "";

  const activeUsersRes = await env.DB.prepare(
    `SELECT id, username, display_name, part FROM techops_users
      WHERE email_verified_at IS NOT NULL AND role = 'member' AND part IN ('SSD', 'Module')
      ORDER BY display_name`
  ).all();
  const activeUsers = activeUsersRes?.results || [];

  const rows = items.results.map((it) => {
    const status = resolveOptionValue(it.latest_status || "-", lang, itemTranslations, true);
    const statusClass = isIssueStatus(it.latest_status) ? " issue" : isDoneStatus(it.latest_status) ? " done" : "";
    return `
    <tr>
      <td data-label="${escapeHtml(L.colPart)}">${escapeHtml(it.part)}</td>
      <td data-label="${escapeHtml(L.colCategory)}">${escapeHtml(resolveOptionValue(it.category || "-", lang, itemTranslations))}</td>
      <td data-label="${escapeHtml(L.colTitle)}"><a href="/daily-items/${it.id}">${escapeHtml(translatedText(it.title, itemTranslations))}</a></td>
      <td data-label="${escapeHtml(L.colAssignee)}">${escapeHtml(it.owner || "-")}</td>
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
        <div class="row">
          <div><label>${escapeHtml(L.colPart)}</label>
            <select name="part" required>
              <option value="SSD">SSD</option>
              <option value="Module">Module</option>
            </select>
          </div>
          <div><label>${escapeHtml(L.colCategory)}</label><select name="category"><option value=""></option>${categorySelectOptions}</select></div>
        </div>`}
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
    </div>
    
${combinedEntry ? "" : `  <dialog id="create-item-dialog" style="border:1px solid var(--border);border-radius:12px;padding:0;max-width:560px;width:92vw;box-shadow:0 16px 40px rgba(0,0,0,0.25);background:var(--surface);color:var(--text);">
    <style>
      #create-item-dialog::backdrop {
        background: rgba(0, 0, 0, 0.5);
        backdrop-filter: blur(2px);
      }
      #create-item-dialog select, #create-item-dialog input, #create-item-dialog textarea {
        width: 100%;
        padding: 9px 12px;
        border-radius: 8px;
        border: 1px solid var(--border);
        background: var(--surface-2);
        color: var(--text);
        box-sizing: border-box;
        font-size: 14px;
      }
      #create-item-dialog select:focus, #create-item-dialog input:focus, #create-item-dialog textarea:focus {
        border-color: var(--accent);
        outline: none;
        box-shadow: 0 0 0 3px var(--ring);
      }
      #create-item-dialog label {
        font-weight: 600;
        display: block;
        margin-bottom: 5px;
        color: var(--heading);
        font-size: 13px;
      }
    </style>
    <div style="padding:16px 20px;border-bottom:1px solid var(--border);display:flex;justify-content:space-between;align-items:center;background:var(--surface);">
      <h3 style="margin:0;font-size:16px;color:var(--heading);font-weight:700;">✨ ${escapeHtml(lang === "vi" ? "Tạo công việc mới" : "새 일일업무 등록")}</h3>
      <button type="button" onclick="document.getElementById('create-item-dialog').close()" style="background:none;border:none;font-size:20px;cursor:pointer;color:var(--muted);padding:4px 8px;border-radius:6px;line-height:1;" title="Đóng">✕</button>
    </div>
    <form method="post" action="/daily-items/new" style="padding:20px;background:var(--surface);">
      <div style="display:flex;flex-direction:column;gap:14px;">
        ${fixedItemInputs}
        <div>
          <label>${escapeHtml(L.colTitle)} <span style="color:var(--danger)">*</span></label>
          <input name="title" required placeholder="${escapeHtml(lang === "vi" ? "Ví dụ: Đánh giá FW NVMe SSD..." : "업무 제목을 입력하세요")}">
        </div>
        <div>
          <label>${escapeHtml(L.colAssignee)}</label>
          <input value="${escapeHtml(user.display_name)}" readonly aria-readonly="true">
        </div>
        <div>
          <label>${escapeHtml(lang === "vi" ? "Người cùng làm (Phụ)" : "Co-Assignee")}</label>
          <select name="co_owner" id="create-item-co-owner">
            <option value="">-- ${escapeHtml(lang === "vi" ? "Không có" : "None")} --</option>
            ${activeUsers.map(u => `<option value="${escapeHtml(u.display_name)}" data-user-part="${escapeHtml(u.part || "")}">${escapeHtml(u.display_name)}${u.part ? ` (${u.part})` : ""}</option>`).join("")}
          </select>
        </div>
      </div>
      <div style="display:flex;justify-content:flex-end;gap:10px;margin-top:20px;border-top:1px solid var(--border);padding-top:14px;">
        <button type="button" class="secondary" onclick="document.getElementById('create-item-dialog').close()">${escapeHtml(L.cancel)}</button>
        <button type="submit" class="daily-primary">${escapeHtml(lang === "vi" ? "Tạo & Tiếp tục" : L.submit)}</button>
      </div>
    </form>
    <script>
      (function() {
        function syncAssigneesByDept() {
          var dlg = document.getElementById('create-item-dialog');
          if (!dlg) return;
          var deptSel = dlg.querySelector('[name="${deptFieldName}"]') ||
                        dlg.querySelector('[name="part"]') ||
                        dlg.querySelector('[data-classification-level="0"]');
          var coOwnerSel = dlg.querySelector('#create-item-co-owner');

          function filter() {
            var curDept = deptSel ? String(deptSel.value || '').trim() : '';
            if (!coOwnerSel) return;
            var hasSelectedVisible = false;
            Array.prototype.forEach.call(coOwnerSel.options, function(opt) {
              if (!opt.value) return;
              var uPart = String(opt.getAttribute('data-user-part') || '').trim();
              var match = curDept ? (uPart === curDept) : true;
              opt.hidden = !match;
              opt.style.display = match ? '' : 'none';
              if (match && opt.selected) {
                hasSelectedVisible = true;
              }
            });
            if (!hasSelectedVisible && coOwnerSel.selectedOptions[0] && coOwnerSel.selectedOptions[0].hidden) {
              var firstVisible = Array.prototype.find.call(coOwnerSel.options, function(o) { return !o.hidden; });
              coOwnerSel.value = firstVisible ? firstVisible.value : '';
            }
          }

          if (deptSel && !deptSel._hasAssigneeSync) {
            deptSel.addEventListener('change', filter);
            deptSel._hasAssigneeSync = true;
          }
          filter();
        }

        if (document.readyState === 'loading') {
          document.addEventListener('DOMContentLoaded', syncAssigneesByDept);
        } else {
          syncAssigneesByDept();
        }
        window.syncAssigneesByDepartment = syncAssigneesByDept;
      })();
    </script>
  </dialog>`}
    ${CASCADING_SELECT_SCRIPT}${combinedEntry ? dailyClassificationScript() + lotScript(lang) : ""}` }));
}

export async function handleDailyItemCreate(request, env, user) {
  const form = await request.formData();
  const { fields } = await loadDailyFields(env);
  const combinedEntry = hasDailyClassification(fields);
  const classificationValue = (label) => String(form.get(`field_${fields.find((field) => field.label === label)?.id}`) || "").trim();

  const partField = fields.find(f => f.label === "소속부서" || f.label === "Bộ phận" || f.label === "부서" || f.label_vi === "Bộ phận" || f.label_en === "Department" || f.label === "Part");
  const categoryField = fields.find(f => f.field_scope === "item" && (f.label === "분류" || f.label === "Phân loại" || f.label_vi === "Phân loại" || f.label_en === "Category"));

  const formPart = String(form.get("part") || (partField ? form.get(`field_${partField.id}`) : "") || "").trim();
  const formCategory = String(form.get("category") || (categoryField ? form.get(`field_${categoryField.id}`) : "") || "").trim();

  const part = combinedEntry ? classificationValue(DAILY_CLASSIFICATION_FIELDS[0]) : (formPart || "SSD");
  const rawCategory = combinedEntry ? classificationValue(DAILY_CLASSIFICATION_FIELDS[1]) : formCategory;
  const category = combinedEntry ? (rawCategory || null) : (WORK_CATEGORIES.includes(rawCategory) || (categoryField && categoryField.options.some(o => o.value === rawCategory)) ? rawCategory : (rawCategory || null));
  const requestedOwner = String(form.get("owner") || "").trim();
  const validOwnerUser = requestedOwner ? await env.DB.prepare(`SELECT display_name FROM techops_users WHERE display_name = ?`).bind(requestedOwner).first() : null;
  const selectedOwner = validOwnerUser ? validOwnerUser.display_name : String(user.display_name || user.username || "").trim();
  const coOwner = String(form.get("co_owner") || "").trim();
  const validCoUser = coOwner ? await env.DB.prepare(`SELECT display_name FROM techops_users WHERE display_name = ?`).bind(coOwner).first() : null;
  const validCoOwner = validCoUser ? validCoUser.display_name : null;
  const owner = (validCoOwner && validCoOwner !== selectedOwner) ? `${selectedOwner}, ${validCoOwner}` : (selectedOwner || null);
  if (!["SSD", "Module"].includes(part)) return redirect("/daily-reports");

  if (combinedEntry) {
    // 제목은 자유 입력이 아니라 saveDailyUpdate 내부에서 분류·파트넘버로 조합한다.
    return saveDailyUpdate(env, user, form, fields, t(getLang(request)), null, { part, category, owner });
  }
  const title = String(form.get("title") || "").trim();
  if (!title) return redirect("/daily-reports");

  return saveDailyUpdate(env, user, form, fields, t(getLang(request)), null, { part, category, owner, title });
}


export async function pageDailyItemDetail(request, env, user, id) {
  const lang = getLang(request);
  const L = t(lang);
  const item = await env.DB.prepare(`SELECT * FROM tech_daily_item WHERE id = ?`).bind(id).first();
  if (!item) return html(layout({ title: L.notFoundTitle, user, lang, body: `<div class="card">${escapeHtml(L.itemNotFound)}</div>` }), 404);

  const { fields, optionValueById } = await loadDailyFields(env, true);

  const updates = await env.DB.prepare(
    `SELECT du.*, u.display_name FROM tech_daily_update du LEFT JOIN techops_users u ON u.id = du.author_id
      WHERE du.item_id = ? ORDER BY du.report_date DESC, du.id DESC`
  ).bind(id).all();

  const values = updates.results.length ? await env.DB.prepare(
    `SELECT * FROM tech_daily_update_value WHERE update_id IN (${updates.results.map(() => "?").join(",")})`
  ).bind(...updates.results.map((u) => u.id)).all() : { results: [] };
  const valuesByUpdate = {};
  for (const v of values.results) {
    (valuesByUpdate[v.update_id] ||= {})[v.field_id] = v;
  }
  const fieldById = Object.fromEntries(fields.map((f) => [f.id, f]));
  const detailTranslations = await buildDisplayTranslationMap(env, [
    item.title,
    ...fields.filter((field) => !((lang === "en" && field.label_en) || (lang === "vi" && field.label_vi))).map((field) => field.label),
    ...fields.flatMap((field) => field.options.map((option) => option.value)),
    ...values.results.filter((row) => {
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
      if (opt) {
        if (lang === "vi" && opt.value_vi) return opt.value_vi;
        if (lang === "en" && opt.value_en) return opt.value_en;
      }
      return resolveOptionValue(row.value, lang, detailTranslations, field?.label === "상태");
    }
    return resolveValueText(row, lang, detailTranslations);
  };

  const updateRows = updates.results.map((u) => {
    const vals = valuesByUpdate[u.id] || {};
    const lines = Object.entries(vals)
      .map(([fieldId, row]) => [fieldId, displayValue(row)])
      .filter(([, v]) => v)
      .map(([fieldId, v]) => `<div class="muted">${escapeHtml(fieldById[fieldId] ? resolveFieldLabel(fieldById[fieldId], lang, detailTranslations) : "-")}: ${escapeHtml(v).replace(/\n/g, "<br>")}</div>`)
      .join("");
    return `
    <div class="daily-history-entry">
      <div class="daily-history-meta">📅 ${escapeHtml(u.report_date)} ${u.created_at ? `<span class="muted" style="font-size:12px;">(${u.created_at.slice(11, 16)})</span>` : ""} · <strong>${escapeHtml(lang === "vi" ? "Người nhập" : "Reporter")}:</strong> ${escapeHtml(u.display_name || L.unknown)}</div>
      <div class="daily-history-lines">${lines}</div>
      ${user.role === "admin" ? `<form method="post" action="/daily-items/${item.id}/updates/${u.id}/delete" data-confirm="${escapeHtml(L.deleteDailyUpdateConfirm)}" onsubmit="return confirm(this.dataset.confirm);">
        <button type="submit" class="danger small">${escapeHtml(L.deleteDailyUpdateBtn)}</button>
      </form>` : ""}
    </div>`;
  }).join("");

  const combinedEntry = hasDailyClassification(fields);
  const today = new Date().toISOString().slice(0, 10);
  const fieldInputs = activeDailyFields(fields).filter(f => f.field_scope !== "item").map((f) => `
        <div><label>${escapeHtml(resolveFieldLabel(f, lang, detailTranslations))}</label>
        ${renderFieldInput(f, L, "", optionValueById, lang, detailTranslations, combinedEntry)}</div>`).join("\n");
  const itemTitle = translatedText(item.title, detailTranslations);

  return html(layout({
    title: `${item.part} · ${itemTitle}`, user, lang, activeNav: "daily", mainClass: "daily-work-page", body: `
    <p class="daily-back"><a href="/daily-reports">← ${escapeHtml(lang === "vi" ? "Quay lại Báo cáo" : L.backToList)}</a></p>
    <div class="card daily-item-head${item.closed_at ? " is-closed" : ""}">
      <div class="daily-item-title">
        <h2>${escapeHtml(item.part)} · ${escapeHtml(itemTitle)}</h2>
        <p class="muted">${escapeHtml(resolveOptionValue(item.category || "-", lang, detailTranslations))} · ${escapeHtml(L.colAssignee)}: ${escapeHtml(item.owner || "-")}</p>
        ${item.closed_at ? `<p class="muted daily-closed-note">${escapeHtml(L.itemClosedNotice)}</p>` : ""}
      </div>
      <div class="daily-item-actions">
        <form method="post" action="/daily-items/${item.id}/close">
          <button type="submit" class="secondary">${escapeHtml(item.closed_at ? L.reopenItemBtn : L.closeItemBtn)}</button>
        </form>
        ${user.role === "admin" ? `<form method="post" action="/daily-items/${item.id}/delete" data-confirm="${escapeHtml(L.deleteDailyItemConfirm)}" onsubmit="return confirm(this.dataset.confirm);">
          <button type="submit" class="danger small">${escapeHtml(L.deleteDailyItemBtn)}</button>
        </form>` : ""}
      </div>
    </div>
    <div class="card daily-part">
      <div class="daily-part-head"><h3>${escapeHtml(L.addUpdateHeading)}</h3></div>
      <p class="muted">${escapeHtml(L.inputTranslationNotice)}</p>
      <form method="post" action="/daily-items/${item.id}/updates" class="daily-form">
        <div class="field-grid">
          <div><label>${escapeHtml(L.filterDate)}</label>
          <input type="date" name="report_date" value="${today}" ${user.role === "admin" ? "" : "readonly"} required>
          ${user.role === "admin" ? "" : `<p class="muted" style="font-size:12px;margin:3px 0 0;">🕒 ${escapeHtml(lang === "vi" ? "Ghi nhận tự động theo thời gian thực" : "실제 시간에 맞춰 자동 기록")}</p>`}</div>
          ${fieldInputs}
        </div>
        <div class="daily-form-actions"><button type="submit">${escapeHtml(L.submit)}</button></div>
      </form>
    </div>
    <div class="card daily-part">
      <div class="daily-part-head"><h3>${escapeHtml(L.updateHistoryHeading)}</h3><span class="daily-count">${updates.results.length}</span></div>
      ${updateRows || `<p class="muted">${escapeHtml(L.noUpdates)}</p>`}
    </div>
    ${CASCADING_SELECT_SCRIPT}
    ${combinedEntry ? dailyClassificationScript() : ""}${lotScript(lang)}` }));
}

export async function handleDailyItemAddUpdate(request, env, user, id) {
  const lang = getLang(request);
  const L = t(lang);
  const item = await env.DB.prepare(`SELECT id FROM tech_daily_item WHERE id = ?`).bind(id).first();
  if (!item) return redirect("/daily-items");

  const form = await request.formData();
  const { fields } = await loadDailyFields(env);
  return saveDailyUpdate(env, user, form, fields, L, id);
}

async function saveDailyUpdate(env, user, form, fields, L, id, newItem = null) {
  const lotField = fields.find(f => f.label === "LOTID");
  if (lotField) {
    try { form.set(`field_${lotField.id}`, normalizeLotIds(form.get(`field_${lotField.id}`) || "")); }
    catch { return plainText("LOTID: maximum 50 lines / 120 characters per ID", 400); }
  }
  const requestedDate = String(form.get("report_date") || "").trim();
  const reportDate = (user.role === "admin" && requestedDate) ? requestedDate : businessDateString();
  if (!isValidIsoDate(reportDate)) return plainText(L.invalidReportDate, 400);
  const classificationFields = DAILY_CLASSIFICATION_FIELDS.map((label) => fields.find((candidate) => candidate.label === label));
  const submittedClassification = classificationFields.map((field) => {
    return field ? String(form.get(`field_${field.id}`) || "").trim() : "";
  });
  if (classificationFields.every(Boolean) && !isValidClassification(submittedClassification)) {
    return plainText("일일보고 분류 조합이 설정 기준과 일치하지 않습니다.", 400);
  }
  const combinedEntry = hasDailyClassification(fields);
  if (newItem && combinedEntry) {
    const fieldValue = (label) => {
      const field = fields.find((candidate) => candidate.label === label);
      return field ? String(form.get(`field_${field.id}`) || "").trim() : "";
    };
    const [dept, workCategory, , midClass, subClass] = submittedClassification;
    const deptLabel = dept === "Module" ? "MDL" : dept;
    const classificationLabel = [subClass, midClass, workCategory].filter(Boolean).join(" ");
    const additionalInput = fieldValue("추가입력");
    const productMatch = await describePartNumberMatches(env, fieldValue("파트넘버"));
    const titleSegments = [deptLabel, classificationLabel, additionalInput, productMatch].filter(Boolean);
    newItem = { ...newItem, title: titleSegments.map((segment) => `[${segment}]`).join(" ") };
  }
  const entries = fields
    .map((f) => {
      const value = String(form.get(`field_${f.id}`) || "").trim();
      const validValue = f.input_type !== "select" || !value || f.options.some((option) => option.value === value)
        ? value
        : "";
      return { field: f, value: validValue };
    })
    .filter((e) => e.value);

  if (entries.length) {
    await warmTranslationCache(env, entries
      .filter((entry) => entry.field.input_type === "select" && !(entry.field.label === "상태" && normalizeDailyStatusCode(entry.value)))
      .map((entry) => entry.value));
    // 식별값·숫자는 원문 보존. 자유 텍스트는 D1 캐시와 요청 내 Promise를 재사용한다.
    const translations = new Map();
    const resolved = await Promise.all(entries.map(async (e) => {
      if (isIdentifierField(e.field)) return { fieldId: e.field.id, ko: e.value, en: e.value, vi: e.value };
      if (e.field.input_type === "select" || !/\p{L}/u.test(e.value)) {
        const statusCode = e.field.label === "상태" ? normalizeDailyStatusCode(e.value) : null;
        const storedValue = statusCode || e.value;
        const standard = statusCode ? DAILY_STATUS_LABELS[statusCode] : STANDARD_OPTION_LABELS[e.value];
        return {
          fieldId: e.field.id,
          ko: storedValue,
          en: statusCode ? storedValue : (standard?.en || e.value),
          vi: statusCode ? storedValue : (standard?.vi || e.value),
        };
      }
      if (!translations.has(e.value)) translations.set(e.value, resolveTrilingualText(env, e.value));
      const tri = await translations.get(e.value);
      return { fieldId: e.field.id, ko: tri.ko || e.value, en: tri.en, vi: tri.vi };
    }));

    const statements = [];
    if (newItem) {
      await warmTranslationCache(env, [newItem.title]);
      statements.push(env.DB.prepare(
        `INSERT INTO tech_daily_item (part, category, title, owner, created_by) VALUES (?, ?, ?, ?, ?)`
      ).bind(newItem.part, newItem.category, newItem.title, newItem.owner, user.id));
    }
    statements.push(newItem
      ? env.DB.prepare(`INSERT INTO tech_daily_update (item_id, report_date, author_id) VALUES ((SELECT MAX(id) FROM tech_daily_item), ?, ?)`).bind(reportDate, user.id)
      : env.DB.prepare(`INSERT INTO tech_daily_update (item_id, report_date, author_id) VALUES (?, ?, ?)`).bind(id, reportDate, user.id));
    // Both IDs are AUTOINCREMENT. Within this single D1 transaction, MAX(id)
    // identifies the just-inserted parent; other requests cannot interleave writes.
    // Unlike last_insert_rowid(), the update ID remains stable after value inserts.
    statements.push(...resolved.map((r) => env.DB.prepare(
      `INSERT INTO tech_daily_update_value (update_id, field_id, value, value_en, value_vi)
       VALUES ((SELECT MAX(id) FROM tech_daily_update), ?, ?, ?, ?)`
    ).bind(r.fieldId, r.ko, r.en, r.vi)));
    const results = await env.DB.batch(statements);
    if (newItem) id = results[0].meta.last_row_id;
  } else if (newItem) {
    await warmTranslationCache(env, [newItem.title]);
    const res = await env.DB.prepare(
      `INSERT INTO tech_daily_item (part, category, title, owner, created_by) VALUES (?, ?, ?, ?, ?)`
    ).bind(newItem.part, newItem.category, newItem.title, newItem.owner, user.id).run();
    id = res.meta.last_row_id;
  }

  return redirect(`/daily-items/${id}`);
}

export async function handleDailyItemDelete(request, env, user, id, updateId = null) {
  const lang = getLang(request);
  if (user.role !== "admin") return forbiddenResponse(user, lang, t(lang));
  // Foreign-key cascades remove the dependent values atomically with their parent.
  if (updateId !== null) {
    await env.DB.prepare(`DELETE FROM tech_daily_update WHERE id = ? AND item_id = ?`).bind(updateId, id).run();
    return redirect(`/daily-items/${id}`);
  }
  await env.DB.prepare(`DELETE FROM tech_daily_item WHERE id = ?`).bind(id).run();
  return redirect("/daily-items");
}

export async function handleDailyItemClose(request, env, user, id) {
  const item = await env.DB.prepare(`SELECT closed_at FROM tech_daily_item WHERE id = ?`).bind(id).first();
  if (!item) return redirect("/daily-items");

  const nextClosedAt = item.closed_at ? null : new Date().toISOString().replace("Z", "");
  await env.DB.prepare(`UPDATE tech_daily_item SET closed_at = ? WHERE id = ?`).bind(nextClosedAt, id).run();

  return redirect(`/daily-items/${id}`);
}

// #endregion
