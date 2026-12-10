import assert from "node:assert/strict";

const header = "x-vercel-trusted-oidc-idp-token";
const callbackPath = "/auth/callback";

// CDP request-stage interception runs on each redirect hop. Never use
// page.route or global extra headers for an origin-scoped credential.
export async function attachCallbackBoundary(context, page, origin, getToken) {
  const session = await context.newCDPSession(page);
  let armed = false;
  let forwarded = false;
  let failed = false;
  let resolveCallback;
  let rejectCallback;
  let callback;
  const onPaused = async event => {
    const {requestId, request, resourceType} = event;
    try {
      const url = new URL(request.url);
      const isPreview = url.origin === origin;
      const isCallback = isPreview && url.pathname === callbackPath;
      if (isCallback && (!armed || forwarded || resourceType !== "Document" ||
          !["GET","POST"].includes(request.method))) {
        await session.send("Fetch.fulfillRequest",{requestId,responseCode:409,responsePhrase:"Conflict",responseHeaders:[{name:"Content-Type",value:"text/plain; charset=utf-8"},{name:"Cache-Control",value:"no-store"},{name:"Content-Length",value:"25"}],body:Buffer.from("PEOS_CALLBACK_NOT_ALLOWED","utf8").toString("base64")});
        return;
      }
      if (isCallback) forwarded = true;
      const headers = Object.entries(request.headers || {})
        .filter(([name]) => name.toLowerCase() !== header)
        .map(([name,value]) => ({name,value:String(value)}));
      if (isPreview) {
        const token = await getToken();
        if (typeof token !== "string" || !token) throw new Error("TOKEN_MISSING");
        headers.push({name:header,value:token});
      }
      // Header overrides are scoped to this hop, not subsequent redirects.
      await session.send("Fetch.continueRequest",{requestId,headers});
      if (isCallback) resolveCallback(request.method);
    } catch {
      failed = true;
      if (armed) rejectCallback(new Error("AUTH0_CALLBACK_INTERCEPTION_FAILED"));
      await session.send("Fetch.failRequest",{requestId,errorReason:"Failed"}).catch(()=>{});
    }
  };
  session.on("Fetch.requestPaused",onPaused);
  await session.send("Fetch.enable",{patterns:[{urlPattern:"*",requestStage:"Request"}]});
  return {
    async submitOnce(submit, timeoutMs=60_000) {
      if (armed || forwarded || failed) throw new Error("AUTH0_CALLBACK_INTERCEPTION_FAILED");
      armed = true;
      callback = new Promise((resolve,reject)=>{resolveCallback=resolve;rejectCallback=reject;});
      const response = page.waitForResponse(r=>{
        const url = new URL(r.url());
        return url.origin===origin && url.pathname===callbackPath;
      },{timeout:timeoutMs}).catch(()=>{throw new Error("AUTH0_CALLBACK_REQUEST_NOT_OBSERVED");});
      let timer;
      const timeout = new Promise((_,reject)=>{
        timer=setTimeout(()=>reject(new Error("AUTH0_CALLBACK_REQUEST_NOT_OBSERVED")),timeoutMs);
      });
      try {
        const [,method,result] = await Promise.all([
          Promise.resolve().then(submit),
          Promise.race([callback,timeout]),
          response,
        ]);
        if (failed || !forwarded) throw new Error("AUTH0_CALLBACK_INTERCEPTION_FAILED");
        return {method,status:result.status()};
      } finally { clearTimeout(timer); }
    },
  };
}

// A mock validates one-time admission and per-hop header boundaries. A real
// Chromium loopback redirect test additionally runs in the PR contract job.
export async function callbackSelftest(){
  let handler;
  const calls=[];
  const origin="https://preview.example";
  const session={on:(event,h)=>{assert.equal(event,"Fetch.requestPaused");handler=h;},
    send:async(method,args)=>{calls.push({method,args});}};
  const page={waitForResponse:async()=>({status:()=>302})};
  const gate=await attachCallbackBoundary({newCDPSession:async()=>session},page,origin,async()=>"synthetic-token");
  const request=(url,id,method="GET")=>({requestId:id,resourceType:"Document",request:{url,method,headers:{[header]:"stale",Accept:"text/html"}}});
  await handler(request("https://idp.example/authorize","1"));
  assert.equal(calls.at(-1).args.headers.some(h=>h.name===header),false);
  await handler(request(origin+"/auth/callback","2"));
  assert.equal(calls.at(-1).args.responseCode,409);
  const result=await gate.submitOnce(async()=>{
    await handler(request(origin+"/auth/callback?code=synthetic","3","POST"));
    assert.equal(calls.at(-1).args.headers.find(h=>h.name===header).value,"synthetic-token");
    await handler(request(origin+"/auth/callback?code=synthetic","4"));
    assert.equal(calls.at(-1).args.responseCode,409);
  },1000);
  assert.deepEqual(result,{method:"POST",status:302});
  await assert.rejects(gate.submitOnce(async()=>{}),/AUTH0_CALLBACK_INTERCEPTION_FAILED/);
  console.log("PASS_COMBINED_CALLBACK_SINGLE_SUBMISSION_SYNTHETIC");
}
