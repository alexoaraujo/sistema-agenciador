import assert from "node:assert/strict";

const headerName = "x-vercel-trusted-oidc-idp-token";

// CDP intercepts each request in a redirect chain. Header overrides are
// request-local, unlike Playwright route.continue header overrides.
export async function attachPreviewTransport(page, origin, getToken) {
  const expected = new URL(origin);
  if (expected.origin !== origin || expected.username || expected.password ||
      !(expected.protocol === "https:" ||
        (expected.protocol === "http:" && expected.hostname === "127.0.0.1"))) {
    throw new Error("VERIFIED_PREVIEW_URL_REJECTED");
  }
  const session = await page.context().newCDPSession(page);
  let count = 0;
  let failure = null;
  session.on("Fetch.requestPaused", async ({requestId, request}) => {
    try {
      const url = new URL(request.url);
      if (url.origin !== origin) {
        // Defense in depth: never forward the trusted header to another origin.
        const headers = Object.entries(request.headers).filter(([k]) => k.toLowerCase() !== headerName)
          .map(([name,value]) => ({name,value:String(value)}));
        await session.send("Fetch.continueRequest", {requestId,headers});
        return;
      }
      if (url.pathname === "/auth/callback") {
        if (count !== 0 || !["GET","POST"].includes(request.method)) {
          failure = "AUTH0_CALLBACK_DUPLICATE_OR_METHOD_REJECTED";
          await session.send("Fetch.failRequest", {requestId,errorReason:"BlockedByClient"});
          return;
        }
        count++;
      }
      const token = await getToken();
      if (typeof token !== "string" || !token) throw new Error("VERCEL_TRUSTED_SOURCE_TOKEN_MISSING");
      const headers = Object.entries(request.headers).filter(([k]) => k.toLowerCase() !== headerName)
        .map(([name,value]) => ({name,value:String(value)}));
      headers.push({name:headerName,value:token});
      await session.send("Fetch.continueRequest", {requestId,headers});
    } catch {
      failure ||= "PREVIEW_TRANSPORT_FAILED";
      await session.send("Fetch.failRequest", {requestId,errorReason:"BlockedByClient"}).catch(()=>{});
    }
  });
  await session.send("Fetch.enable", {patterns:[{urlPattern:origin+"/*",requestStage:"Request"}]});
  return {assertSingleCallback() {
    if (failure) throw new Error(failure);
    if (count !== 1) throw new Error("AUTH0_CALLBACK_REQUEST_NOT_OBSERVED");
  }, failure:()=>failure};
}

export async function submitLogin(page, transport, origin, submit, timeout=60_000) {
  let response;
  try {
    [response] = await Promise.all([
      page.waitForResponse(r => {
        const url = new URL(r.url());
        return url.origin === origin && url.pathname === "/auth/callback";
      }, {timeout}),
      Promise.resolve().then(submit),
    ]);
  } catch {
    throw new Error(transport.failure() || "AUTH0_CALLBACK_REQUEST_NOT_OBSERVED");
  }
  transport.assertSingleCallback();
  if (response.status() >= 400 || response.status() < 200) {
    throw new Error("AUTH0_CALLBACK_HTTP_FAILED_" + response.status());
  }
  await page.waitForURL(url => url.origin === origin && url.pathname !== "/auth/callback", {timeout:30_000});
  transport.assertSingleCallback();
  return response;
}

// Mock CDP protocol test: exact-origin header, duplicate refusal, other-origin
// stripping and a transport failure never echo arbitrary data.
export async function transportSelftest() {
  let handler;
  const calls=[];
  const session={on:(_,h)=>{handler=h;},send:async(method,args)=>{calls.push({method,args});}};
  const origin="https://preview.example";
  const page={context:()=>({newCDPSession:async()=>session})};
  const t=await attachPreviewTransport(page,origin,async()=>"synthetic");
  const send=(requestId,url,method="GET",headers={})=>handler({requestId,request:{url,method,headers}});
  await send("1",origin+"/auth/login");
  await send("2","https://idp.example/login","GET",{[headerName]:"stale"});
  await send("3",origin+"/auth/callback?code=synthetic");
  t.assertSingleCallback();
  await send("4",origin+"/auth/callback?code=duplicate");
  assert.equal(calls[0].args.patterns[0].urlPattern,origin+"/*");
  assert.equal(calls[1].args.headers.find(x=>x.name===headerName).value,"synthetic");
  assert.equal(calls[2].args.headers.some(x=>x.name===headerName),false);
  assert.equal(calls[3].args.headers.find(x=>x.name===headerName).value,"synthetic");
  assert.equal(calls[4].method,"Fetch.failRequest");
  assert.throws(()=>t.assertSingleCallback(),/AUTH0_CALLBACK_DUPLICATE_OR_METHOD_REJECTED/);
  console.log("PASS_COMBINED_CDP_TRANSPORT_SYNTHETIC");
}
