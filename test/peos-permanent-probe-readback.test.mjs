import {test} from "node:test";
import assert from "node:assert/strict";
import {scope} from "../scripts/e2e/permanent-probe-admission.mjs";
import {readPermanentProbe} from "../scripts/e2e/permanent-probe-readback.mjs";
import {permanentNeonProfile} from "../scripts/e2e/permanent-neon-contract.mjs";

const p=permanentNeonProfile("preview"),now=Date.parse("2026-12-09T18:20:00Z");
const x={controller:"a".repeat(40),candidate:"b".repeat(40),deployment:"dpl_synthetic",runId:12,attempt:1};
const KEY="PEOS_PERMANENT_PROBE_AUTHORIZATION";
const a={version:1,purpose:"permanent-preview-probe-read-only",repository:scope.repository,environment:scope.environment,project:scope.project,alias:scope.alias,neonProject:scope.neonProject,neonBranch:scope.neonBranch,neonEndpoint:scope.neonEndpoint,database:scope.database,...x,issuedAt:"2026-12-09T18:00:00Z",expiresAt:"2026-12-09T19:00:00Z",revoked:false};
const raw=JSON.stringify(Object.fromEntries(Object.keys(a).sort().map(k=>[k,a[k]])));
const env={GITHUB_REPOSITORY:scope.repository,GITHUB_EVENT_NAME:"workflow_dispatch",GITHUB_REF:"refs/heads/main",GITHUB_WORKFLOW_REF:scope.repository+"/"+scope.workflow+"@refs/heads/main",GITHUB_SHA:x.controller,GITHUB_WORKFLOW_SHA:x.controller,GITHUB_RUN_ID:"12",GITHUB_RUN_ATTEMPT:"1",[KEY]:raw,PEOS_GITHUB_READ_TOKEN:"synthetic-gh",VERCEL_READ_TOKEN:"synthetic-vc",AGENCY_P2_NEON_METADATA_TOKEN:"synthetic-neon"};
const g="/repos/"+scope.repository,h=g+"/environments/"+scope.environment,n="/api/v2/projects/"+p.project;
const dep={id:x.deployment,projectId:scope.project,readyState:"READY",target:null,url:"synthetic.vercel.app",meta:{githubCommitRef:"preview",githubCommitSha:x.candidate,githubOrg:"alexoaraujo",githubRepo:"sistema-agenciador"}};
function data(){return new Map([
 [g+"/git/ref/heads/main",{ref:"refs/heads/main",object:{sha:x.controller}}],
 [g+"/git/ref/heads/preview",{ref:"refs/heads/preview",object:{sha:x.candidate}}],
 [h,{name:scope.environment,can_admins_bypass:false,deployment_branch_policy:{custom_branch_policies:true,protected_branches:false},protection_rules:[{type:"required_reviewers",prevent_self_review:false,reviewers:[{type:"User",reviewer:{id:325264809}}]}]}],
 [h+"/deployment-branch-policies",{total_count:1,branch_policies:[{name:"main",type:"branch"}]}],
 [g+"/actions/runs/12",{id:12,run_attempt:1,event:"workflow_dispatch",status:"in_progress",head_branch:"main",head_sha:x.controller,path:scope.workflow,repository:{full_name:scope.repository},head_repository:{full_name:scope.repository}}],
 [h+"/variables/"+KEY,{name:KEY,value:raw}],
 ["/v13/deployments/"+x.deployment,structuredClone(dep)],
 ["/v13/deployments/"+dep.url,structuredClone(dep)],
 ["/v13/deployments/"+scope.alias,structuredClone(dep)],
 ["/v2/deployments/"+x.deployment+"/aliases",{aliases:[scope.alias]}],
 [n+"/branches/"+p.branch,{branch:{id:p.branch,project_id:p.project,parent_id:p.parent,name:"preview",default:false,current_state:"ready",expires_at:null}}],
 [n+"/endpoints/"+p.endpoint,{endpoint:{id:p.endpoint,project_id:p.project,branch_id:p.branch,host:p.host,type:"read_write",disabled:false}}],
 ["/v9/projects/"+scope.project+"/env",{envs:[
 ...Object.entries({PEOS_PREVIEW_BUILD_APPROVED_SHA:x.candidate,APP_BASE_URL:"https://"+scope.alias,AGENCY_RUNTIME_PROFILE:"permanent-preview",AGENCY_OPERATIONAL_API_ENABLED:"false",AGENCY_OPERATIONAL_BRANCH_ID:p.branch,AGENCY_OPERATIONAL_ENDPOINT_ID:p.endpoint,AGENCY_DB_HOST:p.host,AGENCY_OPERATIONAL_DB_HOST:p.host,AUTH0_DOMAIN:"synthetic.auth0.com",AUTH0_ISSUER:"https://synthetic.auth0.com/",AGENCY_OWNER_SUB:"synthetic|owner"}).map(([key,value])=>({key,value,type:"plain",gitBranch:"preview",target:["preview"]})),
 ...["DATABASE_URL","AUTH0_CLIENT_ID","AUTH0_CLIENT_SECRET","AUTH0_SECRET"].map(key=>({key,type:"sensitive",gitBranch:"preview",target:["preview"]}))]}],
 [n+"/branches/"+p.branch+"/roles",{roles:[{name:"agenciador_runtime_login",branch_id:p.branch,authentication_method:"password",password:"synthetic-never-return"},{name:"agenciador_concurrency_login",branch_id:p.branch,authentication_method:"no_login"}]}]
 ])}
function mock(change=()=>undefined){
 const records=[],map=data(),counts=new Map();
 const fetcher=async(url,options)=>{
  const u=new URL(url),path=u.pathname;
  const providers={"api.github.com":"synthetic-gh","api.vercel.com":"synthetic-vc","console.neon.tech":"synthetic-neon"};
  assert.equal(u.protocol,"https:");assert.ok(providers[u.hostname]);assert.equal(options.headers.Authorization,"Bearer "+providers[u.hostname]);assert.equal(options.method,"GET");assert.equal(options.redirect,"error");assert.equal(options.cache,"no-store");assert.ok(options.signal);
  if(u.hostname==="api.vercel.com")assert.equal(u.searchParams.get("teamId"),"team_oZwyOnhX8Gfx4JNflFubUelo");
  if(path.endsWith("/env"))assert.equal(u.searchParams.get("decrypt"),"false");
  assert.ok(map.has(path),"rota não prevista");
  records.push(path);const count=(counts.get(path)??0)+1;counts.set(path,count);
  const value=structuredClone(map.get(path)),override=change(path,count,value);
  return override instanceof Response?override:new Response(JSON.stringify(override??value),{headers:{"content-type":"application/json"}});
 };
 return {records,fetcher};
}
const run=(m,e=env,clock=()=>now)=>readPermanentProbe(e,x.controller,x,{fetcher:m.fetcher,clock});
const reject=async p=>assert.rejects(p,err=>err.message==="HOLD_PERMANENT_PROBE_READBACK");
test("dois readbacks independentes com GET e tokens separados, sem admissão",async()=>{
 const m=mock();assert.deepEqual(await run(m),{result:"PASS_PERMANENT_PROBE_TRANSPORT_READBACK_ONLY",operationalAdmission:"NOT_ATTESTED",liveExecutionAuthorized:false});
 assert.equal(m.records.length,28);assert.equal(new Set(m.records).size,14);
});
for(const [name,change] of [
 ["HTTP 403",(path)=>path===h?new Response("synthetic-secret",{status:403}):undefined],
 ["redirecionamento",(path)=>path===h?new Response(null,{status:302,headers:{location:"https://example.invalid/"}}):undefined],
 ["JSON inválido",(path)=>path===h?new Response("{",{headers:{"content-type":"application/json"}}):undefined],
 ["conteúdo inesperado",(path)=>path===h?new Response("{}"):undefined],
 ["tamanho declarado excessivo",(path)=>path===h?new Response("{}",{headers:{"content-type":"application/json","content-length":"1048577"}}):undefined],
 ["tamanho real excessivo",(path)=>path===h?new Response("x".repeat(1048577),{headers:{"content-type":"application/json"}}):undefined],
 ["paginação de alias",(path,count,v)=>path.includes("/aliases")?{...v,pagination:{next:1}}:undefined],
 ["alias aponta outro deployment",(path,count,v)=>path.endsWith(scope.alias)?{...v,id:"dpl_other"}:undefined],
 ["origem maliciosa",(path,count,v)=>path.endsWith(x.deployment)?{...v,url:"evil.example/path"}:undefined],
 ["role duplicada",(path,count,v)=>path.endsWith("/roles")?{roles:[...v.roles,{...v.roles[0],authentication_method:"no_login"}]}:undefined],
 ["autorização de outra variável",(path,count,v)=>path.endsWith(KEY)?{...v,name:"OTHER"}:undefined],
 ["revogação entre leituras",(path,count,v)=>path.endsWith(KEY)&&count===2?{...v,value:raw.replace('"revoked":false','"revoked":true')}:undefined],
 ["SHA alterado entre leituras",(path,count,v)=>path.endsWith("/heads/preview")&&count===2?{...v,object:{sha:"c".repeat(40)}}:undefined],
 ["runtime NOLOGIN entre leituras",(path,count,v)=>path.endsWith("/roles")&&count===2?{roles:v.roles.map(r=>r.name==="agenciador_runtime_login"?{...r,authentication_method:"no_login"}:r)}:undefined],
 ["concorrência inesperadamente LOGIN",(path,count,v)=>path.endsWith("/roles")&&count===2?{roles:v.roles.map(r=>r.name==="agenciador_concurrency_login"?{...r,authentication_method:"password"}:r)}:undefined]
])test("rejeita "+name,async()=>{await reject(run(mock(change)))});
test("sem token, executor inválido ou autorização ausente não há rede",async()=>{for(const delta of [{VERCEL_READ_TOKEN:""},{GITHUB_REF:"refs/heads/development"},{[KEY]:""}]){const m=mock();await reject(run(m,{...env,...delta}));assert.equal(m.records.length,0)}});
test("origem maliciosa não chega às consultas de URL ou alias",async()=>{const m=mock((path,count,v)=>path.endsWith(x.deployment)?{...v,url:"evil.example/path"}:undefined);await reject(run(m));assert.ok(!m.records.includes("/v13/deployments/"+scope.alias))});
test("expiração durante as leituras é rejeitada",async()=>{let calls=0;await reject(run(mock(),env,()=>++calls===1?now:Date.parse("2026-12-09T19:00:00Z")))});
test("erro de transporte não revela detalhes",async()=>{await reject(readPermanentProbe(env,x.controller,x,{fetcher:async()=>{throw Error("synthetic-secret")},clock:()=>now}))});

test("rejeita inventário alterado na segunda leitura",async()=>{await reject(run(mock((path,count,v)=>path.endsWith("/env")&&count===2?{envs:v.envs.map(e=>e.key==="AGENCY_OPERATIONAL_API_ENABLED"?{...e,value:"true"}:e)}:undefined)))});
