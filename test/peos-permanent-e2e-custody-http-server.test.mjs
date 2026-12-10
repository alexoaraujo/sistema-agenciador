import {test} from "node:test";
import assert from "node:assert/strict";
import {request as httpRequest} from "node:http";
import {mkdtemp,rm,chmod} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {createCustodyPublisherHttpServer} from "../scripts/e2e/permanent-e2e-custody-http-server.mjs";
import {initializeCustodyLedgerDirectory} from "../scripts/e2e/permanent-e2e-custody-ledger-init.mjs";
const origin="https://custody.example.invalid";
function send(port,path,method="GET",headers={},body){
 return new Promise((resolve,reject)=>{
  const req=httpRequest({hostname:"127.0.0.1",port,path,method,headers:{Host:"custody.example.invalid",Connection:"close",...headers}},res=>{
   const chunks=[];res.on("data",x=>chunks.push(x));res.on("end",()=>resolve({status:res.statusCode,headers:res.headers,body:Buffer.concat(chunks).toString("utf8")}));
  });
  req.on("error",reject);if(body!==undefined)req.write(body);req.end();
 });
}
test("HTTP server exposes only health and custody POST, preserves canonical origin and bounds bodies",async t=>{
 let handled=0;
 const server=createCustodyPublisherHttpServer({origin,handler:async request=>{handled++;return new Response(JSON.stringify({url:request.url,body:await request.text()}),{headers:{"content-type":"application/json","cache-control":"no-store"}}),host:"127.0.0.1",port:0,maxBodyBytes:16});
 await new Promise((resolve,reject)=>{server.once("error",reject);server.listen(0,"127.0.0.1",resolve)});
 t.after(()=>new Promise(resolve=>server.close(resolve)));
 const port=server.address().port;
 const health=await send(port,"/healthz");assert.equal(health.status,200);assert.equal(JSON.parse(health.body).status,"ok");assert.equal(handled,0);
 const post=await send(port,"/v1/peos/custody-head","POST",{"content-type":"application/json",authorization:"Bearer synthetic"},"{}");
 assert.equal(post.status,200);assert.equal(JSON.parse(post.body).url,origin+"/v1/peos/custody-head");assert.equal(handled,1);
 assert.equal((await send(port,"/v1/peos/custody-head?x=1","POST",{"content-type":"application/json"},"{}")).status,404);
 assert.equal((await send(port,"/healthz","GET",{Host:"attacker.example"})).status,421);
 assert.equal((await send(port,"/v1/peos/custody-head","POST",{"content-type":"application/json","content-length":"17"},"x".repeat(17))).status,413);
 assert.equal(handled,1);
});
test("ledger initialization is explicit, private and non-destructive",async t=>{
 const root=await mkdtemp(join(tmpdir(),"peos-ledger-init-"));await chmod(root,0o700);t.after(()=>rm(root,{recursive:true,force:true}));
 const path=join(root,"ledger");
 const result=await initializeCustodyLedgerDirectory(path);assert.equal(result.result,"PASS_CUSTODY_LEDGER_INITIALIZATION_ONLY");
 await assert.rejects(initializeCustodyLedgerDirectory(path),/HOLD_CUSTODY_LEDGER_EXPLICIT_INITIALIZATION/);
});
