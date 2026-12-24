// Site administrators inherit full access. A member without an override can read.
export async function setEvaluationAccess(db, actor, id, role, status) {
  if (actor.role !== "admin") return 403;
  if (!Number.isSafeInteger(id) || id < 1 || !["editor", "viewer"].includes(role) ||
      !["approved", "pending", "rejected"].includes(status)) return 400;
  const target = await db.prepare("SELECT role,email_verified_at,blocked_at FROM techops_users WHERE id=?").bind(id).first();
  if (!target) return 404;
  if (target.role !== "member" || target.blocked_at || !target.email_verified_at) return 400;
  const now = new Date().toISOString();
  const result = await db.prepare(`INSERT INTO tech_eval_permissions(user_id,role,status,approved_by,approved_at,updated_at)
    SELECT id,?,?,?,?,? FROM techops_users WHERE id=? AND role='member' AND email_verified_at IS NOT NULL AND blocked_at IS NULL
    ON CONFLICT(user_id) DO UPDATE SET role=excluded.role,status=excluded.status,
    approved_by=excluded.approved_by,approved_at=excluded.approved_at,updated_at=excluded.updated_at`)
    .bind(role,status,actor.username,status === "approved" ? now : "",now,id).run();
  return result?.meta?.changes === 0 ? 409 : 200;
}
