import assert from "node:assert/strict";
import {createServer} from "node:http";
import {launchPreparedChromium} from "./permanent-e2e-chromium-launcher.mjs";
import {attachCallbackBoundary} from "./combined-callback.mjs";

const header="x-vercel-trusted-oidc-idp-token";
const token="synthetic-preview-token";
let previewOrigin,idpOrigin,mode,callbacks=0,leaked=0,missing=0,methodSeen;
const listen=server=>new Promise(resolve=>server.listen(0,"127.0.0.1",()=>resolve("http://127.0.0.1:"+server.address().port)));
const preview=createServer((req,res)=>{
  if(req.headers[header]!==token) missing++;
  if(req.url==="/login"){res.writeHead(302,{location:idpOrigin+"/login"}).end();return;}
  if(req.url.startsWith("/auth/callback")){
    callbacks++;methodSeen=req.method;req.resume();
    req.on("end",()=>res.writeHead(303,{location:"/done","set-cookie":"session=synthetic; Path=/; HttpOnly"}).end());
    return;
  }
  res.writeHead(200,{"content-type":"text/plain"}).end(req.headers.cookie?.includes("session=synthetic")?"session":"none");
});
const idp=createServer((req,res)=>{
  if(req.headers[header]) leaked++;
  if(req.url==="/login"){
    res.writeHead(200,{"content-type":"text/html"}).end('<form method="post" action="/submit"><input name="synthetic" value="value"><button type="submit">Continue</button></form>');return;
  }
  req.resume();
  req.on("end",()=>res.writeHead(mode==="POST"?307:303,{location:previewOrigin+"/auth/callback?code=synthetic"}).end());
});
let browser;
try{
  previewOrigin=await listen(preview);idpOrigin=await listen(idp);
  browser=await launchPreparedChromium();
  for(mode of ["GET","POST"]){
    callbacks=0;leaked=0;missing=0;
    const context=await browser.newContext({serviceWorkers:"block"});
    try{
      const page=await context.newPage();
      const boundary=await attachCallbackBoundary(context,page,previewOrigin,async()=>token);
      await page.goto(previewOrigin+"/login");
      assert.equal(new URL(page.url()).origin,idpOrigin);
      const result=await boundary.submitOnce(()=>page.getByRole("button",{name:"Continue"}).click(),15000);
      assert.equal(result.method,mode);assert.equal(result.status,303);
      await page.waitForURL(previewOrigin+"/done");
      assert.equal(await page.locator("body").innerText(),"session");
      assert.equal(callbacks,1);assert.equal(methodSeen,mode);
      const duplicate=await page.goto(previewOrigin+"/auth/callback?code=duplicate");
      assert.equal(duplicate.status(),409);
      assert.equal(await duplicate.text(),"PEOS_CALLBACK_NOT_ALLOWED");
      assert.equal(duplicate.headers()["cache-control"],"no-store");
      assert.equal(callbacks,1);assert.equal(leaked,0);assert.equal(missing,0);
    }finally{await context.close();}
  }
  console.log("PASS_PERMANENT_CHROMIUM_LAUNCHER_REDIRECT_CALLBACK_GET_POST_TOKEN_SCOPE");
}finally{
  await browser?.close();
  await Promise.all([new Promise(r=>preview.close(r)),new Promise(r=>idp.close(r))]);
}
