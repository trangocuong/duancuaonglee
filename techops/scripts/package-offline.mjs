import fs from "node:fs";
import path from "node:path";
import {zipSync} from "fflate";
import {fileURLToPath} from "node:url";
const root=fileURLToPath(new URL("../",import.meta.url));
const files={};
function include(rel,target=rel) {
  const file=path.join(root,rel);
  if(fs.statSync(file).isDirectory()) {
    for(const name of fs.readdirSync(file)) {
      if(/\.(?:js|mjs|sql)$/.test(name) || fs.statSync(path.join(file,name)).isDirectory())
        include(rel+"/"+name,target+"/"+name);
    }
  } else files[target]=new Uint8Array(fs.readFileSync(file));
}
for(const rel of ["src","database","evaluation/generated","evaluation/schema.sql","worker.js","server.mjs","preview.mjs",
  "scripts/backup-db.mjs","scripts/restore-db.mjs","scripts/lan-launcher.mjs","start-lan.bat","tat-server.bat","chay-ngam-lan.vbs","README.md","BAN_GIAO_HE_THONG.md","tests/lan.mjs","tests/backups.mjs","tests/local-i18n.mjs",
  "node_modules/xlsx/xlsx.mjs","node_modules/xlsx/package.json","node_modules/xlsx/LICENSE"]) include(rel);
for(const pkg of ["react","react-dom","drizzle-orm","fflate"]) {
  const license=fs.readdirSync(path.join(root,"node_modules",pkg)).find(name=>/^licen[cs]e/i.test(name));
  if(license) include("node_modules/"+pkg+"/"+license,"licenses/"+pkg+".txt");
}
const meta=JSON.parse(fs.readFileSync(path.join(root,"package.json")));
files["package.json"]=new TextEncoder().encode(JSON.stringify({
  name:meta.name,private:true,type:"module",version:meta.version,engines:meta.engines,
  scripts:{"start":"node server.mjs","preview":"node preview.mjs","test":"node tests/local-i18n.mjs && node tests/lan.mjs && node tests/backups.mjs"}
},null,2));
fs.mkdirSync(path.join(root,"outputs"),{recursive:true});
fs.writeFileSync(path.join(root,"outputs/TechOps-LAN.zip"),zipSync(files,{level:6}));
console.log("TechOps-LAN.zip",Object.keys(files).length,"files");
