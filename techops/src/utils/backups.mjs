import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

function verify(file) {
  const copy = new DatabaseSync(file,{readOnly:true});
  try {
    if (copy.prepare("PRAGMA integrity_check").get().integrity_check !== "ok" ||
        copy.prepare("PRAGMA foreign_key_check").get()) throw Error("Invalid SQLite backup");
    copy.prepare("SELECT id FROM techops_users LIMIT 1").get();
  } finally { copy.close(); }
}

// Write to a private staging file and publish only after the copy passes validation.
export function snapshot(source,target) {
  if (!fs.existsSync(source) || fs.existsSync(target)) throw Error("Missing source or target exists");
  fs.mkdirSync(path.dirname(target),{recursive:true,mode:0o700});
  const temp=target+"."+crypto.randomUUID()+".tmp";
  const db=new DatabaseSync(source,{readOnly:true});
  try {
    db.exec("PRAGMA busy_timeout=5000");
    db.prepare("VACUUM INTO ?").run(temp);
    verify(temp);
    fs.copyFileSync(temp,target,fs.constants.COPYFILE_EXCL);
    try { verify(target); } catch (error) { fs.unlinkSync(target); throw error; }
  } finally {
    db.close();
    if(fs.existsSync(temp)) fs.unlinkSync(temp);
  }
}

export function dailyBackup(file,day=new Date().toISOString().slice(0,10)) {
  const dir=path.join(path.dirname(file),"backups",path.basename(file)+".daily");
  const target=path.join(dir,day+".db");
  if(fs.existsSync(target)) {
    if(!fs.existsSync(target+".ok")) {
      verify(target);
      fs.writeFileSync(target+".ok","verified");
    }
    return target;
  }
  snapshot(file,target);
  fs.writeFileSync(target+".ok","verified");
  const files=fs.readdirSync(dir).filter(f=>/^\d{4}-\d{2}-\d{2}\.db$/.test(f)).sort();
  for(const old of files.slice(0,-30)) {
    const copy=path.join(dir,old);
    fs.unlinkSync(copy);
    if(fs.existsSync(copy+".ok")) fs.unlinkSync(copy+".ok");
  }
  return target;
}
