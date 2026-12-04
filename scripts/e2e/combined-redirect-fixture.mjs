import assert from "node:assert/strict";
import http from "node:http";
import {createRequire} from "node:module";
import {join} from "node:path";
import {attachPreviewTransport,submitLogin} from "./combined-preview-transport.mjs";

const require = createRequire(join(process.env.PLAYWRIGHT_HOME,"package.json"));
const {chromium}=require("playwright");
const token="synthetic-not-a-credential";
let previewOrigin,idpOrigin,callbacks=0,leaks=0;
const listen=async handler=>{
  const server=http.createServer(handler);
  await new Promise(resolve=>server.listen(0,"127.0.0.1",resolve));
  return {server,origin:"http://127.0.0.1:"+server.address().port};
};
const idp=await listen((req,res)=>{
  if(req.headers["x-vercel-trusted-oidc-idp-token"]) leaks++;
  if(req.url==="/login"){
    res.setHeader("content-type","text/html");
    res.end('<form action="/submit" method="post"><button type="submit">Sign in</button></form>');
  }else if(req.url==="/submit"){
    req.resume();
    res.writeHead(303,{location:previewOrigin+"/auth/callback?code=synthetic"});res.end();
  }else{res.writeHead(404);res.end();}
});
idpOrigin=idp.origin;
const preview=await listen((req,res)=>{
  if(req.headers["x-vercel-trusted-oidc-idp-token"]!==token){res.writeHead(401);res.end();return;}
  if(req.url==="/auth/login"){res.writeHead(302,{location:idpOrigin+"/login"});res.end();}
  else if(req.url==="/auth/callback?code=synthetic"){
    callbacks++;res.writeHead(302,{location:"/", "set-cookie":"session=synthetic; HttpOnly; SameSite=Lax"});res.end();
  }else if(req.url==="/"){res.end("fixture");}
  else{res.writeHead(404);res.end();}
});
previewOrigin=preview.origin;
let browser;
try{
  browser=await chromium.launch({headless:true});
  const context=await browser.newContext({serviceWorkers:"block"});
  const page=await context.newPage();
  const transport=await attachPreviewTransport(page,previewOrigin,async()=>token);
  await page.goto(previewOrigin+"/auth/login");
  assert.equal(new URL(page.url()).origin,idpOrigin);
  await submitLogin(page,transport,previewOrigin,()=>page.locator("button").click(),10_000);
  assert.equal(callbacks,1);
  assert.equal(leaks,0);
  assert.equal((await context.cookies(previewOrigin)).find(x=>x.name==="session")?.value,"synthetic");
  await page.goto(previewOrigin+"/auth/callback?code=synthetic").catch(()=>{});
  assert.equal(callbacks,1);
  assert.throws(()=>transport.assertSingleCallback(),/AUTH0_CALLBACK_DUPLICATE_OR_METHOD_REJECTED/);
  await context.close();
  console.log("PASS_COMBINED_REAL_CHROMIUM_REDIRECT_SINGLE_CALLBACK_NO_HEADER_LEAK");
}finally{
  await browser?.close();
  await Promise.all([preview.server,idp.server].map(s=>new Promise(resolve=>s.close(resolve))));
}
