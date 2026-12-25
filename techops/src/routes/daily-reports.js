import { ownerSql } from "./operations.js";
import {
  escapeHtml, html, redirect, isValidIsoDate, businessDateString, addDays,
} from "../utils/helpers.js";
import {
  layout, dailyWorkSubtabs,
} from "../views/layout.js";
import {
  getLang, t, WORK_CATEGORIES,
} from "../i18n/index.js";
import {
  buildDisplayTranslationMap, translateText, warmTranslationCache, translatedText,
} from "../modules/translation/translation-service.js";
import { normalizeLotIds, lotScript } from "../modules/lot/lot-info.js";
import {
  loadDailyFields, activeDailyFields, hasDailyClassification, resolveOptionValue, resolveFieldLabel,
} from "./daily-fields.js";
import {
  attachFieldValues, getUpdateFieldMap, getUpdateRawFieldMap, firstDailyValue,
  dailyGoodDefectValues, isIssueStatus, isDoneStatus, dailyAttentionItems, renderFieldInput, dailyClassificationScript, CASCADING_SELECT_SCRIPT,
} from "../modules/daily/daily-helpers.js";

export const STALE_THRESHOLD_DAYS = 3;

import {rollWork} from "../modules/evaluation-work.js";
export async function pageDailyReports(request, env, user) {
  if(env.LAN_MODE && env.DB.atomicResponse) await rollWork(env.DB);
  const lang = getLang(request, user);
  const L = t(lang);
  const U = L.dailyUi;
  const url = new URL(request.url);

  const dateRows = await env.DB.prepare(
    `SELECT report_date FROM tech_daily_report
     UNION SELECT report_date FROM tech_daily_update
     ORDER BY report_date DESC`
  ).all();
  const dates = dateRows.results.map((r) => r.report_date);
  const requestedDate = url.searchParams.get("date") || "";
  const yesterday = addDays(businessDateString(), -1);
  const selectedDate = dates.includes(requestedDate)
    ? requestedDate
    : dates.includes(yesterday)
      ? yesterday
      : (dates[0] || "");
  const requestedPart = url.searchParams.get("part") || "all";
  const selectedPart = ["SSD", "Module"].includes(requestedPart) ? requestedPart : (!url.searchParams.has("part") && ["SSD","Module"].includes(user.part) ? user.part : "all");
  const loadLiveUpdatesForDate = async (date) => {
    if (!date) return [];
    const sql = selectedPart === "all"
      ? `SELECT u.id, u.report_date, u.created_at, u.author_id, i.id AS item_id, i.part, i.category, i.title, ${ownerSql} AS owner, i.owner_user_id, i.co_owner_user_id,
                u_author.display_name AS author_name
           FROM tech_daily_update u
           JOIN tech_daily_item i ON i.id = u.item_id
           LEFT JOIN techops_users u_author ON u_author.id = u.author_id
          WHERE u.id IN (
            SELECT MAX(u2.id) FROM tech_daily_update u2 WHERE u2.report_date = ? GROUP BY u2.item_id
          ) ORDER BY i.part, i.category, i.title`
      : `SELECT u.id, u.report_date, u.created_at, u.author_id, i.id AS item_id, i.part, i.category, i.title, ${ownerSql} AS owner, i.owner_user_id, i.co_owner_user_id,
                u_author.display_name AS author_name
           FROM tech_daily_update u
           JOIN tech_daily_item i ON i.id = u.item_id
           LEFT JOIN techops_users u_author ON u_author.id = u.author_id
          WHERE u.id IN (
            SELECT MAX(u2.id) FROM tech_daily_update u2 JOIN tech_daily_item i2 ON i2.id = u2.item_id WHERE u2.report_date = ? AND i2.part = ? GROUP BY u2.item_id
          ) ORDER BY i.category, i.title`;
    const params = selectedPart === "all" ? [date] : [date, selectedPart];
    const result = await env.DB.prepare(sql).bind(...params).all();
    return result.results.length ? attachFieldValues(env, lang, result.results) : [];
  };

  // 과거 엑셀 아카이브(tech_daily_report, 고정 컬럼)와 새로 입력되는 항목/업데이트
  // (tech_daily_item + tech_daily_update, 필드가 관리자 설정에 따라 자유롭게 바뀜)는
  // 컬럼 모양이 서로 다를 수 있어 UNION 하지 않고 두 섹션으로 나눠 보여준다.
  const reportsQuery = !selectedDate
    ? Promise.resolve({ results: [] })
    : selectedPart === "all"
      ? env.DB.prepare(
          `SELECT * FROM tech_daily_report WHERE report_date = ? ORDER BY part, category, title`
        ).bind(selectedDate).all()
      : env.DB.prepare(
          `SELECT * FROM tech_daily_report WHERE report_date = ? AND part = ? ORDER BY category, title`
        ).bind(selectedDate, selectedPart).all();

  // 정체 항목(활성 상태인데 STALE_THRESHOLD_DAYS일 넘게 업데이트가 없는 항목)은 선택한
  // 날짜와 무관하게 "지금" 기준으로 계산하되 선택한 파트에 맞춰 표시한다.
  const openItemsQuery = env.DB.prepare(
    `SELECT i.id, i.part, i.category, i.title, ${ownerSql} AS owner, i.owner_user_id, i.co_owner_user_id,
        (SELECT MAX(u.report_date) FROM tech_daily_update u WHERE u.item_id = i.id) AS latest_date,
        (SELECT v.value FROM tech_daily_update u JOIN tech_daily_update_value v ON v.update_id = u.id
           JOIN tech_daily_field f ON f.id = v.field_id AND f.field_code = 'status'
          WHERE u.item_id = i.id ORDER BY u.report_date DESC, u.id DESC LIMIT 1) AS latest_status
       FROM tech_daily_item i WHERE i.closed_at IS NULL`
  ).all();

  const activeUsersQuery = env.DB.prepare(
    `SELECT id, username, display_name, part FROM techops_users
      WHERE email_verified_at IS NOT NULL AND blocked_at IS NULL AND role = 'member' AND part IN ('SSD', 'Module')
      ORDER BY display_name`
  ).all();

  const { fields: allFields, optionValueById } = await loadDailyFields(env);
  const [reports, liveUpdates, openItems, activeUsersRes] = await Promise.all([
    reportsQuery,
    loadLiveUpdatesForDate(selectedDate),
    openItemsQuery,
    activeUsersQuery,
  ]);
  const activeUsers = activeUsersRes?.results || [];

  const mine = url.searchParams.get("mine")==="1";
  const assigned = row => row.owner_user_id===user.id || row.co_owner_user_id===user.id;
  if (mine) {
    reports.results = [];
    openItems.results = openItems.results.filter(assigned);
    liveUpdates.splice(0,liveUpdates.length,...liveUpdates.filter(assigned));
  }
  const actions = dailyAttentionItems(liveUpdates);

  const dateOptions = dates.map((d) =>
    `<option value="${escapeHtml(d)}" ${d === selectedDate ? "selected" : ""}>${escapeHtml(d)}</option>`
  ).join("");

  const todayStr = businessDateString();
  const scopedOpenItems = openItems.results
    .filter((item) => !isDoneStatus(item.latest_status))
    .filter((item) => selectedPart === "all" || item.part === selectedPart);
  const reportTextTranslations = await buildDisplayTranslationMap(env, [
    ...liveUpdates.map((update) => update.title),
    ...scopedOpenItems.map((item) => item.title),
    ...reports.results.flatMap((report) => [
      report.category,
      report.title,
      report.content,
      report.progress_note,
      report.status,
      report.remark,
    ]),
  ], lang);
  const todayMs = new Date(todayStr).getTime();
  const staleItems = scopedOpenItems.filter((it) => {
    if (!it.latest_date) return true;
    const days = Math.floor((todayMs - new Date(it.latest_date).getTime()) / 86400000);
    return days >= STALE_THRESHOLD_DAYS;
  });
  const reportedIds = new Set(liveUpdates.map((update) => Number(update.item_id)));
  const unreportedItems = selectedDate
    ? scopedOpenItems.filter((item) => !reportedIds.has(Number(item.id)))
    : [];

  let rolloverUpdates = [];
  if (selectedDate === todayStr && unreportedItems.length) {
    const unrepIds = unreportedItems.map((it) => it.id);

    const rolloverSql = `SELECT u.id, u.report_date, u.created_at, u.author_id, i.id AS item_id, i.part, i.category, i.title, ${ownerSql} AS owner, i.owner_user_id, i.co_owner_user_id,
                u_author.display_name AS author_name
          FROM tech_daily_update u
          JOIN tech_daily_item i ON i.id = u.item_id
          LEFT JOIN techops_users u_author ON u_author.id = u.author_id
         WHERE u.id IN (
           SELECT (SELECT u2.id FROM tech_daily_update u2 WHERE u2.item_id=source.id AND u2.report_date<=?
              ORDER BY u2.report_date DESC,u2.id DESC LIMIT 1)
           FROM tech_daily_item source WHERE source.id IN (SELECT value FROM json_each(?))
         ) ORDER BY i.part, i.category, i.title`;
    const rolloverRes = await env.DB.prepare(rolloverSql).bind(todayStr,JSON.stringify(unrepIds)).all();
    if (rolloverRes.results.length) {
      const attached = await attachFieldValues(env, lang, rolloverRes.results);
      rolloverUpdates = attached
        .map((u) => ({ ...u, isUnreportedToday: true }))
        .filter((u) => {
          const rawFields = getUpdateRawFieldMap(u);
          const fields = getUpdateFieldMap(u);
          const rawStatus = firstDailyValue(rawFields, "status") || u.rawStatusValue || "";
          const status = firstDailyValue(fields, "status") || u.statusValue || rawStatus;
          return !isDoneStatus(rawStatus || status);
        });
    }
  }
  const detailCell = (text) => text
    ? `<details><summary>${escapeHtml(L.viewDetail)}</summary><pre style="white-space:pre-wrap;font-family:inherit;margin:6px 0 0;">${escapeHtml(text)}</pre></details>`
    : "-";

  // 과거 아카이브와 신규 입력 둘 다 part 로 그룹핑해서, 파트마다 "제목/상태/담당자"
  // 한눈에 보는 요약표 + 상세 카드/표를 이어붙인다 — 작성자마다 필드 구성이 달라도
  // 항상 같은 모양으로 보이게 해서 임원 보고용으로 그대로 쓸 수 있게 하는 게 목적.
  const renderPartSection = (part) => {
    const liveToday = liveUpdates.filter((u) => u.part === part);
    const rollover = (selectedDate === todayStr) ? rolloverUpdates.filter((u) => u.part === part) : [];
    const seenItems = new Set();
    const live = [];
    for (const item of [...liveToday, ...rollover]) {
      if (!seenItems.has(item.item_id)) {
        seenItems.add(item.item_id);
        live.push(item);
      }
    }
    const archive = reports.results.filter((r) => r.part === part);
    if (!live.length && !archive.length) return "";

    const overview = live.map((u) => {
      const fields = getUpdateFieldMap(u);
      const raw = getUpdateRawFieldMap(u);
      const status = firstDailyValue(fields, "status") || u.statusValue || "-";
      const rawStatus = firstDailyValue(raw, "status") || u.rawStatusValue || status;
      const position = key => allFields.find(f => f.field_code === key)?.card_position || "body";
      const work = position("work_details") === "body" && fields.work_details;
      const issue = position("issue_action") === "body" && fields.issue_action;
      const product = position("product") === "body" && fields.product;

      const statusClass = isIssueStatus(rawStatus) ? "issue" : isDoneStatus(rawStatus) ? "done" : "";

      // Group fields by card position
      const badges = [];
      const highlights = [];
      const details = [];
      for (const fv of (u.fieldValues || [])) {
        const fieldMeta = allFields.find(f => f.id == fv.fieldId || f.field_code === fv.key);
        const pos = fieldMeta?.card_position || "body";
        if (fv.key === "status" && !u.isUnreportedToday) continue;
        if (pos === "body" && (["product","work_details","issue_action"].includes(fv.key) ||
          (["category","work_category"].includes(fv.key) && fv.rawValue === u.category))) continue;
        if (pos === "badge") {
          badges.push(`<span class="status-pill" style="background:var(--accent-soft);color:var(--accent-soft-text);border:1px solid var(--border);padding:2px 8px;font-size:12px;">${escapeHtml(fv.label)}: <strong>${escapeHtml(fv.value)}</strong></span>`);
        } else if (pos === "highlight") {
          highlights.push(`<div style="font-size:14px;font-weight:600;color:var(--accent);margin:4px 0;">${escapeHtml(fv.label)}: ${escapeHtml(fv.value)}</div>`);
        } else {
          details.push(fv);
        }
      }

      return `<article class="daily-overview${statusClass ? ` is-${statusClass}` : ""} no-print">
        <div class="daily-overview-head">
          <div class="daily-overview-title">
            <div class="muted">${escapeHtml(resolveOptionValue(u.category || "-", lang, reportTextTranslations))}${product ? ` · ${escapeHtml(product)}` : ""}</div>
            <h4><a href="/daily-items/${u.item_id}">${escapeHtml(translatedText(u.title, reportTextTranslations))}</a></h4>
          </div>
          <div class="daily-overview-meta">
            ${u.isUnreportedToday ? `<span class="status-pill" style="background:#fff3cd;color:#856404;border:1px solid #ffeeba;">⚠️ ${escapeHtml(L.uiMissingToday)}</span>` : `<span class="status-pill ${statusClass}">${escapeHtml(status)}</span>`}
            <span class="muted">${escapeHtml(L.colAssignee)} · <strong>${escapeHtml(u.owner || "-")}</strong></span>
            ${u.author_name && u.author_name !== u.owner ? `<span class="muted" style="font-size:12px;margin-left:4px;" title="${escapeHtml(L.uiSubmittedBy)}">(${escapeHtml(L.uiReporter)}: <strong>${escapeHtml(u.author_name)}</strong>)</span>` : ""}
            <span class="muted" style="font-size:12px;">🕒 ${escapeHtml(u.report_date)}${u.created_at ? ` (${u.created_at.slice(11, 16)})` : ""}</span>
          </div>
        </div>
        ${badges.length ? `<div style="display:flex;gap:6px;flex-wrap:wrap;margin:6px 0;">${badges.join("")}</div>` : ""}
        ${highlights.join("")}
        ${work ? `<p class="daily-content">${escapeHtml(work)}</p>` : ""}
        ${issue ? `<p class="daily-content daily-issue"><strong>${escapeHtml(L.colIssueAction)}</strong> · ${escapeHtml(issue)}</p>` : ""}
        ${details.length ? `<details class="daily-field-details"><summary>${escapeHtml(U.details)}</summary><dl>${details.map(f => `<div><dt>${escapeHtml(f.label)}</dt><dd>${escapeHtml(f.value)}</dd></div>`).join("")}</dl></details>` : ""}
      </article>`;
    }).join("");

    const summaryRows = live.map((u) => {
      const fields = getUpdateFieldMap(u);
      const rawFields = getUpdateRawFieldMap(u);
      const status = firstDailyValue(fields, "status") || u.statusValue || "-";
      const rawStatus = firstDailyValue(rawFields, "status") || u.rawStatusValue || status;
      const progress = firstDailyValue(fields, "progress");
      const issueAction = firstDailyValue(fields, "issue_action");
      const quantities = dailyGoodDefectValues(fields);
      const statusClass = isIssueStatus(rawStatus) ? "issue" : isDoneStatus(rawStatus) ? "done" : "";
      return `
      <tr>
        <td data-label="${escapeHtml(L.colCategory)}">${escapeHtml(resolveOptionValue(u.category || firstDailyValue(fields, "work_category") || "-", lang, reportTextTranslations))}</td>
        <td data-label="${escapeHtml(L.colProduct)}">${escapeHtml(firstDailyValue(fields, "product") || "-")}</td>
        <td data-label="${escapeHtml(L.colTitle)}"><a href="/daily-items/${u.item_id}">${escapeHtml(translatedText(u.title, reportTextTranslations))}</a></td>
        <td data-label="${escapeHtml(L.colProcess)}">${escapeHtml(firstDailyValue(fields, "process") || "-")}</td>
        <td data-label="${escapeHtml(L.colPartNumber)}">${escapeHtml(firstDailyValue(fields, "part_number") || "-")}</td>
        <td data-label="${escapeHtml(L.colLotNumber)}">${escapeHtml(firstDailyValue(fields, "lot_id", "lot_number") || "-")}</td>
        <td data-label="${escapeHtml(L.colQuantity)}">${escapeHtml(firstDailyValue(fields, "quantity") || "-")}</td>
        <td data-label="${escapeHtml(L.colGoodQuantity)}">${escapeHtml(quantities.good || "-")}</td>
        <td data-label="${escapeHtml(L.colDefectQuantity)}">${escapeHtml(quantities.defect || "-")}</td>
        <td data-label="${escapeHtml(L.colYield)}">${escapeHtml(firstDailyValue(fields, "yield_rate") || "-")}</td>
        <td data-label="${escapeHtml(L.colStatus)}"><span class="status-pill ${statusClass}">${escapeHtml(status)}</span>${progress ? `<div class="muted">${escapeHtml(progress)}</div>` : ""}</td>
        <td data-label="${escapeHtml(L.colIssueAction)}">${detailCell(issueAction || firstDailyValue(fields, "remark"))}</td>
        <td data-label="${escapeHtml(L.colAssignee)}">${escapeHtml(u.owner || "-")}</td>
      </tr>`;
    }).join("");

    const archiveRows = archive.map((r) => `
      <tr>
        <td data-label="${escapeHtml(L.colCategory)}">${escapeHtml(translatedText(r.category, reportTextTranslations) || "-")}</td>
        <td data-label="${escapeHtml(L.colTitle)}">${escapeHtml(translatedText(r.title, reportTextTranslations) || "-")}</td>
        <td data-label="${escapeHtml(L.colContent)}">${detailCell(translatedText(r.content, reportTextTranslations))}</td>
        <td data-label="${escapeHtml(L.colProgress)}">${detailCell(translatedText(r.progress_note, reportTextTranslations))}</td>
        <td data-label="${escapeHtml(L.colStatus)}">${escapeHtml(translatedText(r.status, reportTextTranslations) || "-")}</td>
        <td data-label="${escapeHtml(L.colAssignee)}">${escapeHtml(r.owner || "-")}</td>
        <td data-label="${escapeHtml(L.colRemark)}">${escapeHtml(translatedText(r.remark, reportTextTranslations) || "-")}</td>
      </tr>`).join("");

    return `
    <div class="card daily-part">
      <div class="daily-part-head"><h3>${escapeHtml(part)}</h3><span class="daily-count">${live.length + archive.length}</span></div>
      ${live.length ? `
      ${overview}
      <details class="daily-technical"><summary class="no-print">${escapeHtml(U.technical)}</summary>
      <div class="report-table-wrap" style="margin-bottom:14px;">
        <table class="report-table live-report-table">
          <thead><tr>
            <th>${escapeHtml(L.colCategory)}</th><th>${escapeHtml(L.colProduct)}</th><th>${escapeHtml(L.colTitle)}</th>
            <th>${escapeHtml(L.colProcess)}</th><th>${escapeHtml(L.colPartNumber)}</th><th>${escapeHtml(L.colLotNumber)}</th>
            <th>${escapeHtml(L.colQuantity)}</th><th>${escapeHtml(L.colGoodQuantity)}</th><th>${escapeHtml(L.colDefectQuantity)}</th>
            <th>${escapeHtml(L.colYield)}</th><th>${escapeHtml(L.colStatus)}</th><th>${escapeHtml(L.colIssueAction)}</th><th>${escapeHtml(L.colAssignee)}</th>
          </tr></thead>
          <tbody>${summaryRows}</tbody>
        </table>
      </div></details>` : ""}
      ${archive.length ? `
      <div class="report-table-wrap" style="margin-top:${live.length ? "14px" : "0"};">
        <table class="report-table archive-report-table">
          <thead><tr>
            <th>${escapeHtml(L.colCategory)}</th><th>${escapeHtml(L.colTitle)}</th><th>${escapeHtml(L.colContent)}</th>
            <th>${escapeHtml(L.colProgress)}</th><th>${escapeHtml(L.colStatus)}</th><th>${escapeHtml(L.colAssignee)}</th><th>${escapeHtml(L.colRemark)}</th>
          </tr></thead>
          <tbody>${archiveRows}</tbody>
        </table>
      </div>` : ""}
    </div>`;
  };

  const partsToShow = selectedPart === "all" ? ["SSD", "Module"] : [selectedPart];
  const sections = partsToShow.map(renderPartSection).join("");
  const totalCount = reports.results.length + liveUpdates.length;
  const actionRows = actions.map((action) => `
    <tr>
      <td>${escapeHtml(action.part)}</td>
      <td><a href="/daily-items/${action.item_id}">${escapeHtml(translatedText(action.title, reportTextTranslations))}</a></td>
      <td><span class="status-pill issue">${escapeHtml(action.status || "-")}</span></td>
      <td>${escapeHtml(action.issueAction || "-").replace(/\n/g, "<br>")}</td>
      <td>${escapeHtml(action.owner || "-")}</td>
    </tr>`).join("");
  const unreportedRows = unreportedItems.map((item) => `
    <tr>
      <td>${escapeHtml(item.part)}</td><td>${escapeHtml(resolveOptionValue(item.category || "-", lang, reportTextTranslations))}</td>
      <td><a href="/daily-items/${item.id}">${escapeHtml(translatedText(item.title, reportTextTranslations))}</a></td><td>${escapeHtml(item.owner || "-")}</td>
      <td>${escapeHtml(item.latest_date || "-")}</td>
    </tr>`).join("");

  const partField = allFields.find(f => f.field_code === "department");
  const deptFieldName = partField ? `field_${partField.id}` : "part";

  const useFullForm = hasDailyClassification(allFields);
  const fixedFields = useFullForm ? allFields : allFields.filter(f => f.field_scope === "item");
  const fixedInputs = fixedFields.map(f => `
    <div>
      <label style="font-weight:600;display:block;margin-bottom:4px;">${escapeHtml(resolveFieldLabel(f, lang, reportTextTranslations))}${f.is_required ? ' <span style="color:var(--danger)">*</span>' : ''}</label>
      ${renderFieldInput(f, L, "", optionValueById, lang, reportTextTranslations, useFullForm)}
    </div>
  `).join("");

  const modalHtml = `
  <dialog id="create-item-dialog" style="border:1px solid var(--border);border-radius:12px;padding:0;max-width:560px;width:92vw;box-shadow:0 16px 40px rgba(0,0,0,0.25);background:var(--surface);color:var(--text);">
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
      <h3 style="margin:0;font-size:16px;color:var(--heading);font-weight:700;">✨ ${escapeHtml(L.uiCreateTask)}</h3>
      <button type="button" onclick="document.getElementById('create-item-dialog').close()" style="background:none;border:none;font-size:20px;cursor:pointer;color:var(--muted);padding:4px 8px;border-radius:6px;line-height:1;" title="${escapeHtml(L.uiClose)}">✕</button>
    </div>
    <form method="post" action="/daily-items/new" style="padding:20px;background:var(--surface);">
      <div style="display:flex;flex-direction:column;gap:14px;">
        ${fixedInputs}
        ${useFullForm ? `<label>${escapeHtml(L.filterDate)}<input type="date" name="report_date" value="${businessDateString()}" ${user.role === "admin" ? "" : "readonly"} required></label>` : `<div>
          <label>${escapeHtml(L.colTitle)} <span style="color:var(--danger)">*</span></label>
          <input name="title" required placeholder="${escapeHtml(L.uiTaskExample)}">
        </div>`}
        <div style="display:grid;grid-template-columns:1fr 1fr;gap:12px;">
          <div>
            <label>${escapeHtml(L.colAssignee)} <span style="color:var(--danger)">*</span></label>
            <select name="owner_user_id" id="create-item-owner">
              <option value="${user.id}">${escapeHtml(user.display_name)} (${escapeHtml(user.username)})</option>
              ${activeUsers.filter(u => u.id !== user.id).map(u => `<option value="${u.id}" data-user-part="${escapeHtml(u.part)}">${escapeHtml(u.display_name)} (${escapeHtml(u.username)})</option>`).join("")}
            </select>
          </div>
          <div>
            <label>${escapeHtml(L.uiCoOwner)}</label>
            <select name="co_owner_user_id" id="create-item-co-owner">
              <option value="">-- ${escapeHtml(L.uiNone)} --</option>
              ${activeUsers.map(u => `<option value="${u.id}" data-user-part="${escapeHtml(u.part || "")}">${escapeHtml(u.display_name)} (${escapeHtml(u.username)})</option>`).join("")}
            </select>
          </div>
        </div>
      </div>
      <div style="display:flex;justify-content:flex-end;gap:10px;margin-top:20px;border-top:1px solid var(--border);padding-top:14px;">
        <button type="button" class="secondary" onclick="document.getElementById('create-item-dialog').close()">${escapeHtml(L.cancel)}</button>
        <button type="submit" class="daily-primary">${escapeHtml(L.uiContinue)}</button>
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
          var ownerSel = dlg.querySelector('#create-item-owner');
          var coOwnerSel = dlg.querySelector('#create-item-co-owner');

          function filter() {
            var curDept = deptSel ? String(deptSel.value || '').trim() : '';
            [ownerSel, coOwnerSel].forEach(function(sel) {
              if (!sel) return;
              var hasSelectedVisible = false;
              Array.prototype.forEach.call(sel.options, function(opt) {
                if (!opt.value) return;
                var uPart = String(opt.getAttribute('data-user-part') || '').trim();
                var match = (!curDept || !uPart || uPart === curDept) && !(sel === coOwnerSel && opt.value === ownerSel.value);
                opt.hidden = !match;
                opt.style.display = match ? '' : 'none';
                if (match && opt.selected) {
                  hasSelectedVisible = true;
                }
              });
              if (!hasSelectedVisible && sel.selectedOptions[0] && sel.selectedOptions[0].hidden) {
                var firstVisible = Array.prototype.find.call(sel.options, function(o) { return !o.hidden; });
                sel.value = firstVisible ? firstVisible.value : '';
              }
            });
          }

          if (!ownerSel._sync) { ownerSel.addEventListener("change", filter); ownerSel._sync=true; }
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
  </dialog>`;

  return html(layout({
    title: L.dailyReportsHeading, user, lang, activeNav: "daily", mainClass: "daily-work-page", body: `
    ${dailyWorkSubtabs(L, "report", user)}
    <header class="daily-heading">
      <div><h2>${escapeHtml(L.dailyReportsHeading)}</h2><p class="muted no-print">${escapeHtml(U.intro)}</p></div>
      <button class="daily-primary no-print" type="button" onclick="event.preventDefault(); document.getElementById('create-item-dialog').showModal(); if (window.initCascadingSelects) window.initCascadingSelects(); if (window.syncAssigneesByDepartment) window.syncAssigneesByDepartment();">+ ${escapeHtml(U.write)}</button>
    </header>
    <div class="daily-stats no-print">${[[L.activeWork+" · "+todayStr,scopedOpenItems.length],[L.lateWork+" · "+todayStr,staleItems.length],[L.needsWork+" · "+(selectedDate||"—"),unreportedItems.length],[L.issuesCount+" · "+(selectedDate||"—"),actions.length]].map(([key,n])=>`<div class="card">${escapeHtml(key)}<strong>${n}</strong></div>`).join("")}</div>
    <div class="card daily-toolbar no-print">
      <form method="get" action="/daily-reports" class="daily-filter">
        <div>
          <label>${escapeHtml(L.filterDate)}</label>
          <select name="date" aria-label="${escapeHtml(L.filterDate)}" ${dates.length ? "" : "disabled"}>${dateOptions || `<option value="">${escapeHtml(U.empty)}</option>`}</select>
        </div>
        <div>
          <label>${escapeHtml(L.filterPart)}</label>
          <select name="part">
            <option value="all" ${selectedPart === "all" ? "selected" : ""}>${escapeHtml(L.filterPartAll)}</option>
            <option value="SSD" ${selectedPart === "SSD" ? "selected" : ""}>SSD</option>
            <option value="Module" ${selectedPart === "Module" ? "selected" : ""}>Module</option>
          </select>
        </div>
        <label><input type="checkbox" name="mine" value="1" ${mine?"checked":""}> ${escapeHtml(L.mine)}</label>
        <div><button type="submit">${escapeHtml(L.filterApply)}</button></div>
      </form>
    </div>
    <div class="daily-resultbar">
      <p class="muted">${escapeHtml(selectedDate || "")} · ${totalCount} ${escapeHtml(U.count)} ${actions.length ? ` · <a class="no-print" href="#daily-attention">${escapeHtml(L.actionRequired)} (${actions.length})</a>` : ""}</p>
      <button type="button" class="secondary no-print" onclick="window.print()">${escapeHtml(L.printBtn)}</button>
    </div>
    ${sections || `<div class="card daily-empty"><h3>${escapeHtml(U.empty)}</h3><p class="muted">${escapeHtml(U.emptyHelp)}</p><button class="daily-primary" type="button" onclick="event.preventDefault(); document.getElementById('create-item-dialog').showModal(); if (window.initCascadingSelects) window.initCascadingSelects(); if (window.syncAssigneesByDepartment) window.syncAssigneesByDepartment();">${escapeHtml(U.write)}</button></div>`}
    <details id="daily-attention" class="card daily-followup no-print" ${actions.length ? "open" : ""}>
      <summary>${escapeHtml(L.actionRequired)} (${actions.length})</summary>
      ${actions.length ? `<div style="overflow-x:auto;"><table>
        <thead><tr><th>${escapeHtml(L.colPart)}</th><th>${escapeHtml(L.colTitle)}</th><th>${escapeHtml(L.colStatus)}</th><th>${escapeHtml(L.colIssueAction)}</th><th>${escapeHtml(L.colAssignee)}</th></tr></thead>
        <tbody>${actionRows}</tbody></table></div>` : `<p>${escapeHtml(L.noActionRequired)}</p>`}
    </details>
    ${unreportedItems.length ? `<details class="card daily-followup no-print">
      <summary>${escapeHtml(L.unreportedItems)} (${unreportedItems.length})</summary>
      <p class="muted">${escapeHtml(L.unreportedNotice)}</p>
      <div style="overflow-x:auto;"><table>
        <thead><tr><th>${escapeHtml(L.colPart)}</th><th>${escapeHtml(L.colCategory)}</th><th>${escapeHtml(L.colTitle)}</th><th>${escapeHtml(L.colAssignee)}</th><th>${escapeHtml(L.colLastUpdate)}</th></tr></thead>
        <tbody>${unreportedRows}</tbody></table></div>
    </details>` : ""}
    ${staleItems.length ? `
    <details class="card daily-followup no-print">
      <summary>${escapeHtml(L.statStaleItemsTemplate.replace("{n}", STALE_THRESHOLD_DAYS))} (${staleItems.length}) · ${escapeHtml(U.current)}</summary>
      <div style="margin-top:8px;">
        ${staleItems.map((it) => `<div><a href="/daily-items/${it.id}">${escapeHtml(it.part)} · ${escapeHtml(translatedText(it.title, reportTextTranslations))}</a> <span class="muted">— ${it.latest_date ? escapeHtml(L.staleSinceTemplate.replace("{date}", it.latest_date)) : escapeHtml(L.staleNeverUpdated)}</span></div>`).join("")}
      </div>
    </details>` : ""}
    ${modalHtml}
    ${CASCADING_SELECT_SCRIPT}${useFullForm ? dailyClassificationScript(lang) + lotScript(lang) : ""}
` }));
}
