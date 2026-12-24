import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {randomUUID} from 'node:crypto';
import {spawn} from 'node:child_process';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const lock=path.join(root,'.techops-running.json'), stop=path.join(root,'.techops-stop');
const read=()=>{try{return JSON.parse(fs.readFileSync(lock,'utf8'))}catch{return null}};
const alive=pid=>{try{process.kill(pid,0);return true}catch{return false}};
if(process.argv.includes('--stop')){
 const current=read();
 if(!current || !alive(current.pid)){console.log('TechOps is not running in this folder.');process.exit(0)}
 fs.writeFileSync(stop,current.token);
 for(let i=0;i<100 && read()?.token===current.token;i++)await new Promise(r=>setTimeout(r,100));
 if(read()?.token===current.token){console.error('Stop timed out.');process.exit(1)}
 console.log('TechOps stopped.');process.exit(0);
}
const previous=read();
if(previous && alive(previous.pid)){console.error('TechOps is already running in this folder.');process.exit(1)}
if(previous)fs.unlinkSync(lock);
const token=randomUUID();
fs.writeFileSync(lock,JSON.stringify({pid:process.pid,token}),{flag:'wx'});
process.on('exit',()=>{if(read()?.token===token){try{fs.unlinkSync(lock)}catch{}}});
let child=null,stopping=false,restartTimer=null,changeTimer=null;
function start(){
 if(stopping)return;
 child=spawn(process.execPath,[path.join(root,'server.mjs')],{cwd:root,stdio:'inherit'});
 child.on('error',error=>console.error(error));
 child.on('exit',(code,signal)=>{
  child=null;
  if(stopping){process.exit(0);return}
  console.log('TechOps exited. Restarting in 3 seconds.',code,signal);
  restartTimer=setTimeout(start,3000);
 });
}
function stopAll(){
 if(stopping)return;
 stopping=true;clearTimeout(restartTimer);clearTimeout(changeTimer);
 for(const watcher of watchers)watcher.close();
 if(child){child.kill();setTimeout(()=>process.exit(0),5000).unref()}else process.exit(0);
}
const watchers=[];
try{
 watchers.push(fs.watch(root,(_,name)=>{
  if(!['server.mjs','worker.js','preview.mjs'].includes(String(name)))return;
  clearTimeout(changeTimer);
  changeTimer=setTimeout(()=>{if(!stopping){clearTimeout(restartTimer);if(child)child.kill();else start()}},700);
 }));
}catch(error){console.error('Watch:',error.message)}
for(const dir of ['src','evaluation/generated','database']){
 try{
  watchers.push(fs.watch(path.join(root,dir),{recursive:true},(_,name)=>{
   if(!name || !/\.(js|mjs|sql)$/.test(String(name)))return;
   clearTimeout(changeTimer);
   changeTimer=setTimeout(()=>{
    if(stopping)return;
    clearTimeout(restartTimer);
    if(child)child.kill();else start();
   },700);
  }));
 }catch(error){console.error('Watch:',dir,error.message)}
}
process.on('SIGINT',stopAll);
process.on('SIGTERM',stopAll);
const timer=setInterval(()=>{
 try{
  if(fs.readFileSync(stop,'utf8')===token){fs.unlinkSync(stop);console.log('Stopping TechOps.');stopAll()}
 }catch{}
},500);
timer.unref();
start();
