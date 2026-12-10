import {test} from "node:test";
import assert from "node:assert/strict";
import {withTemporaryNonOwner} from "../scripts/e2e/permanent-e2e-auth0-user.mjs";
const e={AUTH0_DOMAIN:"web-sistema-agenciador.us.auth0.com",AGENCY_OWNER_SUB:"auth0|owner",AUTH0_E2E_MGMT_CLIENT_ID:"synthetic-m2m",AUTH0_E2E_MGMT_CLIENT_SECRET:"synthetic-secret",AUTH0_CLIENT_ID:"synthetic-web",AUTH0_E2E_CONNECTION:"synthetic-connection",AUTH0_E2E_EMAIL_DOMAIN:"example.invalid",GITHUB_RUN_ID:"12",GITHUB_RUN_ATTEMPT:"1"};
function fixture(change={}){
 let user,deleted=false;
 const calls=[],journal=[];
 const json=(v,status=200)=>new Response(JSON.stringify(v),{status,headers:{"content-type":"application/json"}});
 const fetcher=async(url,o)=>{
  const u=new URL(url);assert.equal(u.origin,"https://"+e.AUTH0_DOMAIN);assert.equal(o.redirect,"error");calls.push([u.pathname,o.method]);
  if(u.pathname==="/oauth/token")return json({access_token:"synthetic-token",token_type:"Bearer",scope:change.scope??"read:users create:users delete:users"});
  assert.equal(o.headers.Authorization,"Bearer synthetic-token");
  if(u.pathname==="/api/v2/users"&&o.method==="POST"){
   const body=JSON.parse(o.body);user={user_id:"auth0|temporary",email:body.email,app_metadata:body.app_metadata,identities:[{provider:"auth0",connection:body.connection}]};
   if(change.ambiguous)throw Error("synthetic-secret");
   return json(user,201);
  }
  if(u.pathname==="/api/v2/users-by-email")return json(user?[user]:[]);
  if(o.method==="DELETE"){deleted=true;return new Response(null,{status:204})}
  if(deleted)return new Response(null,{status:404});
  return json(change.owner?{...user,user_id:e.AGENCY_OWNER_SUB}:change.wrongId?{...user,user_id:"auth0|other-temporary"}:change.marker?{...user,app_metadata:{peos_e2e_marker:"other"}}:user);
 };
 const options={guard:async()=>{},journal:async v=>journal.push(v),operation:async c=>{assert.ok(c.password.length>32);if(change.operation)throw Error("synthetic-secret");return "synthetic-receipt"},fetcher};
 return {calls,journal,options};
}
test("cria, usa, exclui e verifica ausência do usuário exato",async()=>{
 const f=fixture(),r=await withTemporaryNonOwner(e,f.options);assert.equal(r.temporaryUserCleanup,"PASS");assert.equal(r.operationalAdmission,"NOT_ATTESTED");assert.equal(f.calls.filter(v=>v[1]==="DELETE").length,1);assert.equal(f.journal.at(-1).phase,"AUTH0_DELETED_AND_ABSENT");assert.ok(!JSON.stringify(f.journal).includes("password"));
});
for(const name of ["ambiguous","operation"])test("falha "+name+" limpa usuário e mantém HOLD",async()=>{const f=fixture({[name]:true});await assert.rejects(withTemporaryNonOwner(e,f.options),{message:"HOLD_TEMPORARY_AUTH0_USER_OR_CLEANUP"});assert.equal(f.calls.filter(v=>v[1]==="DELETE").length,1)});
for(const change of [{owner:true},{wrongId:true},{marker:true},{scope:"read:users create:users delete:users update:users"}])test("não exclui identidade divergente ou escopo excessivo",async()=>{const f=fixture(change);await assert.rejects(withTemporaryNonOwner(e,f.options),/HOLD_TEMPORARY_AUTH0_USER_OR_CLEANUP/);assert.equal(f.calls.filter(v=>v[1]==="DELETE").length,0)});

test("journal falho antes da criação impede POST e recuperação remota",async()=>{
 const f=fixture();
 f.options.journal=async()=>{throw Error("synthetic fsync failure")};
 await assert.rejects(withTemporaryNonOwner(e,f.options),/HOLD_TEMPORARY_AUTH0_USER_OR_CLEANUP/);
 assert.deepEqual(f.calls,[["/oauth/token","POST"]]);
});
test("guard revogado durante fsync impede criação e cleanup remoto",async()=>{
 const f=fixture();let persisted=false,operations=0;
 f.options.journal=async v=>{f.journal.push(v);persisted=true};
 f.options.guard=async()=>{if(persisted)throw Error("synthetic authorization expired")};
 f.options.operation=async()=>{operations++};
 await assert.rejects(withTemporaryNonOwner(e,f.options),/HOLD_TEMPORARY_AUTH0_USER_OR_CLEANUP/);
 assert.deepEqual(f.calls,[["/oauth/token","POST"]]);
 assert.equal(operations,0);
 assert.deepEqual(f.journal.map(v=>v.phase),["AUTH0_CREATE_INTENT"]);
});

test("GET por ID divergente não permite uso nem exclusão do usuário",async()=>{
 const f=fixture({wrongId:true});let operations=0;
 f.options.operation=async()=>{operations++};
 await assert.rejects(withTemporaryNonOwner(e,f.options),/HOLD_TEMPORARY_AUTH0_USER_OR_CLEANUP/);
 assert.equal(operations,0);assert.equal(f.calls.filter(v=>v[1]==="DELETE").length,0);
 assert.equal(f.journal.at(-1).phase,"AUTH0_CREATED");
});
