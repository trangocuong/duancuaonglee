import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { execFileSync } from "node:child_process";
import { dailyBackup } from "../src/utils/backups.mjs";

const root=fs.mkdtempSync(path.join(os.tmpdir(),"techops-backup-"));
let db;
try {
  const source=path.join(root,"demo.db"),target=path.join(root,"restored.db");
  db=new DatabaseSync(source);
  db.exec("PRAGMA journal_mode=WAL");
  db.exec(fs.readFileSync("database/schema.sql","utf8"));
  db.exec(`INSERT INTO techops_users(username,display_name,password_hash,password_salt) VALUES ('test','Test','x','x');
    INSERT INTO techops_sessions(id,user_id,expires_at) VALUES ('test',1,datetime('now','+1 day'))`);
  let backup;
  for(let n=1;n<=31;n++) backup=dailyBackup(source,"2026-01-"+String(n).padStart(2,"0"));
  assert.equal(fs.readdirSync(path.dirname(backup)).filter(f=>f.endsWith(".db")).length,30);
  db.close();
  execFileSync(process.execPath,["scripts/restore-db.mjs",backup,target]);
  const restored=new DatabaseSync(target);
  assert.equal(restored.prepare("SELECT username FROM techops_users").get().username,"test");
  assert.equal(restored.prepare("SELECT id FROM techops_sessions").get(),undefined);
  restored.close();
  console.log("Backup rotation and offline restore passed");
} finally { if(db?.isOpen) db.close(); fs.rmSync(root,{recursive:true,force:true}); }
