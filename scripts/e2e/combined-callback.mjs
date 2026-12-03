import assert from "node:assert/strict";

// Register after the general Trusted Sources route: Playwright invokes the most
// recently registered matching route first. Never continue a callback request.
export async function captureCallbackOnce(page, origin, submit, timeoutMs=60_000) {
  let resolveCapture, rejectCapture, captured=false, timer;
  const ready=new Promise((resolve,reject)=>{resolveCapture=resolve;rejectCapture=reject;});
  const matches=url=>url.origin===origin && url.pathname==="/auth/callback";
  await page.route(matches, async route=>{
    if(captured){await route.fulfill({status:409});return;}
    captured=true;
    try{
      const request=route.request();
      const method=request.method();
      const postData=request.postData();
      if((method!=="GET" && method!=="POST") || (method==="POST" && typeof postData!=="string")){
        await route.fulfill({status:400});
        rejectCapture(new Error("AUTH0_CALLBACK_METHOD_OR_BODY_REJECTED"));
        return;
      }
      const record={url:request.url(),method,contentType:request.headers()["content-type"]||"",postData};
      // A local response completes browser navigation without forwarding the
      // authorization code. Only the caller may submit it to the exact origin.
      await route.fulfill({status:204});
      resolveCapture(record);
    }catch{
      rejectCapture(new Error("AUTH0_CALLBACK_INTERCEPTION_FAILED"));
      await route.abort().catch(()=>{});
    }
  });
  const timeout=new Promise((_,reject)=>{
    timer=setTimeout(()=>reject(new Error("AUTH0_CALLBACK_REQUEST_NOT_OBSERVED")),timeoutMs);
  });
  try{
    const [,record]=await Promise.all([Promise.resolve().then(submit),Promise.race([ready,timeout])]);
    return record;
  }finally{
    clearTimeout(timer);
    // Keep the blocking route active until page close; a second callback
    // must not reach the server after the captured request is submitted.
  }
}

export async function callbackSelftest(){
  let handler,matcher;
  const page={route:async(m,h)=>{matcher=m;handler=h;}};
  const origin="https://preview.example";
  const url=origin+"/auth/callback?code=synthetic";
  const statuses=[];
  const route={request:()=>({method:()=>"GET",url:()=>url,postData:()=>null,headers:()=>({})}),
    fulfill:async({status})=>{statuses.push(status);},
    continue:async()=>{throw new Error("ORIGINAL_CALLBACK_FORWARDED");},
    abort:async()=>{}};
  const result=await captureCallbackOnce(page,origin,async()=>{
    assert.equal(matcher(new URL(url)),true);
    assert.equal(matcher(new URL("https://other.example/auth/callback")),false);
    await handler(route);
    await handler(route);
  },1000);
  assert.equal(result.url,url);
  assert.equal(result.method,"GET");
  assert.deepEqual(statuses,[204,409]);
  const post={...route,request:()=>({method:()=>"POST",url:()=>origin+"/auth/callback",postData:()=>"code=synthetic",headers:()=>({"content-type":"application/x-www-form-urlencoded"})})};
  const postResult=await captureCallbackOnce(page,origin,async()=>handler(post),1000);
  assert.equal(postResult.postData,"code=synthetic");
  assert.equal(postResult.contentType,"application/x-www-form-urlencoded");
  await assert.rejects(captureCallbackOnce(page,origin,async()=>{},10),/AUTH0_CALLBACK_REQUEST_NOT_OBSERVED/);
  console.log("PASS_COMBINED_CALLBACK_SINGLE_SUBMISSION_SYNTHETIC");
}
