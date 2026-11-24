/**
 * Users Admin Views — HTML templates for user approval list, edit, delete, temp password
 */

import { escapeHtml } from "../utils/helpers.js";
import { layout } from "./layout.js";
import { t } from "../i18n/index.js";

export const USERS_MAIN_CLASS = "daily-work-page users-page";

export function userAvatar(name, isAdmin = false) {
  const initial = Array.from(String(name || "").trim())[0] || "?";
  return `<span class="user-avatar${isAdmin ? " is-admin" : ""}" aria-hidden="true">${escapeHtml(initial.toUpperCase())}</span>`;
}

export function renderUserApprovalsView({ allUsers, selectedPart = "all", notice, noticeClass, user, lang }) {
  const L = t(lang);

  const moduleUsers = allUsers.filter((u) => u.part === "Module");
  const ssdUsers = allUsers.filter((u) => u.part === "SSD");
  const unassignedUsers = allUsers.filter((u) => !u.part || !["SSD", "Module"].includes(u.part));

  const filteredUsers = selectedPart === "Module" ? moduleUsers
    : selectedPart === "SSD" ? ssdUsers
    : selectedPart === "unassigned" ? unassignedUsers
    : allUsers;

  const rows = filteredUsers.map((account) => {
    const isSelf = String(account.id) === String(user.id);
    const isPending = !account.email_verified_at;
    const isAdmin = account.role === "admin";

    let actions = "";
    if (isPending) {
      actions = `<form method="post" action="/admin/users/${account.id}/approve" class="inline">
          <button type="submit" class="small primary">${escapeHtml(L.approveBtn)}</button>
        </form>`;
    } else if (!isSelf) {
      const roleForm = isAdmin
        ? `<form method="post" action="/admin/users/${account.id}/demote" class="inline" onsubmit="return confirm('${escapeHtml(L.demoteConfirm)}');">
          <button type="submit" class="small">${escapeHtml(L.demoteBtn)}</button>
        </form>`
        : `<form method="post" action="/admin/users/${account.id}/promote" class="inline">
          <button type="submit" class="small">${escapeHtml(L.promoteBtn)}</button>
        </form>`;
      const revokeForm = `<form method="post" action="/admin/users/${account.id}/revoke" class="inline" onsubmit="return confirm('${escapeHtml(L.revokeConfirm)}');">
          <button type="submit" class="small danger">${escapeHtml(L.revokeBtn)}</button>
        </form>`;
      actions = `${roleForm} ${revokeForm}`;
    }
    if (!isAdmin) {
      const deleteConfirmMsg = escapeHtml(lang === "vi" ? "Bạn có chắc chắn muốn xóa tài khoản này không? Toàn bộ dữ liệu công việc cũ sẽ được giữ lại an toàn." : L.deleteMemberConfirm);
      actions += ` <a class="user-account-link" href="/admin/users/${account.id}/edit">${escapeHtml(L.editMemberBtn)}</a>
        <a class="user-account-link danger" href="/admin/users/${account.id}/delete" onclick="if(confirm('${deleteConfirmMsg}')) { const f = document.createElement('form'); f.method='post'; f.action=this.href; const inpt=document.createElement('input'); inpt.type='hidden'; inpt.name='confirm_delete'; inpt.value='yes'; f.appendChild(inpt); document.body.appendChild(f); f.submit(); return false; }">${escapeHtml(L.deleteMemberBtn)}</a>`;
      actions += ` <form method="post" action="/admin/users/${account.id}/password-reset" class="inline" data-confirm="${escapeHtml(L.resetMemberPasswordConfirm)}" onsubmit="return confirm(this.dataset.confirm);">
          <button type="submit" class="small secondary">${escapeHtml(L.resetMemberPasswordBtn)}</button>
        </form>`;
    } else if (!isSelf) {
      const deleteAdminMsg = escapeHtml(lang === "vi" ? "Bạn có chắc chắn muốn xóa tài khoản Quản trị viên này không? Toàn bộ dữ liệu công việc cũ sẽ được giữ lại an toàn." : "Are you sure you want to delete this administrator account?");
      actions += ` <form method="post" action="/admin/users/${account.id}/remove" class="inline" onsubmit="return confirm('${deleteAdminMsg}');">
          <button type="submit" class="small danger">${escapeHtml(L.deleteMemberBtn)}</button>
        </form>`;
    }

    const partBadge = account.part === "SSD"
      ? '<span class="status-pill" style="background:#e0f2fe;color:#0369a1;font-weight:600;border:1px solid #bae6fd;">SSD</span>'
      : account.part === "Module"
        ? '<span class="status-pill" style="background:#fef3c7;color:#92400e;font-weight:600;border:1px solid #fde68a;">Module</span>'
        : '<span class="muted">-</span>';

    return `
    <tr${isPending ? ' class="is-pending"' : ""}>
      <td data-label="${escapeHtml(L.emailLabel)}">${escapeHtml(account.username)}</td>
      <td data-label="${escapeHtml(L.displayName)}"><span class="user-name">${userAvatar(account.display_name, isAdmin)}${escapeHtml(account.display_name)}</span></td>
      <td data-label="${escapeHtml(L.colPart)}">${partBadge}</td>
      <td data-label="${escapeHtml(L.roleLabel)}"><span class="status-pill${isAdmin ? " info" : ""}">${escapeHtml(isAdmin ? L.roleAdmin : L.roleMember)}</span></td>
      <td data-label="${escapeHtml(L.statusLabel)}"><span class="status-pill ${isPending ? "warn" : "done"}">${escapeHtml(isPending ? L.statusPending : L.statusApproved)}</span></td>
      <td data-label="${escapeHtml(L.colRequestedAt)}" class="muted">${escapeHtml(account.created_at)}</td>
      <td class="user-actions-cell"><div class="user-account-actions">${actions}</div></td>
    </tr>`;
  }).join("");

  const pendingCount = allUsers.filter((account) => !account.email_verified_at).length;

  return layout({
    title: L.userApprovalsHeading,
    user,
    lang,
    activeNav: "users",
    mainClass: USERS_MAIN_CLASS,
    body: `<header class="daily-heading">
      <div><h2>${escapeHtml(L.userApprovalsHeading)} <span class="daily-count">${allUsers.length}</span>${pendingCount ? ` <span class="status-pill warn">${escapeHtml(L.statusPending)} ${pendingCount}</span>` : ""}</h2>
      <p class="muted">${escapeHtml(L.approvalHelp)}</p>
      ${notice ? `<p class="muted ${noticeClass}">${escapeHtml(notice)}</p>` : ""}</div>
      <button type="button" class="daily-primary" onclick="document.getElementById('create-user-dialog').showModal();">+ ${escapeHtml(lang === "vi" ? "Thêm người dùng" : "Add User")}</button>
    </header>
    <div style="margin-bottom:14px;display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:10px;">
      <div class="subtabs" style="display:flex;gap:8px;flex-wrap:wrap;margin:0;">
        <a href="/admin/users?part=all" class="${selectedPart === "all" ? "active" : ""}">${escapeHtml(lang === "vi" ? "Tất cả" : "All")} (${allUsers.length})</a>
        <a href="/admin/users?part=Module" class="${selectedPart === "Module" ? "active" : ""}">📦 Module (${moduleUsers.length})</a>
        <a href="/admin/users?part=SSD" class="${selectedPart === "SSD" ? "active" : ""}">💾 SSD (${ssdUsers.length})</a>
        ${unassignedUsers.length ? `<a href="/admin/users?part=unassigned" class="${selectedPart === "unassigned" ? "active" : ""}">${escapeHtml(lang === "vi" ? "Chưa phân" : "Unassigned")} (${unassignedUsers.length})</a>` : ""}
      </div>
      <button type="button" class="daily-primary" onclick="document.getElementById('create-user-dialog').showModal();" style="display:inline-flex;align-items:center;gap:6px;">
        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><path d="M12 5v14M5 12h14"/></svg>
        ${escapeHtml(lang === "vi" ? "Thêm người dùng" : "Add User")}
      </button>
    </div>
    <div class="card table-card">
      <div class="data-table-wrap"><table class="data-table user-table">
        <thead><tr><th>${escapeHtml(L.emailLabel)}</th><th>${escapeHtml(L.displayName)}</th><th>${escapeHtml(L.colPart)}</th><th>${escapeHtml(L.roleLabel)}</th><th>${escapeHtml(L.statusLabel)}</th><th>${escapeHtml(L.colRequestedAt)}</th><th></th></tr></thead>
        <tbody>${rows || `<tr><td colspan="7" class="muted">${escapeHtml(L.noPendingUsers)}</td></tr>`}</tbody>
      </table></div>
    </div>
    <dialog id="create-user-dialog" style="border:1px solid var(--border);border-radius:12px;padding:0;max-width:480px;width:92vw;box-shadow:0 16px 40px rgba(0,0,0,0.25);background:var(--surface);color:var(--text);">
      <style>
        #create-user-dialog::backdrop { background: rgba(0,0,0,0.5); backdrop-filter: blur(2px); }
        #create-user-dialog input, #create-user-dialog select {
          width: 100%; padding: 9px 12px; border-radius: 8px; border: 1px solid var(--border);
          background: var(--surface-2); color: var(--text); box-sizing: border-box; font-size: 14px;
        }
        #create-user-dialog label { font-weight: 600; display: block; margin: 12px 0 5px; color: var(--heading); font-size: 13px; }
      </style>
      <div style="padding:16px 20px;border-bottom:1px solid var(--border);display:flex;justify-content:space-between;align-items:center;">
        <h3 style="margin:0;font-size:16px;color:var(--heading);font-weight:700;">✨ ${escapeHtml(lang === "vi" ? "Thêm tài khoản người dùng mới" : (lang === "en" ? "Create New User" : "새 사용자 추가"))}</h3>
        <button type="button" onclick="document.getElementById('create-user-dialog').close()" style="background:none;border:none;font-size:20px;cursor:pointer;color:var(--muted);padding:4px 8px;line-height:1;">✕</button>
      </div>
      <form method="post" action="/admin/users/create" style="padding:20px;">
        <label>${escapeHtml(L.username)} <span style="color:var(--danger)">*</span></label>
        <input name="username" required placeholder="${escapeHtml(lang === "vi" ? "Ví dụ: leanh, vanminh..." : "Username")}" autocomplete="off">
        <label>${escapeHtml(L.displayName)} <span style="color:var(--danger)">*</span></label>
        <input name="display_name" required placeholder="${escapeHtml(lang === "vi" ? "Ví dụ: Lê Anh, Nguyễn Văn A..." : "Full Name")}">
        <label>${escapeHtml(L.password)}</label>
        <input name="password" type="password" placeholder="${escapeHtml(lang === "vi" ? "Mặc định nếu để trống: 12345678" : "Default: 12345678")}" minlength="8">
        <div style="display:grid;grid-template-columns:1fr 1fr;gap:12px;">
          <div>
            <label>${escapeHtml(L.colPart)}</label>
            <select name="part" id="create-user-part">
              <option value="">-- ${escapeHtml(lang === "vi" ? "Chung / Quản lý toàn bộ" : "General / All")} --</option>
              <option value="SSD">SSD</option>
              <option value="Module">Module</option>
            </select>
          </div>
          <div>
            <label>${escapeHtml(L.roleLabel)}</label>
            <select name="role" id="create-user-role" onchange="var p = document.getElementById('create-user-part'); if (this.value === 'admin' && p) p.value = '';">
              <option value="member">${escapeHtml(L.roleMember)}</option>
              <option value="admin">${escapeHtml(L.roleAdmin)}</option>
            </select>
          </div>
        </div>
        <div style="display:flex;justify-content:flex-end;gap:10px;margin-top:20px;border-top:1px solid var(--border);padding-top:14px;">
          <button type="button" class="secondary" onclick="document.getElementById('create-user-dialog').close()">${escapeHtml(L.cancel)}</button>
          <button type="submit" class="daily-primary">${escapeHtml(lang === "vi" ? "Tạo người dùng" : "Create")}</button>
        </div>
      </form>
    </dialog>`,
  });
}

export function renderMemberAccountFormView({ target, action, error = null, user, lang }) {
  const L = t(lang);
  const deleting = action === "delete";
  const title = deleting ? L.deleteMemberBtn : L.editMemberBtn;
  return layout({
    title,
    user,
    lang,
    activeNav: "users",
    mainClass: USERS_MAIN_CLASS,
    body: `<header class="daily-heading">
      <div><h2>${escapeHtml(title)}</h2><p class="muted">${escapeHtml(deleting ? L.deleteMemberHelp : L.editMemberHelp)}</p></div>
      <a class="daily-secondary" href="/admin/users">${escapeHtml(L.backToList)}</a>
    </header>
    <div class="card narrow-card${deleting ? " is-danger" : ""}">
    ${deleting ? `<div class="user-summary">${userAvatar(target.display_name)}<div><strong>${escapeHtml(target.display_name)}</strong><div class="muted">${escapeHtml(target.username)}</div></div></div>` : ""}
    ${error ? `<p role="alert" class="err">${escapeHtml(error)}</p>` : ""}
    <form method="post" action="/admin/users/${target.id}/${action}" class="daily-form">
      ${deleting ? `<label class="check-label"><input type="checkbox" name="confirm_delete" value="yes" required> ${escapeHtml(L.deleteMemberConfirm)}</label>`
        : `<label for="member-name">${escapeHtml(L.displayName)}</label>
          <input id="member-name" name="display_name" value="${escapeHtml(target.display_name)}" maxlength="100" required>
          <label for="member-username">${escapeHtml(L.username)}</label>
          <input id="member-username" type="text" name="username" value="${escapeHtml(target.username)}" maxlength="254" required>
          <label for="member-part">${escapeHtml(L.colPart)}</label>
          <select id="member-part" name="part">
            <option value="">-- ${escapeHtml(lang === "vi" ? "Chung / Quản lý toàn bộ" : "General / All")} --</option>
            <option value="SSD" ${target.part === "SSD" ? "selected" : ""}>SSD</option>
            <option value="Module" ${target.part === "Module" ? "selected" : ""}>Module</option>
          </select>`}
      <div class="daily-form-actions"><button type="submit"${deleting ? ' class="danger"' : ""}>${escapeHtml(deleting ? L.deleteMemberBtn : L.save)}</button></div>
    </form>
  </div>`,
  });
}

export function renderResetMemberPasswordView({ target, temporaryPassword, user, lang }) {
  const L = t(lang);
  return layout({
    title: L.resetMemberPasswordHeading,
    user,
    lang,
    activeNav: "users",
    mainClass: USERS_MAIN_CLASS,
    body: `<header class="daily-heading">
      <div><h2>${escapeHtml(L.resetMemberPasswordHeading)}</h2><p class="muted">${escapeHtml(L.resetMemberPasswordHelp)}</p></div>
      <a class="daily-secondary" href="/admin/users">${escapeHtml(L.backToList)}</a>
    </header>
    <div class="card narrow-card">
      <p class="muted">${escapeHtml(L.resetMemberPasswordAccount)}</p>
      <div class="user-summary">${userAvatar(target.display_name)}<div><strong>${escapeHtml(target.display_name)}</strong><div class="muted">${escapeHtml(target.username)}</div></div></div>
      <p class="muted">${escapeHtml(L.resetMemberPasswordValue)}</p>
      <div class="temp-password-box"><code class="temp-password">${escapeHtml(temporaryPassword)}</code></div>
    </div>`,
  });
}

