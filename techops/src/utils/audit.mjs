import { AsyncLocalStorage } from "node:async_hooks";

// Only business tables. Never write credentials, tokens, session IDs or archived payloads.
const tables = [
  "techops_users","tech_leads","tech_eval_permissions","tech_requests",
  "tech_daily_item","tech_daily_update","tech_daily_update_value","tech_daily_item_fixed",
  "tech_daily_field","tech_daily_field_option","tech_daily_report","tech_lot_info",
  "tech_master_set","tech_master_field","tech_master_row","tech_task","tech_update",
  ...["","mdl_","ssd_"].flatMap(prefix=>["qeval_evaluations","qeval_evaluation_timeline","qeval_mass_evaluation_reports"].map(name=>prefix+name))
];

export function installAudit(db) {
  const context = new AsyncLocalStorage();
  const columns=db.prepare("PRAGMA table_info(tech_activity)").all();
  for(const key of ["entity","before_data","after_data","request_id"]) {
    if(!columns.some(c=>c.name===key)) db.exec(`ALTER TABLE tech_activity ADD COLUMN ${key} TEXT`);
  }
  db.function("audit_actor",()=>context.getStore()?.actor || "");
  db.function("audit_path",()=>context.getStore()?.path || "");
  db.function("audit_request",()=>context.getStore()?.id || "");
  db.exec(`
    CREATE TEMP TRIGGER keep_admin_update BEFORE UPDATE OF role,blocked_at ON techops_users
    WHEN OLD.role='admin' AND OLD.blocked_at IS NULL AND (NEW.role!='admin' OR NEW.blocked_at IS NOT NULL)
      AND NOT EXISTS(SELECT 1 FROM techops_users WHERE id<>OLD.id AND role='admin' AND blocked_at IS NULL AND email_verified_at IS NOT NULL)
    BEGIN SELECT RAISE(ABORT,'last active admin'); END;
    CREATE TEMP TRIGGER keep_admin_delete BEFORE DELETE ON techops_users
    WHEN OLD.role='admin' AND OLD.blocked_at IS NULL
      AND NOT EXISTS(SELECT 1 FROM techops_users WHERE id<>OLD.id AND role='admin' AND blocked_at IS NULL AND email_verified_at IS NOT NULL)
    BEGIN SELECT RAISE(ABORT,'last active admin'); END;
    CREATE TEMP TRIGGER audit_password AFTER UPDATE OF password_hash ON techops_users
    WHEN OLD.password_hash<>NEW.password_hash AND audit_actor()<>''
    BEGIN INSERT INTO tech_activity(actor,action,target,request_id)
      VALUES(audit_actor(),'PASSWORD',audit_path(),audit_request()); END;
  `);
  for(const table of tables) {
    const keys=db.prepare(`PRAGMA table_info(${table})`).all().map(c=>c.name)
      .filter(k=>/^[a-z_][a-z_0-9]*$/i.test(k) && !/password|token|secret|salt|hash/i.test(k));
    if(!keys.length) continue;
    const data=side=>`json_object(${keys.map(k=>`'${k}',${side}."${k}"`).join(",")})`;
    for(const op of ["INSERT","UPDATE","DELETE"]) {
      const old=op==="INSERT"?"NULL":data("OLD");
      const next=op==="DELETE"?"NULL":data("NEW");
      const changed=op==="UPDATE"?` AND (${keys.map(k=>`OLD."${k}" IS NOT NEW."${k}"`).join(" OR ")})`:"";
      db.exec(`CREATE TEMP TRIGGER audit_${table}_${op} AFTER ${op} ON main.${table}
        WHEN audit_actor()<>''${changed}
        BEGIN
          INSERT INTO tech_activity(actor,action,target,entity,before_data,after_data,request_id)
          VALUES(audit_actor(),'${op}',audit_path(),'${table}',${old},${next},audit_request());
        END;`);
    }
  }
  return (scope,fn)=>context.run(scope,fn);
}
