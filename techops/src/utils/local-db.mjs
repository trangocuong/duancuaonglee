import { installAudit } from "./audit.mjs";
import path from "node:path";
import fs from "node:fs";
import { DatabaseSync } from "node:sqlite";

export const appDir = path.resolve(import.meta.dirname, "../..");
export const lanPath = path.resolve(appDir, process.env.DB_PATH || "techops_local.db");

export function migrate(db) {
  db.exec(`CREATE TABLE IF NOT EXISTS tech_daily_item_fixed (
  item_id INTEGER NOT NULL REFERENCES tech_daily_item(id) ON DELETE CASCADE,
  field_id INTEGER NOT NULL REFERENCES tech_daily_field(id) ON DELETE CASCADE,
  value TEXT NOT NULL, value_en TEXT, value_vi TEXT,
  PRIMARY KEY(item_id,field_id)
);`);
  const linkOwners = !db.prepare("PRAGMA table_info(tech_daily_item)").all().some(c => c.name === "owner_user_id");
  const columns = {
    tech_daily_item: {
      owner_user_id: "INTEGER REFERENCES techops_users(id) ON DELETE SET NULL",
      co_owner_user_id: "INTEGER REFERENCES techops_users(id) ON DELETE SET NULL"
    },
    tech_daily_field_option: { value_en: "TEXT", value_vi: "TEXT" },
    tech_daily_field: {
      label_en: "TEXT", label_vi: "TEXT", is_required: "INTEGER NOT NULL DEFAULT 0",
      show_in_card: "INTEGER NOT NULL DEFAULT 1", field_scope: "TEXT NOT NULL DEFAULT 'both'",
      card_position: "TEXT NOT NULL DEFAULT 'body'"
    },
    tech_daily_update_value: { value_en: "TEXT", value_vi: "TEXT" },
    techops_users: { blocked_at: "TEXT", part: "TEXT", preferred_lang: "TEXT DEFAULT 'ko'" }
  };
  for (const [table, additions] of Object.entries(columns)) {
    const existing = db.prepare(`PRAGMA table_info(${table})`).all();
    for (const [name, type] of Object.entries(additions)) {
      if (!existing.some(c => c.name === name)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${name} ${type}`);
    }
  }
  if (linkOwners) db.exec(`UPDATE tech_daily_item SET owner_user_id = (
  SELECT MIN(id) FROM techops_users WHERE display_name=tech_daily_item.owner HAVING COUNT(*)=1
) WHERE owner IS NOT NULL AND owner<>'' AND instr(owner, ',')=0 AND owner_user_id IS NULL;`);
  const fields = db.prepare("PRAGMA table_info(tech_daily_field)").all();
  if (!fields.some(c => c.name === "field_code")) {
    db.exec(fs.readFileSync(path.join(appDir, "database/migrations/daily-field-codes.sql"), "utf8"));
  }
  if (!db.prepare("SELECT 1 FROM sqlite_master WHERE name='tech_trash'").get())
    db.exec(fs.readFileSync(path.join(appDir,"database/migrations/operations.sql"),"utf8"));
}

function sameFile(a, b) {
  if (a === b || (process.platform === "win32" && a.toLowerCase() === b.toLowerCase())) return true;
  if (!fs.existsSync(a) || !fs.existsSync(b)) return false;
  const left = fs.statSync(a, { bigint: true });
  const right = fs.statSync(b, { bigint: true });
  return left.dev === right.dev && left.ino === right.ino;
}

export function openLocal(preview = false) {
  const dbPath = preview ? process.env.PREVIEW_DB || ":memory:" : lanPath;
  const file = dbPath === ":memory:" ? dbPath : path.resolve(appDir, dbPath);
  if (preview && file !== ":memory:" && sameFile(file, lanPath)) {
    throw new Error("PREVIEW_DB must be separate from DB_PATH");
  }
  const db = new DatabaseSync(file);
  const sql = name => fs.readFileSync(path.resolve(appDir, name), "utf8");
  db.exec("PRAGMA busy_timeout=5000; PRAGMA foreign_keys=ON; PRAGMA journal_mode=WAL; BEGIN IMMEDIATE");
  try {
    if (!db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'").get()) {
      db.exec(sql("database/schema.sql"));
      db.exec(sql("evaluation/schema.sql"));
      // Only the isolated preview receives demo credentials.
      if (preview) db.exec(`
        INSERT INTO techops_users (username, password_hash, password_salt, display_name, role, email_verified_at)
        VALUES
          ('admin@hanyangdgtvina.com', 'i+FrY3qN4GgAxsNrShEmCw7UO86wGaVeKi5QMSy6g2Y=', '41czqzvoxeFBuX+jIP3IYg==', 'Quản trị viên Hệ thống', 'admin', datetime('now'))
        ON CONFLICT(username) DO NOTHING;
      `);
      if (preview) db.exec(sql("database/demo-seed.sql"));
    }
    migrate(db);
    // Existing records remain in the original workspace until classified by their owners.
    for (const table of ["qeval_evaluations","qeval_mass_evaluation_reports"]) {
      const columns = db.prepare("PRAGMA table_info("+table+")").all();
      for (const [name, value] of [["link_key",""],["targets","[]"]]) {
        if (columns.length && !columns.some(c=>c.name===name))
          db.exec("ALTER TABLE "+table+" ADD "+name+(name==="link_key" ? " TEXT" : " TEXT NOT NULL DEFAULT '"+value+"'"));
      }
    }
    const schema = sql("evaluation/schema.sql").split("CREATE TABLE IF NOT EXISTS tech_eval_permissions")[0];
    for (const part of ["mdl","ssd"]) {
      if (!db.prepare("SELECT 1 FROM sqlite_master WHERE name=?").get(part+"_qeval_evaluations"))
        db.exec(schema.replace(/\b(qeval_|evaluations_lot_no_unique)/g,part+"_$1"));
    }
    db.exec(`CREATE TABLE IF NOT EXISTS tech_eval_permissions (user_id INTEGER PRIMARY KEY REFERENCES techops_users(id) ON DELETE CASCADE, role TEXT NOT NULL DEFAULT 'viewer' CHECK(role IN ('editor','viewer')), status TEXT NOT NULL DEFAULT 'approved' CHECK(status IN ('approved','pending','rejected')), approved_by TEXT NOT NULL DEFAULT '', approved_at TEXT NOT NULL DEFAULT '', updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);`);
    db.exec(workSchema);
    db.runAudited = installAudit(db);
    db.exec("COMMIT");
  } catch (error) {
    db.exec("ROLLBACK");
    db.close();
    throw error;
  }
  return { db, dbPath: file, DB: adapter(db) };
}

import {workSchema} from "../modules/evaluation-work.js";
class LocalStatement {
  constructor(database, sql, access) {
    this.access = access;
    this.database = database;
    this.sql = sql;
    this.params = [];
  }
  bind(...args) {
    this.params = args;
    return this;
  }
  async first() {
    return this.access(()=>this.database.prepare(this.sql).get(...this.params) ?? null);
  }
  async all() {
    return this.access(()=>({ results: this.database.prepare(this.sql).all(...this.params) }));
  }
  async raw() { return this.access(()=>this.rawSync()); }
  rawSync() {
    const statement = this.database.prepare(this.sql);
    if (!statement.setReturnArrays) return statement.all(...this.params).map(row=>Object.values(row));
    statement.setReturnArrays(true);
    return statement.all(...this.params);
  }
  async run() { return this.access(()=>this.runSync()); }
  runSync() {
    const info = this.database.prepare(this.sql).run(...this.params);
    return { meta: { last_row_id: Number(info.lastInsertRowid), changes: info.changes } };
  }
}

function adapter(db) {
  // Only the evaluation handler holding the transaction may use the shared
  // connection until commit. Other requests wait, including notification reads.
  let busy;
  function access(fn) {
    return busy ? busy.then(()=>access(fn)) : fn();
  }
  function scoped(run) {
    return {
      prepare(sql) { return new LocalStatement(db,sql,run); },
      async batch(statements) {
        return run(()=>{
          db.exec("SAVEPOINT app_batch");
          try {
            const results=statements.map(statement=>statement.runSync());
            db.exec("RELEASE app_batch");
            return results;
          } catch(error) {
            db.exec("ROLLBACK TO app_batch; RELEASE app_batch");
            throw error;
          }
        });
      }
    };
  }
  return {
    ...scoped(access),
    runAudited:db.runAudited,
    async atomicResponse(handler) {
      while (busy) await busy;
      let release;
      busy=new Promise(resolve=>{release=resolve;});
      try {
        db.exec("BEGIN IMMEDIATE");
        try {
          const response=await handler(scoped(fn=>fn()));
          db.exec(response.ok ? "COMMIT" : "ROLLBACK");
          return response;
        } catch(error) {
          db.exec("ROLLBACK");
          throw error;
        }
      } finally {
        busy=null;
        release();
      }
    }
  };
}
