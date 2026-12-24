import { snapshot } from "../src/utils/backups.mjs";
import { DatabaseSync } from "node:sqlite";
const [source,target]=process.argv.slice(2);
if(!source || !target) throw Error("node scripts/restore-db.mjs BACKUP.db NEW.db");
snapshot(source,target);
const db=new DatabaseSync(target);
try {
  db.exec("BEGIN; DELETE FROM techops_sessions; DELETE FROM techops_password_resets; DELETE FROM techops_email_verifications; COMMIT");
} finally { db.close(); }
console.log("Restored:",target);
