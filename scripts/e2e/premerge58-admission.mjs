// Trusted main-only controller. Candidate code is never executed on this runner.
import assert from "node:assert/strict";
import {execFileSync} from "node:child_process";
import {readFileSync,appendFileSync} from "node:fs";
import {deploymentOrigin,branchOrigin,project,branch,neonProject,neonBranch,neonEndpoint,neonHost} from "./premerge58-binding.mjs";
const repo="alexoaraujo/sistema-agenciador",owner="alexoaraujo",actor=325264809,environment="AGENCY-P2-PreMerge-E2E-PR58",workflow=".github/workflows/peos-premerge58-live-e2e.yml",candidateBranch="audit/peos-p2-project-adaptation-20261207",team="team_oZwyOnhX8Gfx4JNflFubUelo",projectName="sistema-agenciador-peos-p2",previewBuildCommand='if [ "$VERCEL_ENV" = preview ] && { [ -d app ] || [ -d pages ]; }; then echo PEOS_PREVIEW_APP_BUILD; exit 1; else echo PEOS_HOLD_SKIP_NON_APP_OR_NON_PREVIEW; exit 0; fi';
const manifest=JSON.parse(readFileSync(new URL("./premerge58-manifest.json",import.meta.url),"utf8"));
const need=(v,c)=>{if(!v)throw Error(c)},sha=x=>typeof x==="string"&&/^[a-f0-9]{40}$/.test(x),id=x=>Number.isSafeInteger(x)&&x>0;
function inputs(e,checkout){
 const a=e.EXECUTOR_SHA,h=e.CANDIDATE_HEAD,m=e.APPROVED_SHA,t=e.CANDIDATE_TREE;
 need([a,h,m,t].every(sha)&&new Set([a,h,m]).size===3&&a===checkout&&a===e.GITHUB_SHA&&a===e.GITHUB_WORKFLOW_SHA,"PREMERGE_EXECUTOR_SHA_REJECTED");
 need(e.GITHUB_REPOSITORY===repo&&e.GITHUB_EVENT_NAME==="workflow_dispatch"&&e.GITHUB_REF==="refs/heads/main"&&e.GITHUB_WORKFLOW_REF===repo+"/"+workflow+"@refs/heads/main"&&e.GITHUB_RUN_ATTEMPT==="1"&&e.GITHUB_ACTOR_ID===String(actor)&&e.GITHUB_ACTOR===owner&&e.GITHUB_TRIGGERING_ACTOR===owner&&e.CANDIDATE_PR==="premerge58"&&/^[1-9][0-9]*$/.test(e.GITHUB_RUN_ID||"")&&id(Number(e.GITHUB_RUN_ID))&&/^dpl_[a-zA-Z0-9]+$/.test(e.DEPLOYMENT_ID||""),"PREMERGE_EXECUTOR_SCOPE_REJECTED");
}
function runIdentity(r,e){
 need(r?.id===Number(e.GITHUB_RUN_ID)&&r.run_attempt===1&&r.event==="workflow_dispatch"&&r.head_branch==="main"&&r.head_sha===e.EXECUTOR_SHA&&r.path===workflow&&r.repository?.full_name===repo&&r.head_repository?.full_name===repo&&r.actor?.id===actor&&r.triggering_actor?.id===actor&&r.status==="in_progress","PREMERGE_RUN_IDENTITY_REJECTED");
}
function protection(env,pol,approvals=null){
 const rules=env?.protection_rules;
 need(env?.name===environment&&id(env.id)&&env.can_admins_bypass===false&&Array.isArray(rules)&&rules.length===2&&rules.filter(x=>x.type==="branch_policy").length===1&&rules.filter(x=>x.type==="required_reviewers").length===1&&env.deployment_branch_policy?.custom_branch_policies===true&&env.deployment_branch_policy?.protected_branches===false,"PREMERGE_ENV_REJECTED");
 const r=rules.find(x=>x.type==="required_reviewers");
 need(r.prevent_self_review===false&&r.reviewers?.length===1&&r.reviewers[0].type==="User"&&r.reviewers[0].reviewer?.id===actor&&pol?.total_count===1&&pol.branch_policies?.length===1&&pol.branch_policies[0].type==="branch"&&pol.branch_policies[0].name==="main","PREMERGE_PROTECTION_REJECTED");
 if(approvals!==null){
  need(Array.isArray(approvals),"PREMERGE_APPROVAL_MISSING");
  const rows=approvals.filter(x=>x.environments?.some(y=>y.id===env.id));
  need(rows.length===1&&rows[0].state==="approved"&&rows[0].user?.id===actor&&rows[0].user?.login===owner&&rows[0].environments?.length===1&&rows[0].environments[0].name===environment,"PREMERGE_APPROVAL_REJECTED");
 }
}
function flat(t){
 need(t?.truncated===false&&Array.isArray(t.tree),"PREMERGE_TREE_INCOMPLETE");
 const rows=t.tree.filter(x=>x.type!=="tree");
 need(new Set(rows.map(x=>x.path)).size===rows.length&&rows.every(x=>typeof x.path==="string"&&sha(x.sha)&&["blob","commit"].includes(x.type)),"PREMERGE_TREE_INVALID");
 return new Map(rows.map(x=>[x.path,[x.mode,x.type,x.sha].join(":")]));
}
function exactOverlay(base,head,merged,profile=manifest){
 need(profile.repository===repo&&profile.pr===58&&sha(profile.reviewed_head)&&profile.files.length===17&&new Set(profile.files.map(x=>x.path)).size===15&&profile.files.every(x=>x.mode==="100644"&&x.type==="blob"&&sha(x.sha)),"PREMERGE_MANIFEST_INVALID");
 const expected=flat(base);
 for(const x of profile.files){const v=[x.mode,x.type,x.sha].join(":");need(expected.get(x.path)!==v,"PREMERGE_ALREADY_IN_BASE");expected.set(x.path,v)}
 for(const t of [head,merged]){const got=flat(t);need(got.size===expected.size&&[...expected].every(([k,v])=>got.get(k)===v),"PREMERGE_TREE_OVERLAY_REJECTED")}
}
function refs(p,current,commit,e,preview=null){
 need(current?.ref==="refs/heads/main"&&current.object?.sha===e.EXECUTOR_SHA&&p?.number===58&&p.state==="open"&&p.draft===true&&p.merged===false&&p.mergeable===true&&p.base?.ref==="main"&&p.base?.sha===e.EXECUTOR_SHA&&p.base?.repo?.full_name===repo&&p.head?.ref===candidateBranch&&p.head?.sha===e.CANDIDATE_HEAD&&p.head?.repo?.full_name===repo&&p.merge_commit_sha===e.APPROVED_SHA,"PREMERGE_REF_REJECTED");
 need(commit?.sha===e.APPROVED_SHA&&commit.tree?.sha===e.CANDIDATE_TREE&&JSON.stringify(commit.parents?.map(x=>x.sha))===JSON.stringify([e.EXECUTOR_SHA,e.CANDIDATE_HEAD]),"PREMERGE_PARENTS_REJECTED");
 if(preview!==null)need(preview.ref==="refs/heads/"+branch&&preview.object?.sha===e.APPROVED_SHA,"PREMERGE_PREVIEW_REF_REJECTED");
}
function ci(page,e){
 const names=["Agency P2 direct runtime preflight","Agency Neon concurrency preflight","PEOS protected post-merge Neon probes","Workflow Lint","Agency combined protected Auth0 E2E","Foundation CI","Agency custody vulnerability audit","PEOS protected post-merge Preview E2E","Agency backup contract","P0 financial concurrency and recovery"];
 need(Array.isArray(page?.workflow_runs)&&page.total_count===page.workflow_runs.length,"PREMERGE_CI_INCOMPLETE");
 for(const name of names){const a=page.workflow_runs.filter(x=>x.name===name);need(a.length===1&&a[0].head_sha===e.CANDIDATE_HEAD&&a[0].head_branch===candidateBranch&&a[0].event==="pull_request"&&a[0].repository?.full_name===repo&&a[0].head_repository?.full_name===repo&&a[0].status==="completed"&&a[0].conclusion==="success"&&id(a[0].id),"PREMERGE_CI_NOT_SUCCESS")}
}
function binding(e,completion=false,now=Date.now()){
 need(e.ENV_MAIN_SHA===e.EXECUTOR_SHA&&e.ENV_HEAD_SHA===e.CANDIDATE_HEAD&&e.ENV_APPROVED_SHA===e.APPROVED_SHA&&e.ENV_DEPLOYMENT_ID===e.DEPLOYMENT_ID&&e.APP_BASE_URL===branchOrigin,"PREMERGE_PROTECTED_PROFILE_REJECTED");
 const np=e.AGENCY_P2_NEON_PROJECT_ID,b=e.AGENCY_P2_BRANCH_ID,ep=e.AGENCY_P2_ENDPOINT_ID,l=e.AGENCY_P2_LEASE_EXPIRES_AT,end=Date.parse(l||"");
 need(np===neonProject&&b===neonBranch&&ep===neonEndpoint&&e.AGENCY_P2_DB_HOST===neonHost&&/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/.test(l||"")&&Number.isFinite(end)&&new Date(end).toISOString()===l.replace("Z",".000Z")&&end-now>(completion?5:45)*60000&&end-now<=86400000,"PREMERGE_LEASE_REJECTED");
}
function projectIdentity(p){
 need(p?.id===project&&p?.name===projectName&&p?.accountId===team,"PREMERGE_PROJECT_IDENTITY_REJECTED");
}
function previewSettings(p){
 const normalize=x=>typeof x==="string"?x.trim().replace(/\s+/g," ").replace(/\s*([;{}])\s*/g,"$1"):"";
 need(p?.link?.productionBranch==="main"&&p?.previewDeploymentsDisabled===false&&normalize(p?.commandForIgnoringBuildStep)===normalize(previewBuildCommand)&&p?.ssoProtection?.deploymentType==="all","PREMERGE_PREVIEW_SETTINGS_REJECTED");
}
function aliasBinding(page,e){
 need(e.APP_BASE_URL===branchOrigin&&Array.isArray(page?.aliases)&&!page.pagination?.next&&page.aliases.filter(x=>(typeof x==="string"?x:x?.alias)===new URL(branchOrigin).hostname).length===1,"PREMERGE_ALIAS_REJECTED");
}
function immutable(d,lookup,e){
 const origin=deploymentOrigin(d?.url);
 for(const x of [d,lookup])need(origin&&x?.id===e.DEPLOYMENT_ID&&x.url===d.url&&x.projectId===project&&(x.target===null||x.target==="preview")&&x.readyState==="READY"&&x.meta?.githubCommitSha===e.APPROVED_SHA&&x.meta?.githubCommitRef===branch,"PREMERGE_DEPLOYMENT_REJECTED");
 return origin;
}
const allowedKeys=new Set(["APP_BASE_URL","AGENCY_OPERATIONAL_API_ENABLED","AGENCY_OPERATIONAL_APPROVED_SHA","AGENCY_OPERATIONAL_NEON_PROJECT_ID","AGENCY_OPERATIONAL_BRANCH_ID","AGENCY_OPERATIONAL_ENDPOINT_ID","AGENCY_OPERATIONAL_DB_HOST","AGENCY_DB_HOST","AGENCY_OPERATIONAL_LEASE_EXPIRES_AT","AUTH0_DOMAIN","AUTH0_ISSUER","AGENCY_OWNER_SUB","AUTH0_CLIENT_ID","AUTH0_CLIENT_SECRET","AUTH0_SECRET","DATABASE_URL"]);
function inventory(page){
 need(Array.isArray(page?.envs)&&!page.pagination?.next,"PREMERGE_GLOBAL_INVENTORY_INCOMPLETE");
 const relevant=page.envs.filter(x=>x.target?.includes("preview")&&(x.gitBranch==null||x.gitBranch===branch));
 need(relevant.every(x=>x.gitBranch===branch&&x.target.length===1&&allowedKeys.has(x.key))&&new Set(relevant.map(x=>x.key)).size===relevant.length,"PREMERGE_SHARED_OR_UNREVIEWED_PREVIEW_VARIABLE");
 return relevant;
}
function config(page,e){
 need(Array.isArray(page?.envs)&&!page.pagination?.next,"PREMERGE_CONFIG_INCOMPLETE");
 const expected={APP_BASE_URL:branchOrigin,AGENCY_OPERATIONAL_API_ENABLED:"true",AGENCY_OPERATIONAL_APPROVED_SHA:e.APPROVED_SHA,AGENCY_OPERATIONAL_NEON_PROJECT_ID:neonProject,AGENCY_OPERATIONAL_BRANCH_ID:e.AGENCY_P2_BRANCH_ID,AGENCY_OPERATIONAL_ENDPOINT_ID:e.AGENCY_P2_ENDPOINT_ID,AGENCY_OPERATIONAL_DB_HOST:e.AGENCY_P2_DB_HOST,AGENCY_DB_HOST:e.AGENCY_P2_DB_HOST,AGENCY_OPERATIONAL_LEASE_EXPIRES_AT:e.AGENCY_P2_LEASE_EXPIRES_AT};
 for(const key of [...Object.keys(expected),"AUTH0_DOMAIN","AUTH0_ISSUER","AGENCY_OWNER_SUB","AUTH0_CLIENT_ID","AUTH0_CLIENT_SECRET","AUTH0_SECRET","DATABASE_URL"]){
  const a=page.envs.filter(x=>x.key===key&&x.gitBranch===branch&&x.target?.length===1&&x.target[0]==="preview");
  need(a.length===1&&(!Object.hasOwn(expected,key)||a[0].value===expected[key]),"PREMERGE_CONFIG_REJECTED");
  if(["AUTH0_CLIENT_ID","AUTH0_CLIENT_SECRET","AUTH0_SECRET","DATABASE_URL"].includes(key))need(["encrypted","sensitive"].includes(a[0].type),"PREMERGE_SECRET_SCOPE_REJECTED");
 }
}
async function get(url,token){
 need(typeof token==="string"&&token.length>0&&!/\s/.test(token),"PREMERGE_READ_TOKEN_MISSING");
 const res=await fetch(url,{method:"GET",headers:{authorization:"Bearer "+token,accept:"application/json"},redirect:"error",signal:AbortSignal.timeout(15000)});
 need(res.status===200,"PREMERGE_READBACK_FAILED");return res.json();
}
async function github(e,protectedJob){
 const read=p=>get("https://api.github.com/repos/"+repo+p,e.GH_TOKEN),run="/actions/runs/"+e.GITHUB_RUN_ID,ep="/environments/"+environment;
 const [p,cur,merge,base,head,reviewed,env,pol,r,runs,preview,approvals]=await Promise.all([read("/pulls/58"),read("/git/ref/heads/main"),read("/git/commits/"+e.APPROVED_SHA),read("/git/commits/"+e.EXECUTOR_SHA),read("/git/commits/"+e.CANDIDATE_HEAD),read("/compare/"+manifest.reviewed_head+"..."+e.CANDIDATE_HEAD),read(ep),read(ep+"/deployment-branch-policies?per_page=100"),read(run),read("/actions/runs?event=pull_request&head_sha="+e.CANDIDATE_HEAD+"&per_page=100"),protectedJob?read("/git/ref/heads/"+branch):Promise.resolve(null),protectedJob?read(run+"/approvals"):Promise.resolve(null)]);
 runIdentity(r,e);refs(p,cur,merge,e,preview);protection(env,pol,approvals);ci(runs,e);
 need(base.sha===e.EXECUTOR_SHA&&head.sha===e.CANDIDATE_HEAD&&reviewed.merge_base_commit?.sha===manifest.reviewed_head&&reviewed.behind_by===0&&["ahead","identical"].includes(reviewed.status),"PREMERGE_REVIEWED_ANCESTRY_REJECTED");
 const trees=await Promise.all([base.tree.sha,head.tree.sha,merge.tree.sha].map(x=>read("/git/trees/"+x+"?recursive=1")));
 exactOverlay(...trees);
 refs(await read("/pulls/58"),await read("/git/ref/heads/main"),merge,e,protectedJob?await read("/git/ref/heads/"+branch):null);
 if(protectedJob)binding(e,true);
 console.log("PREMERGE58_EXECUTOR_SHA: "+e.EXECUTOR_SHA+"\nPREMERGE58_HEAD_SHA: "+e.CANDIDATE_HEAD+"\nPREMERGE58_MERGE_SHA: "+e.APPROVED_SHA+"\nPREMERGE58_TREE_SHA: "+e.CANDIDATE_TREE+"\nPREMERGE58_DEPLOYMENT_ID: "+e.DEPLOYMENT_ID);
 console.log(protectedJob?"PASS_PREMERGE58_PROTECTED_EXECUTOR_AND_APPROVAL":"PASS_PREMERGE58_READ_ONLY_PREFLIGHT");
}
async function vercel(e,completion){
 binding(e,completion);
 const q="?teamId="+team,read=p=>get("https://api.vercel.com"+p,e.VERCEL_READ_TOKEN);
 const [p,d,aliases,page,global]=await Promise.all([read("/v9/projects/"+project+q),read("/v13/deployments/"+e.DEPLOYMENT_ID+q),read("/v2/deployments/"+e.DEPLOYMENT_ID+"/aliases"+q),read("/v9/projects/"+project+"/env"+q+"&gitBranch="+encodeURIComponent(branch)+"&decrypt=false"),read("/v9/projects/"+project+"/env"+q+"&decrypt=false")]);
 projectIdentity(p);previewSettings(p);aliasBinding(aliases,e);inventory(global);
 need(deploymentOrigin(d.url),"PREMERGE_ORIGIN_REJECTED");
 const origin=immutable(d,await read("/v13/deployments/"+encodeURIComponent(d.url)+q),e);config(page,e);
 if(completion)need(e.BASE_URL===origin&&e.POSTMERGE_VERIFIED_ORIGIN===origin,"PREMERGE_ORIGIN_CHANGED");
 else{need(typeof e.GITHUB_ENV==="string"&&e.GITHUB_ENV.length>0,"PREMERGE_RUNNER_ENV_MISSING");appendFileSync(e.GITHUB_ENV,"BASE_URL="+origin+"\nPOSTMERGE_VERIFIED_ORIGIN="+origin+"\n",{encoding:"utf8"});}
 console.log("PASS_PREMERGE58_IMMUTABLE_ORIGIN_CONFIG_ONLY");
}
function selftest(){
 const a="a".repeat(40),h="b".repeat(40),m="c".repeat(40),t="d".repeat(40),e={EXECUTOR_SHA:a,CANDIDATE_HEAD:h,APPROVED_SHA:m,CANDIDATE_TREE:t,GITHUB_SHA:a,GITHUB_WORKFLOW_SHA:a,GITHUB_REPOSITORY:repo,GITHUB_EVENT_NAME:"workflow_dispatch",GITHUB_REF:"refs/heads/main",GITHUB_WORKFLOW_REF:repo+"/"+workflow+"@refs/heads/main",GITHUB_RUN_ATTEMPT:"1",GITHUB_ACTOR_ID:String(actor),GITHUB_ACTOR:owner,GITHUB_TRIGGERING_ACTOR:owner,GITHUB_RUN_ID:"42",CANDIDATE_PR:"premerge58",DEPLOYMENT_ID:"dpl_Test",ENV_MAIN_SHA:a,ENV_HEAD_SHA:h,ENV_APPROVED_SHA:m,ENV_DEPLOYMENT_ID:"dpl_Test",APP_BASE_URL:branchOrigin,AGENCY_P2_NEON_PROJECT_ID:neonProject,AGENCY_P2_BRANCH_ID:neonBranch,AGENCY_P2_ENDPOINT_ID:neonEndpoint,AGENCY_P2_DB_HOST:neonHost,AGENCY_P2_LEASE_EXPIRES_AT:"2026-12-09T08:46:14Z"};
 const p={number:58,state:"open",draft:true,merged:false,mergeable:true,base:{ref:"main",sha:a,repo:{full_name:repo}},head:{ref:candidateBranch,sha:h,repo:{full_name:repo}},merge_commit_sha:m},current={ref:"refs/heads/main",object:{sha:a}},commit={sha:m,tree:{sha:t},parents:[{sha:a},{sha:h}]},preview={ref:"refs/heads/"+branch,object:{sha:m}};
 const env={id:1,name:environment,can_admins_bypass:false,protection_rules:[{type:"branch_policy"},{type:"required_reviewers",prevent_self_review:false,reviewers:[{type:"User",reviewer:{id:actor}}]}],deployment_branch_policy:{custom_branch_policies:true,protected_branches:false}},pol={total_count:1,branch_policies:[{type:"branch",name:"main"}]},approvals=[{state:"approved",user:{id:actor,login:owner},environments:[{id:1,name:environment}]}],r={id:42,run_attempt:1,event:"workflow_dispatch",head_branch:"main",head_sha:a,path:workflow,repository:{full_name:repo},head_repository:{full_name:repo},actor:{id:actor},triggering_actor:{id:actor},status:"in_progress"};
 const base={truncated:false,tree:[{path:"README.md",type:"blob",mode:"100644",sha:a}]},merged={truncated:false,tree:[...base.tree,...manifest.files]},d={id:e.DEPLOYMENT_ID,url:"sistema-agenciador-peos-p2-abc123456-aoa4.vercel.app",projectId:project,target:null,readyState:"READY",meta:{githubCommitSha:m,githubCommitRef:branch}};
 const projectFixture={id:project,name:projectName,accountId:team,link:{productionBranch:"main"},previewDeploymentsDisabled:false,commandForIgnoringBuildStep:previewBuildCommand,ssoProtection:{deploymentType:"all"}};
 inputs(e,a);binding(e,false,Date.parse("2026-12-08T09:00:00Z"));refs(p,current,commit,e,preview);runIdentity(r,e);protection(env,pol,approvals);exactOverlay(base,merged,merged);projectIdentity(projectFixture);previewSettings(projectFixture);assert.equal(immutable(d,d,e),"https://"+d.url);
 assert.equal(deploymentOrigin(d.url),"https://"+d.url);
 for(const host of [new URL(branchOrigin).hostname,"sistema-agenciador-abc123456-aoa4.vercel.app","sistema-agenciador-peos-p2-git-peos-postmerge-preview-aoa4.vercel.app","sistema-agenciador-peos-p2-abc123456-other.vercel.app","sistema-agenciador-peos-p2-abc123456-aoa4.vercel.app.evil.example","",null,undefined])assert.equal(deploymentOrigin(host),null);
 const ae={APP_BASE_URL:branchOrigin},alias={aliases:[{alias:new URL(branchOrigin).hostname}]};aliasBinding(alias,ae);
 const ciRows=["Agency P2 direct runtime preflight","Agency Neon concurrency preflight","PEOS protected post-merge Neon probes","Workflow Lint","Agency combined protected Auth0 E2E","Foundation CI","Agency custody vulnerability audit","PEOS protected post-merge Preview E2E","Agency backup contract","P0 financial concurrency and recovery"].map((name,i)=>({name,head_sha:h,head_branch:candidateBranch,event:"pull_request",repository:{full_name:repo},head_repository:{full_name:repo},status:"completed",conclusion:"success",id:i+1}));
 const ciPage={total_count:ciRows.length,workflow_runs:ciRows};ci(ciPage,e);
 const bad=[()=>binding({...e,AGENCY_P2_NEON_PROJECT_ID:"wrong-project"},false,Date.parse("2026-12-08T09:00:00Z")),()=>binding({...e,AGENCY_P2_BRANCH_ID:"br-jolly-queen-b6lebjzw"},false,Date.parse("2026-12-08T09:00:00Z")),()=>binding({...e,AGENCY_P2_ENDPOINT_ID:"ep-falling-term-b6mcknf5"},false,Date.parse("2026-12-08T09:00:00Z")),()=>inputs({...e,GITHUB_REF:"refs/heads/other"},a),()=>refs({...p,head:{...p.head,ref:"audit/wrong-branch"}},current,commit,e),()=>refs({...p,base:{...p.base,ref:"audit/peos-pr54-hardening-validation-20261207"}},current,commit,e),()=>inputs({...e,GITHUB_RUN_ATTEMPT:"2"},a),()=>inputs(e,h),()=>refs({...p,number:54},current,commit,e),()=>refs({...p,draft:false},current,commit,e),()=>refs(p,{...current,object:{sha:h}},commit,e),()=>refs(p,current,{...commit,parents:[...commit.parents].reverse()},e),()=>refs(p,current,commit,e,{...preview,object:{sha:h}}),()=>runIdentity({...r,run_attempt:2},e),()=>runIdentity({...r,actor:{id:1}},e),()=>protection({...env,can_admins_bypass:true},pol),()=>protection(env,{...pol,branch_policies:[{type:"branch",name:"*"}]}),()=>protection(env,pol,[]),()=>protection(env,pol,[...approvals,...approvals]),()=>protection(env,pol,[{...approvals[0],state:"rejected"}]),()=>exactOverlay(base,{...merged,truncated:true},merged),()=>exactOverlay(base,{...merged,tree:merged.tree.slice(1)},merged),()=>exactOverlay(base,merged,{...merged,tree:[...merged.tree,{path:"extra",type:"blob",mode:"100644",sha:a}]}),()=>immutable(d,{...d,id:"dpl_Other"},e),()=>immutable({...d,projectId:"prj_3vdcS8oG8Hp0UGdbFt6fgWbbeiEP"},d,e),()=>immutable(d,{...d,projectId:"prj_3vdcS8oG8Hp0UGdbFt6fgWbbeiEP"},e),()=>immutable({...d,url:"sistema-agenciador-abc123456-aoa4.vercel.app"},{...d,url:"sistema-agenciador-abc123456-aoa4.vercel.app"},e),()=>immutable({...d,url:new URL(branchOrigin).hostname},d,e),()=>immutable(d,{...d,target:"production"},e),()=>immutable(d,{...d,meta:{...d.meta,githubCommitSha:h}},e)];
 for(const invalid of [{...projectFixture,id:"prj_3vdcS8oG8Hp0UGdbFt6fgWbbeiEP"},{...projectFixture,id:"prj_nonexistent"},{...projectFixture,id:""},{...projectFixture,name:"sistema-agenciador"},{...projectFixture,accountId:"team_other"},null,undefined])bad.push(()=>projectIdentity(invalid));
 bad.push(()=>previewSettings({...projectFixture,link:{productionBranch:"preview"},productionBranch:"main"}),()=>previewSettings({...projectFixture,link:undefined,productionBranch:"main"}),()=>previewSettings({...projectFixture,previewDeploymentsDisabled:true}),()=>previewSettings({...projectFixture,commandForIgnoringBuildStep:"exit 0"}),()=>previewSettings({...projectFixture,commandForIgnoringBuildStep:"exit 1"}),()=>previewSettings({...projectFixture,ssoProtection:{deploymentType:"preview"}}));
 bad.push(()=>ci({...ciPage,total_count:ciRows.length-1},e),()=>ci({...ciPage,workflow_runs:ciRows.slice(1),total_count:ciRows.length-1},e),()=>ci({...ciPage,workflow_runs:ciRows.filter(x=>x.name!=="Agency backup contract"),total_count:ciRows.length-1},e),()=>ci({...ciPage,workflow_runs:ciRows.map(x=>x.name==="Agency backup contract"?{...x,conclusion:"skipped"}:x)},e),()=>ci({...ciPage,workflow_runs:ciRows.map((x,i)=>i===0?{...x,head_branch:"audit/wrong-branch"}:x)},e));
 bad.push(()=>aliasBinding({aliases:[]},ae),()=>aliasBinding({aliases:[{alias:"sistema-agenciador-git-peos-postmerge-preview-aoa4.vercel.app"}]},ae),()=>aliasBinding(alias,{APP_BASE_URL:"https://evil.example"}),()=>aliasBinding({...alias,pagination:{next:123}},ae),()=>aliasBinding({aliases:[...alias.aliases,...alias.aliases]},ae));
 const scoped={envs:[{key:"DATABASE_URL",gitBranch:branch,target:["preview"]}]};assert.equal(inventory(scoped).length,1);
 bad.push(()=>inventory({envs:[{key:"DATABASE_URL",gitBranch:null,target:["preview"]}]}),()=>inventory({envs:[{key:"ADMIN_TOKEN",gitBranch:branch,target:["preview"]}]}),()=>inventory({envs:[{key:"DATABASE_URL",gitBranch:branch,target:["preview","production"]}]}),()=>inventory({...scoped,pagination:{next:123}}),()=>inventory({envs:[...scoped.envs,...scoped.envs]}));
 for(const f of bad)assert.throws(f);
 console.log(JSON.stringify({result:"PASS_PREMERGE58_OFFLINE_CONTRACT_ONLY",positive:10,negative:bad.length}));
}
try{
 const mode=process.argv[2],e=process.env;
 if(mode==="selftest")selftest();
 else{
  inputs(e,execFileSync("git",["rev-parse","HEAD"],{encoding:"utf8",stdio:["ignore","pipe","pipe"]}).trim());
  if(mode==="preflight"||mode==="protected")await github(e,mode==="protected");
  else if(mode==="vercel"||mode==="vercel-completion")await vercel(e,mode==="vercel-completion");
  else throw Error("PREMERGE_MODE_REJECTED");
 }
}catch(e){console.error("HOLD "+(/^[A-Z0-9_]{1,100}$/.test(e?.message||"")?e.message:"PREMERGE_READBACK_FAILED"));process.exitCode=1;}
