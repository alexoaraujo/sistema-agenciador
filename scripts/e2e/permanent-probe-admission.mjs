// Contrato offline do futuro Probe permanente; não contém transporte, SQL ou modo live.
import { permanentNeonProfile, verifyPermanentNeonReadback } from "./permanent-neon-contract.mjs";

const profile=permanentNeonProfile("preview");
export const scope=Object.freeze({
 repository:"alexoaraujo/sistema-agenciador", environment:"AGENCY-P2-Permanent-Preview-Probe",
 workflow:".github/workflows/peos-permanent-preview-probe.yml",
 project:"prj_I7D83LpNZQRk3i2ljbeiCFNqTCkx", alias:"sistema-agenciador-peos-p2-git-preview-aoa4.vercel.app",
 neonProject:profile.project, neonBranch:profile.branch, neonEndpoint:profile.endpoint,
 database:profile.database
});
const need=(condition,code)=>{if(!condition)throw new Error(code)};
const sha=v=>typeof v==="string"&&/^[a-f0-9]{40}$/.test(v);
const id=v=>Number.isSafeInteger(v)&&v>0;
const deploymentId=v=>typeof v==="string"&&/^dpl_[A-Za-z0-9]+$/.test(v);
const fields=["version","purpose","repository","environment","controller","candidate","deployment","project","alias","neonProject","neonBranch","neonEndpoint","database","runId","attempt","issuedAt","expiresAt","revoked"].sort();
const instant=v=>typeof v==="string"&&/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/.test(v)&&Number.isFinite(Date.parse(v))&&new Date(Date.parse(v)).toISOString()===v.replace("Z",".000Z")?Date.parse(v):NaN;

export function verifyExecutor(e,checkout,expected) {
 need(e?.GITHUB_REPOSITORY===scope.repository&&e.GITHUB_EVENT_NAME==="workflow_dispatch"&&e.GITHUB_REF==="refs/heads/main"&&e.GITHUB_WORKFLOW_REF===scope.repository+"/"+scope.workflow+"@refs/heads/main","EXECUTOR_SCOPE_REJECTED");
 need(sha(checkout)&&checkout===expected?.controller&&e.GITHUB_SHA===checkout&&e.GITHUB_WORKFLOW_SHA===checkout,"EXECUTOR_SHA_REJECTED");
 need(id(expected.runId)&&id(expected.attempt)&&e.GITHUB_RUN_ID===String(expected.runId)&&e.GITHUB_RUN_ATTEMPT===String(expected.attempt),"EXECUTOR_RUN_REJECTED");
}
export function verifyProtection(environment,policies) {
 const rules=environment?.protection_rules;
 need(environment?.name===scope.environment&&environment.can_admins_bypass===false&&Array.isArray(rules)&&rules.every(r=>["required_reviewers","branch_policy","wait_timer"].includes(r?.type))&&rules.filter(r=>r.type==="branch_policy").length<=1,"PROTECTION_REJECTED");
 const reviewers=rules.filter(r=>r.type==="required_reviewers"),timers=rules.filter(r=>r.type==="wait_timer");
 need(reviewers.length===1&&reviewers[0].prevent_self_review===false&&reviewers[0].reviewers?.length===1&&reviewers[0].reviewers[0].type==="User"&&reviewers[0].reviewers[0].reviewer?.id===325264809,"REVIEWER_REJECTED");
 // Este novo ambiente não substitui o Environment de pré-promoção com timer nativo de 60 minutos.
 need(timers.length<=1&&timers.every(t=>Number.isInteger(t.wait_timer)&&t.wait_timer>=0),"TIMER_REJECTED");
 need(environment.deployment_branch_policy?.custom_branch_policies===true&&environment.deployment_branch_policy?.protected_branches===false&&policies?.total_count===1&&policies.branch_policies?.length===1&&policies.branch_policies[0].name==="main"&&policies.branch_policies[0].type==="branch","BRANCH_POLICY_REJECTED");
}
export function verifyAuthorization(raw,current,expected,now) {
 need(typeof raw==="string"&&raw.length<=4096&&raw===current,"AUTHORIZATION_CHANGED_OR_MISSING");
 let a;try{a=JSON.parse(raw)}catch{throw Error("AUTHORIZATION_JSON_REJECTED")}
 need(a&&typeof a==="object"&&!Array.isArray(a)&&JSON.stringify(Object.keys(a).sort())===JSON.stringify(fields),"AUTHORIZATION_FIELDS_REJECTED");
 need(raw===JSON.stringify(Object.fromEntries(fields.map(k=>[k,a[k]]))),"AUTHORIZATION_CANONICAL_REJECTED");
 need(a.version===1&&a.purpose==="permanent-preview-probe-read-only"&&a.revoked===false,"AUTHORIZATION_PURPOSE_REJECTED");
 for(const k of ["repository","environment","project","alias","neonProject","neonBranch","neonEndpoint","database"])need(a[k]===scope[k],"AUTHORIZATION_SCOPE_REJECTED");
 for(const k of ["controller","candidate"])need(sha(a[k])&&a[k]===expected?.[k],"AUTHORIZATION_SHA_REJECTED");
 for(const k of ["runId","attempt"])need(id(a[k])&&a[k]===expected?.[k],"AUTHORIZATION_RUN_REJECTED");
 need(deploymentId(a.deployment)&&a.deployment===expected?.deployment,"AUTHORIZATION_DEPLOYMENT_REJECTED");
 const start=instant(a.issuedAt),end=instant(a.expiresAt);
 need(Number.isFinite(now)&&Number.isFinite(start)&&Number.isFinite(end)&&start<=now&&end-start<=3600000&&end-now>300000,"AUTHORIZATION_TIME_REJECTED");
 return Object.freeze({expiresAt:a.expiresAt});
}
export function verifyConnection(purpose,value) {
 const roles={runtime:"agenciador_runtime_login",concurrency:"agenciador_concurrency_login"};
 need(Object.hasOwn(roles,purpose),"PURPOSE_REJECTED");
 // Não aceitar porta explícita, normalização ambígua ou espaços de controle na URL.
 let u,password;try{need(typeof value==="string"&&value===value.trim()&&!/[\u0000-\u0020\u007f]/.test(value)&&!value.includes("\\"),"CONNECTION_REJECTED");u=new URL(value);password=decodeURIComponent(u.password)}catch{throw Error("CONNECTION_REJECTED")}
 const rawAuthority=value.split("://")[1]?.split("/")[0];
 need((u.protocol==="postgres:"||u.protocol==="postgresql:")&&rawAuthority?.endsWith("@"+profile.host)&&u.hostname===profile.host&&!u.port&&u.username===roles[purpose]&&u.pathname==="/"+profile.database&&password.length>0&&!/[\u0000-\u001f\u007f]/.test(password)&&!value.includes("#")&&[...u.searchParams].length===2&&u.searchParams.get("sslmode")==="verify-full"&&u.searchParams.get("channel_binding")==="require","CONNECTION_REJECTED");
 return Object.freeze({result:"PASS_CONNECTION_FORMAT_ONLY",purpose});
}
export function verifyReadback(d,expected,raw,now) {
 verifyExecutor(d.executor,d.checkout,expected);
 verifyProtection(d.environment,d.policies);
 verifyAuthorization(raw,d.authorization?.value,expected,now);
 need(d.main?.ref==="refs/heads/main"&&d.main.object?.sha===expected.controller&&d.preview?.ref==="refs/heads/preview"&&d.preview.object?.sha===expected.candidate,"REF_MOVED");
 const run=d.run;
 need(run?.id===expected.runId&&run.run_attempt===expected.attempt&&run.event==="workflow_dispatch"&&run.status==="in_progress"&&run.head_branch==="main"&&run.head_sha===expected.controller&&run.path===scope.workflow&&run.repository?.full_name===scope.repository&&run.head_repository?.full_name===scope.repository,"RUN_REJECTED");
 const dep=d.deployment,lookup=d.originLookup;
 const correct=x=>x?.id===expected.deployment&&x.projectId===scope.project&&x.readyState==="READY"&&(x.target===null||x.target==="preview")&&x.meta?.githubCommitRef==="preview"&&x.meta?.githubCommitSha===expected.candidate&&x.meta?.githubOrg==="alexoaraujo"&&x.meta?.githubRepo==="sistema-agenciador"&&typeof x.url==="string"&&/^[a-z0-9-]+\.vercel\.app$/.test(x.url);
 need(correct(dep)&&correct(lookup)&&lookup.url===dep.url&&d.aliasLookup?.id===dep.id&&Array.isArray(d.aliases?.aliases)&&d.aliases.aliases.some(x=>(typeof x==="string"?x:x?.alias)===scope.alias),"DEPLOYMENT_REJECTED");
 verifyPermanentNeonReadback("preview",d.neonBranch,d.neonEndpoint);
 need(Object.hasOwn(d.neonBranch,"expires_at")&&d.neonBranch.expires_at===null,"PERMANENT_EXPIRY_REJECTED");
 const roles=d.roles;
 need(Array.isArray(roles)&&roles.filter(x=>x?.name==="agenciador_runtime_login"&&x.branch_id===profile.branch&&x.authentication_method==="password").length===1&&roles.filter(x=>x?.name==="agenciador_concurrency_login"&&x.branch_id===profile.branch&&x.authentication_method==="password").length===1,"LOGIN_READBACK_REJECTED");
 return Object.freeze({result:"PASS_PERMANENT_PROBE_READBACK_CONTRACT_ONLY",operationalAdmission:"NOT_ATTESTED",liveExecutionAuthorized:false});
}
