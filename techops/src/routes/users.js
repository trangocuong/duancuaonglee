import { setEvaluationAccess } from "../modules/evaluation-access.js";
/**
 * User Admin routes (/admin/users) — approvals, edit, delete, password reset, promote, demote, revoke
 */

import {
  escapeHtml,
  html,
  redirect,
  plainText,
  randomBytes,
  hashPassword,
  HTML_SECURITY_HEADERS,
  isAllowedSignupEmail,
} from "../utils/helpers.js";
import { forbiddenResponse } from "../views/layout.js";
import { getLang, t } from "../i18n/index.js";
import {
  userAvatar,
  renderUserApprovalsView,
  renderMemberAccountFormView,
  renderResetMemberPasswordView,
  USERS_MAIN_CLASS,
} from "../views/users.js";

export { userAvatar, USERS_MAIN_CLASS };

export async function pageUserApprovals(request, env, user) {
  const lang = getLang(request, user);
  const L = t(lang);
  if (user.role !== "admin") return forbiddenResponse(user, lang, L);

  const url = new URL(request.url);
  const selectedPart = url.searchParams.get("part") || "all";

  const allUsers = await env.DB.prepare(
    `SELECT EXISTS(SELECT 1 FROM tech_leads WHERE user_id=u.id AND part=u.part) AS is_lead,u.id,u.username,u.display_name,u.role,u.part,u.email_verified_at,u.blocked_at,u.created_at,
            COALESCE(p.role,'viewer') AS eval_role,COALESCE(p.status,'approved') AS eval_status
       FROM techops_users u LEFT JOIN tech_eval_permissions p ON p.user_id=u.id
      ORDER BY (u.email_verified_at IS NULL AND u.blocked_at IS NULL) DESC, u.part, u.created_at, u.id`
  ).all();

  const blocked = url.searchParams.get("blocked");
  const result = url.searchParams.get("result");
  const error = url.searchParams.get("error");
  let notice = blocked === "self" ? L.cannotChangeSelfNotice
    : result === "evaluation" ? L.evalSaved
    : result === "saved" ? L.memberSaved
    : result === "deleted" ? L.memberDeleted
    : result === "created" ? (L.uiCreated)
    : null;
  if (!notice && error) {
    notice = error === "duplicate_username" ? (L.uiDuplicate)
      : error === "invalid_username" ? (L.uiBadUsername)
      : (L.uiBadUser);
  }
  const noticeClass = blocked === "self" || error ? "notice-pill is-danger" : "notice-pill is-ok";

  return html(renderUserApprovalsView({
    allUsers: allUsers.results,
    selectedPart,
    notice,
    noticeClass,
    user,
    lang,
  }));
}

export async function handleAdminUserCreate(request, env, user) {
  const lang = getLang(request, user);
  const L = t(lang);
  if (user.role !== "admin") return forbiddenResponse(user, lang, L);

  const form = await request.formData();
  const username = String(form.get("username") || "").trim().toLowerCase();
  const displayName = String(form.get("display_name") || "").trim();
  let password = String(form.get("password") || "").trim();
  if (!password) password = "12345678";
  const part = String(form.get("part") || "").trim();
  const role = form.get("role") === "admin" ? "admin" : "member";

  if (!isAllowedSignupEmail(username) || username.length > 100) {
    return redirect("/admin/users?error=invalid_username");
  }
  if (!displayName || displayName.length > 100 || password.length < 8) {
    return redirect("/admin/users?error=invalid_input");
  }

  const existing = await env.DB.prepare(`SELECT id FROM techops_users WHERE lower(username) = ?`).bind(username).first();
  if (existing) {
    return redirect("/admin/users?error=duplicate_username");
  }

  const { salt, hash } = await hashPassword(password);
  await env.DB.prepare(
    `INSERT INTO techops_users (username, password_hash, password_salt, display_name, role, part, email_verified_at)
     VALUES (?, ?, ?, ?, ?, ?, datetime('now'))`
  ).bind(username, hash, salt, displayName, role, part || null).run();

  return redirect("/admin/users?result=created");
}

export async function handleAdminUserRemove(request, env, user, id) {
  const lang = getLang(request, user);
  const L = t(lang);
  if (user.role !== "admin") return forbiddenResponse(user, lang, L);
  if (String(user.id) === String(id)) return redirect("/admin/users?blocked=self");

  const target = await env.DB.prepare(
    `SELECT id, username, display_name, role FROM techops_users WHERE id = ?`
  ).bind(id).first();
  if (!target) return plainText(L.notFoundPlain, 404);

  if (target.role !== "admin") return plainText(L.memberOnlyNotice,403);
  const statements = [];
  for (const [table, column] of [
    ["tech_task", "created_by"], ["tech_update", "author_id"],
    ["tech_daily_report", "created_by"], ["tech_daily_item", "created_by"],
    ["tech_daily_update", "author_id"], ["tech_report_log", "generated_by"],
    ["tech_master_set", "owner_user_id"], ["tech_master_row", "created_by"],
    ["tech_master_row", "updated_by"], ["tech_master_log", "actor_user_id"],
    ["tech_lot_info", "imported_by"],
  ]) {
    statements.push(env.DB.prepare(`UPDATE ${table} SET ${column} = NULL WHERE ${column} = ?`).bind(id));
  }
  for (const table of ["techops_sessions", "techops_password_resets", "techops_email_verifications"]) {
    statements.push(env.DB.prepare(`DELETE FROM ${table} WHERE user_id = ?`).bind(id));
  }
  statements.push(env.DB.prepare(`DELETE FROM techops_login_attempts WHERE username = ?`).bind(target.username));
  statements.push(env.DB.prepare(`DELETE FROM techops_users WHERE id = ? AND id <> ?`).bind(id, user.id));

  await env.DB.batch(statements);
  return redirect("/admin/users?result=deleted");
}

export function memberAccountForm(request, user, target, action, error = null, status = 200) {
  const lang = getLang(request, user);
  return html(renderMemberAccountFormView({ target, action, error, user, lang }), status);
}

export async function handleMemberAccount(request, env, user, id, action) {
  const L = t(getLang(request, user));
  if (user.role !== "admin") return forbiddenResponse(user, getLang(request, user), L);
  const target = await env.DB.prepare(
    `SELECT id, username, display_name, role, part FROM techops_users WHERE id = ?`
  ).bind(id).first();
  if (!target) return plainText(L.notFoundPlain, 404);
  if (target.role !== "member" || String(target.id) === String(user.id)) return plainText(L.memberOnlyNotice, 403);
  if (request.method === "GET") return memberAccountForm(request, user, target, action);

  const form = await request.formData();
  // Every statement rechecks the target's role and email inside the transaction.
  // Stale requests must not affect an account promoted or renamed in the meantime.
  const eligible = `SELECT id FROM techops_users WHERE id = ? AND role = 'member' AND username = ?`;
  const statements = [];
  if (action === "edit") {
    const username = String(form.get("username") || "").trim().toLowerCase();
    const displayName = String(form.get("display_name") || "").trim();
    const part = String(form.get("part") || "").trim() || null;
    const values = { ...target, username, display_name: displayName, part };
    if (!isAllowedSignupEmail(username) || username.length > 254) return memberAccountForm(request, user, values, action, L.invalidDomain, 400);
    if (!displayName || displayName.length > 100) return memberAccountForm(request, user, values, action, L.checkInput, 400);
    const duplicate = await env.DB.prepare(`SELECT id FROM techops_users WHERE lower(username) = ? AND id <> ?`).bind(username, id).first();
    if (duplicate) return memberAccountForm(request, user, values, action, L.usernameTaken, 400);
    if (username !== target.username) {
      for (const table of ["techops_sessions", "techops_password_resets", "techops_email_verifications"]) {
        statements.push(env.DB.prepare(`DELETE FROM ${table} WHERE user_id = (${eligible})`).bind(id, target.username));
      }
      statements.push(env.DB.prepare(`DELETE FROM techops_login_attempts WHERE username IN (?, ?) AND EXISTS (${eligible})`).bind(target.username, username, id, target.username));
    }
    statements.push(env.DB.prepare(`UPDATE techops_users SET username = ?, display_name = ?, part = ? WHERE id = (${eligible})`).bind(username, displayName, part, id, target.username));
    try {
      const results = await env.DB.batch(statements);
      if (results.at(-1).meta.changes !== 1) return plainText(L.memberOnlyNotice, 409);
    } catch (error) {
      if (/UNIQUE constraint failed: techops_users.username/i.test(String(error))) return memberAccountForm(request, user, values, action, L.usernameTaken, 400);
      throw error;
    }
    return redirect("/admin/users?result=saved");
  }

  if (form.get("confirm_delete") !== "yes") return memberAccountForm(request, user, target, action, L.deleteMemberConfirm, 400);
  // Detach authorship without deleting business records; keep owner names/content.
  // The master-data columns are logical references without foreign-key constraints.
  for (const [table, column] of [
    ["tech_task", "created_by"], ["tech_update", "author_id"],
    ["tech_daily_report", "created_by"], ["tech_daily_item", "created_by"],
    ["tech_daily_update", "author_id"], ["tech_report_log", "generated_by"],
    ["tech_master_set", "owner_user_id"], ["tech_master_row", "created_by"],
    ["tech_master_row", "updated_by"], ["tech_master_log", "actor_user_id"],
    ["tech_lot_info", "imported_by"],
  ]) {
    statements.push(env.DB.prepare(`UPDATE ${table} SET ${column} = NULL WHERE ${column} = (${eligible})`).bind(id, target.username));
  }
  statements.push(env.DB.prepare(`DELETE FROM techops_login_attempts WHERE username = ? AND EXISTS (${eligible})`).bind(target.username, id, target.username));
  // Session and token foreign keys cascade with the account in the same batch.
  statements.push(env.DB.prepare(`DELETE FROM techops_users WHERE id = (${eligible})`).bind(id, target.username));
  const results = await env.DB.batch(statements);
  if (results.at(-1).meta.changes !== 1) return plainText(L.memberOnlyNotice, 409);
  return redirect("/admin/users?result=deleted");
}

export async function handleUserApprove(request, env, user, id, action) {
  const lang = getLang(request, user);
  const L = t(lang);
  if (user.role !== "admin") return forbiddenResponse(user, lang, L);

  const sql = action === "unblock"
    ? "UPDATE techops_users SET blocked_at=NULL WHERE id=? AND blocked_at IS NOT NULL"
    : "UPDATE techops_users SET email_verified_at=datetime('now') WHERE id=? AND role='member' AND blocked_at IS NULL AND email_verified_at IS NULL";
  await env.DB.prepare(sql).bind(id).run();
  return redirect("/admin/users");
}

export async function handleUserPasswordReset(request, env, user, id) {
  const lang = getLang(request, user);
  const L = t(lang);
  if (user.role !== "admin") return forbiddenResponse(user, lang, L);

  const target = await env.DB.prepare(
    `SELECT id, username, display_name FROM techops_users WHERE id = ? AND role = 'member'`
  ).bind(id).first();
  if (!target) return plainText(L.resetMemberPasswordAdminBlocked, 403);

  const temporaryPassword = `Temp-${Array.from(randomBytes(12), (value) => value.toString(16).padStart(2, "0")).join("")}`;
  const { salt, hash } = await hashPassword(temporaryPassword);
  const results = await env.DB.batch([
    env.DB.prepare(
      `UPDATE techops_users SET password_hash = ?, password_salt = ? WHERE id = ? AND role = 'member'`
    ).bind(hash, salt, target.id),
    env.DB.prepare(
      `DELETE FROM techops_sessions WHERE user_id = (SELECT id FROM techops_users WHERE id = ? AND role = 'member')`
    ).bind(target.id),
    env.DB.prepare(
      `DELETE FROM techops_password_resets WHERE user_id = (SELECT id FROM techops_users WHERE id = ? AND role = 'member')`
    ).bind(target.id),
    env.DB.prepare(
      `DELETE FROM techops_login_attempts WHERE username = (SELECT username FROM techops_users WHERE id = ? AND role = 'member')`
    ).bind(target.id),
  ]);
  if (results[0].meta.changes !== 1) return plainText(L.resetMemberPasswordAdminBlocked, 403);

  return new Response(renderResetMemberPasswordView({
    target,
    temporaryPassword,
    user,
    lang,
  }), {
    status: 200,
    headers: { ...HTML_SECURITY_HEADERS, "content-type": "text/html; charset=utf-8", "cache-control": "no-store" },
  });
}

// promote/demote/revoke는 관리자 확인에 더해, 관리자가 자기 자신의 권한·접근 상태는
// 바꿀 수 없다는 같은 규칙을 공유한다(다른 관리자가 있어야만 서로를 조정 가능 — 이 규칙
// 하나로 관리자가 0명이 되는 상황이 구조적으로 발생하지 않는다).
export function guardUserManagementAction(request, user, id) {
  const lang = getLang(request, user);
  const L = t(lang);
  if (user.role !== "admin") return forbiddenResponse(user, lang, L);
  if (String(id) === String(user.id)) return redirect("/admin/users?blocked=self");
  return null;
}

export async function handleUserPromote(request, env, user, id) {
  const denied = guardUserManagementAction(request, user, id);
  if (denied) return denied;

  await env.DB.prepare(
    `UPDATE techops_users SET role = 'admin' WHERE id = ? AND role = 'member' AND blocked_at IS NULL AND email_verified_at IS NOT NULL`
  ).bind(id).run();
  return redirect("/admin/users");
}

export async function handleUserDemote(request, env, user, id) {
  const denied = guardUserManagementAction(request, user, id);
  if (denied) return denied;

  await env.DB.prepare(
    `UPDATE techops_users SET role = 'member' WHERE id = ? AND role = 'admin'`
  ).bind(id).run();
  return redirect("/admin/users");
}

export async function handleUserRevoke(request, env, user, id) {
  const denied = guardUserManagementAction(request, user, id);
  if (denied) return denied;

  await env.DB.batch([
    env.DB.prepare(`UPDATE techops_users SET blocked_at = datetime('now') WHERE id = ?`).bind(id),
    // 접근 차단은 즉시 효력이 있어야 하므로 남아있는 로그인 세션도 함께 폐기한다.
    env.DB.prepare(`DELETE FROM techops_sessions WHERE user_id = ?`).bind(id),
  ]);
  return redirect("/admin/users");
}

export async function handleEvaluationAccess(request, env, user, id) {
  const lang = getLang(request, user), L = t(lang);
  if (user.role !== "admin") return forbiddenResponse(user, lang, L);
  const form = await request.formData();
  const access = form.get("access");
  const role = access === "rejected" ? "viewer" : access;
  const status = access === "rejected" ? "rejected" : "approved";
  const code = await setEvaluationAccess(env.DB,user,Number(id),role,status);
  if (code !== 200) return plainText(L.evalInvalid, code);
  const part = form.get("part");
  const filter = ["Module", "SSD", "unassigned"].includes(part) ? "&part=" + part : "";
  return redirect(`/admin/users?result=evaluation${filter}#account-${id}`);
}
