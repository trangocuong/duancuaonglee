import http from "node:http";
import os from "node:os";
import worker from "../../worker.js";
import { getCurrentUser } from "../routes/auth.js";
import { lanPeer } from "./lan-helpers.js";
import {rollWork} from "../modules/evaluation-work.js";
import {businessDateString} from "./helpers.js";

const maxBody=32*1024*1024;
export function createLanServer(DB) {
  const env={MES_URL:process.env.MES_URL,DB,LAN_MODE:true,REQUIRE_ADMIN_APPROVAL:true,SETUP_TOKEN:crypto.randomUUID()};
  let setupComplete=false;
  const peers=Object.values(os.networkInterfaces()).flat().filter(i=>i.family==="IPv4" && !i.internal);
  const streams=new Set();
  async function refresh(stream,heartbeat=false) {
    const {request,res}=stream;
    const user=await getCurrentUser(request,env);
    if(!user || user.id!==stream.id) {
      streams.delete(stream);
      return res.end("event: expired\\ndata: {}\\n\\n");
    }
    if(res.destroyed || res.writableEnded || res.writableNeedDrain) return;
    const pending=Number(user.pending_count);
    if(stream.count!==pending) {
      res.write("data: "+JSON.stringify({pending})+"\\n\\n");
      stream.count=pending;
    } else if(heartbeat) res.write(": keepalive\\n\\n");
  }
  function publish(heartbeat=false) {
    for(const stream of streams) refresh(stream,heartbeat).catch(()=>stream.res.destroy());
  }
  let lastDate="";
  async function rollover(){
    const today=businessDateString();
    if(today!==lastDate&&DB.atomicResponse){
      try{await rollWork(DB,today);lastDate=today}
      catch(error){console.error("Q-EVAL daily",error.message)}
    }
  }
  const pulse=setInterval(()=>{publish(true);void rollover()},20000);
  void rollover();
  pulse.unref();
  const server=http.createServer(async(req,res)=>{
    try {
      const ip=req.socket.remoteAddress || "";
      if(!lanPeer(ip,peers)) { res.writeHead(403); return res.end(); }
      if(!req.url.startsWith("/") || !req.headers.host) {res.writeHead(400);return res.end();}
      const headers=new Headers(req.headers);
      headers.delete("x-forwarded-for");
      headers.set("CF-Connecting-IP",ip.replace(/^::ffff:/,""));
      const chunks=[];
      let size=0;
      for await(const chunk of req) {
        size+=chunk.length;
        if(size>maxBody) {res.writeHead(413,{connection:"close"});return res.end();}
        chunks.push(chunk);
      }
      const request=new Request("http://"+req.headers.host+req.url,{
        method:req.method,headers,body:chunks.length && !["GET","HEAD"].includes(req.method)?Buffer.concat(chunks):undefined
      });
      const url=new URL(request.url);
      if(!setupComplete) setupComplete=!!await DB.prepare("SELECT id FROM techops_users LIMIT 1").first();
      if(!setupComplete && url.pathname!=="/api/version") {
        if(!["127.0.0.1","::1","::ffff:127.0.0.1"].includes(ip) ||
           !["localhost","127.0.0.1","[::1]"].includes(url.hostname)) {res.writeHead(403);return res.end();}
        if(url.pathname!=="/setup") {res.writeHead(303,{location:"/setup"});return res.end();}
      }
      if(req.method==="GET" && req.url==="/api/ops/events") {
        const user=await getCurrentUser(request,env);
        if(!user){res.writeHead(204);return res.end();}
        res.writeHead(200,{"content-type":"text/event-stream","cache-control":"no-store","x-content-type-options":"nosniff"});
        const stream={request,res,id:user.id};
        streams.add(stream);
        res.once("close",()=>streams.delete(stream));
        return await refresh(stream);
      }
      const response=await worker.fetch(request,env,{});
      const out=Object.fromEntries(response.headers);
      const cookies=response.headers.getSetCookie();
      if(cookies.length) out["set-cookie"]=cookies;
      const body=Buffer.from(await response.arrayBuffer());
      res.writeHead(response.status,out);
      res.end(body);
      if(!["GET","HEAD"].includes(req.method) && response.status<400 && /^\/(signup|logout|ops|admin\/users|daily-items|api\/user)(\/|$)/.test(req.url))
        publish();
    } catch(error) {
      if(!res.headersSent) res.writeHead(error instanceof TypeError ? 400 : 500);
      if(!res.destroyed) res.end();
      console.error("LAN request",error.message);
    }
  });
  server.on("close",()=>clearInterval(pulse));
  return server;
}
