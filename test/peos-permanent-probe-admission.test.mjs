import {test} from "node:test";
import assert from "node:assert/strict";
import {scope,verifyReadback,verifyAuthorization,verifyConnection} from "../scripts/e2e/permanent-probe-admission.mjs";
import {permanentNeonProfile} from "../scripts/e2e/permanent-neon-contract.mjs";

const p=permanentNeonProfile("preview"),now=Date.parse("2026-12-09T18:20:00Z");
const expected={controller:"a".repeat(40),candidate:"b".repeat(40),deployment:"dpl_synthetic",runId:12,attempt:1};
const auth={version:1,purpose:"permanent-preview-probe-read-only",repository:scope.repository,environment:scope.environment,project:scope.project,alias:scope.alias,neonProject:scope.neonProject,neonBranch:scope.neonBranch,neonEndpoint:scope.neonEndpoint,database:scope.database,...expected,issuedAt:"2026-12-09T18:00:00Z",expiresAt:"2026-12-09T19:00:00Z",revoked:false};
const canonical=a=>JSON.stringify(Object.fromEntries(Object.keys(a).sort().map(k=>[k,a[k]])));
const raw=canonical(auth);
function fixture(){
 const deployment={id:expected.deployment,projectId:scope.project,readyState:"READY",target:null,url:"synthetic.vercel.app",meta:{githubCommitRef:"preview",githubCommitSha:expected.candidate,githubOrg:"alexoaraujo",githubRepo:"sistema-agenciador"}};
 return {executor:{GITHUB_REPOSITORY:scope.repository,GITHUB_EVENT_NAME:"workflow_dispatch",GITHUB_REF:"refs/heads/main",GITHUB_WORKFLOW_REF:scope.repository+"/"+scope.workflow+"@refs/heads/main",GITHUB_SHA:expected.controller,GITHUB_WORKFLOW_SHA:expected.controller,GITHUB_RUN_ID:"12",GITHUB_RUN_ATTEMPT:"1"},checkout:expected.controller,
 environment:{name:scope.environment,can_admins_bypass:false,deployment_branch_policy:{custom_branch_policies:true,protected_branches:false},protection_rules:[{type:"required_reviewers",prevent_self_review:false,reviewers:[{type:"User",reviewer:{id:325264809}}]}]},policies:{total_count:1,branch_policies:[{name:"main",type:"branch"}]},authorization:{value:raw},
 main:{ref:"refs/heads/main",object:{sha:expected.controller}},preview:{ref:"refs/heads/preview",object:{sha:expected.candidate}},
 run:{id:12,run_attempt:1,event:"workflow_dispatch",status:"in_progress",head_branch:"main",head_sha:expected.controller,path:scope.workflow,repository:{full_name:scope.repository},head_repository:{full_name:scope.repository}},deployment,originLookup:structuredClone(deployment),aliasLookup:{id:deployment.id},aliases:{aliases:[scope.alias]},
 neonBranch:{id:p.branch,project_id:p.project,parent_id:p.parent,name:"preview",default:false,current_state:"ready",expires_at:null},neonEndpoint:{id:p.endpoint,project_id:p.project,branch_id:p.branch,host:p.host,type:"read_write",disabled:false},
 roles:[{name:"agenciador_runtime_login",branch_id:p.branch,authentication_method:"password"},{name:"agenciador_concurrency_login",branch_id:p.branch,authentication_method:"no_login"}]};
}
test("readback sintético válido não autoriza execução real",()=>{assert.deepEqual(verifyReadback(fixture(),expected,raw,now),{result:"PASS_PERMANENT_PROBE_READBACK_CONTRACT_ONLY",operationalAdmission:"NOT_ATTESTED",liveExecutionAuthorized:false})});
for(const [name,mutate] of [
 ["executor PR",d=>d.executor.GITHUB_EVENT_NAME="pull_request"],
 ["workflow incorreto",d=>d.executor.GITHUB_WORKFLOW_REF="other"],
 ["executor divergente",d=>d.executor.GITHUB_WORKFLOW_SHA="c".repeat(40)],
 ["tentativa divergente",d=>d.executor.GITHUB_RUN_ATTEMPT="2"],
 ["bypass",d=>d.environment.can_admins_bypass=true],
 ["sem revisor",d=>d.environment.protection_rules=[]],
 ["revisor indevido",d=>d.environment.protection_rules[0].reviewers[0].reviewer.id=1],
 ["branch wildcard",d=>d.policies.branch_policies[0].name="*"],
 ["main mudou",d=>d.main.object.sha="c".repeat(40)],
 ["preview mudou",d=>d.preview.object.sha="c".repeat(40)],
 ["run encerrado",d=>d.run.status="completed"],
 ["autorização alterada",d=>d.authorization.value="{}"],
 ["deployment antigo",d=>d.deployment.meta.githubCommitSha="c".repeat(40)],
 ["projeto errado",d=>d.deployment.projectId="prj_other"],
 ["production",d=>d.deployment.target="production"],
 ["branch histórica",d=>d.deployment.meta.githubCommitRef="peos-postmerge-preview-main-20261208"],
 ["deployment não READY",d=>d.deployment.readyState="ERROR"],
 ["origem divergente",d=>d.originLookup.url="other.vercel.app"],
 ["alias mudou",d=>d.aliasLookup.id="dpl_other"],
 ["alias ausente",d=>d.aliases.aliases=[]],
 ["Neon errado",d=>d.neonBranch.project_id="shiny-waterfall-35503890"],
 ["Neon descartável",d=>d.neonBranch.expires_at="2026-12-09T19:00:00Z"],
 
 ["endpoint desabilitado",d=>d.neonEndpoint.disabled=true],
 ["concorrência inesperadamente LOGIN",d=>d.roles[1].authentication_method="password"],
 ["runtime NOLOGIN",d=>d.roles[0].authentication_method="no_login"],
 ["role de outra branch",d=>d.roles[0].branch_id="br-other"]
])test("rejeita "+name,()=>{const d=fixture();mutate(d);assert.throws(()=>verifyReadback(d,expected,raw,now))});
for(const [name,change] of Object.entries({revogada:{revoked:true},expirada:{expiresAt:"2026-12-09T18:19:00Z"},futura:{issuedAt:"2026-12-09T18:21:00Z"},longa:{expiresAt:"2026-12-09T19:00:01Z"},limite:{expiresAt:"2026-12-09T18:25:00Z"},escopo:{purpose:"e2e"},sha:{candidate:"c".repeat(40)},attempt:{attempt:2},extra:{unknown:true}}))test("rejeita autorização "+name,()=>{const a=canonical({...auth,...change});assert.throws(()=>verifyAuthorization(a,a,expected,now))});
test("rejeita JSON não canônico ou duplicado",()=>{for(const a of [JSON.stringify(auth,null,2),raw.replace("{",'{"version":1,')])assert.throws(()=>verifyAuthorization(a,a,expected,now))});
for(const purpose of ["runtime","concurrency"]){const role="agenciador_runtime_login",url="postgresql://"+role+":synthetic@"+p.host+"/agenciador?sslmode=verify-full&channel_binding=require";test("formato "+purpose,()=>{assert.equal(verifyConnection(purpose,url).result,"PASS_CONNECTION_FORMAT_ONLY");for(const bad of [url.replace(p.host,p.host+":5432"),url.replace(p.host,"example.invalid"),url.replace("/agenciador?","/agenciador_db?"),url.replace(role,"agenciador_owner"),url.replace("verify-full","require"),url.replace("channel_binding=require","channel_binding=prefer"),url+"&sslmode=verify-full",url+"&options=x",url+"#",url.replace("synthetic","%0A"),url.replace(p.host,p.host.replace(".c-2","-pooler.c-2"))])assert.throws(()=>verifyConnection(purpose,bad),/CONNECTION_REJECTED/)})}
test("rejeita role de concorrência NOLOGIN como URL",()=>{const url="postgresql://agenciador_concurrency_login:synthetic@"+p.host+"/agenciador?sslmode=verify-full&channel_binding=require";assert.throws(()=>verifyConnection("concurrency",url),/CONNECTION_REJECTED/)})

test("aceita expires_at omitido pelo Neon para branch permanente",()=>{const d=fixture();delete d.neonBranch.expires_at;assert.equal(verifyReadback(d,expected,raw,now).result,"PASS_PERMANENT_PROBE_READBACK_CONTRACT_ONLY")});
