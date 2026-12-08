// Independent read-only attestation of exact P2 resources after operator cleanup.
// Does not delete anything, mutate env, access SQL/B2, or publish an admission status.
import assert from "node:assert/strict";
import {read} from "./peos-postmerge-evidence.mjs";
import {postMergePreview as preview} from "../e2e/combined-candidates.mjs";
import {previewBranchOrigin} from "../../lib/postmerge-runtime-binding.mjs";
const project="shiny-waterfall-35503890",vp=preview.project,team="team_oZwyOnhX8Gfx4JNflFubUelo";
const production="br-muddy-sound-b6kuslay",productionEndpoint="ep-fragrant-poetry-b69sk7pk";
const need=(ok,code)=>{if(!ok)throw Error(code)};
const deploymentId=x=>typeof x==="string"&&/^dpl_[A-Za-z0-9]+$/.test(x);
function resources(e){
  need(e?.result==="PASS_POSTMERGE_FOUR_RUN_EVIDENCE_ONLY"&&e.release==="HOLD_NOT_ATTESTED"&&e.custody_resources?.runtime?.branch===e.branch&&e.custody_resources?.runtime?.endpoint===e.endpoint,"CLEANUP_EVIDENCE_REJECTED");
  const rs=["runtime","source","restore"].map(k=>e.custody_resources[k]);
  need(rs.every(x=>x&&/^br-[a-z0-9-]{8,60}$/.test(x.branch)&&x.branch!==production&&/^ep-[a-z0-9-]{8,60}$/.test(x.endpoint)&&x.endpoint!==productionEndpoint)&&new Set(rs.map(x=>x.branch)).size===3&&new Set(rs.map(x=>x.endpoint)).size===3,"CLEANUP_RESOURCE_REJECTED");
  return rs;
}
function inventory(d,rs){
  const bs=d.branchInventory,es=d.endpointInventory;
  need(Array.isArray(bs)&&Array.isArray(es)&&bs.length>0&&es.length>0,"CLEANUP_INVENTORY_MISSING");
  need(bs.every(x=>x?.project_id===project&&/^br-[a-z0-9-]+$/.test(x.id||""))&&new Set(bs.map(x=>x.id)).size===bs.length,"CLEANUP_BRANCH_INVENTORY_INVALID");
  need(es.every(x=>x?.project_id===project&&/^ep-[a-z0-9-]+$/.test(x.id||"")&&bs.some(b=>b.id===x.branch_id))&&new Set(es.map(x=>x.id)).size===es.length,"CLEANUP_ENDPOINT_INVENTORY_INVALID");
  need(bs.filter(x=>x.default===true).length===1&&bs.some(x=>x.id===production&&x.default===true)&&es.some(x=>x.id===productionEndpoint&&x.branch_id===production),"CLEANUP_PRODUCTION_INVENTORY_MISSING");
  need(rs.every(x=>!bs.some(b=>b.id===x.branch)&&!es.some(ep=>ep.id===x.endpoint||ep.branch_id===x.branch)),"CLEANUP_RESOURCE_IN_INVENTORY");
}
function neon(d,e){
  const rs=resources(e);
  inventory(d,rs);
  need(d.project?.project?.id===project&&d.production?.branch?.id===production&&d.production.branch.project_id===project&&d.production.branch.default===true,"CLEANUP_NEON_SCOPE_REJECTED");
  need(Array.isArray(d.branches)&&Array.isArray(d.endpoints)&&d.branches.length===3&&d.endpoints.length===3&&d.branches.every((x,i)=>x.id===rs[i].branch&&x.status===404)&&d.endpoints.every((x,i)=>x.id===rs[i].endpoint&&x.status===404),"CLEANUP_NEON_RESOURCE_PRESENT_OR_UNVERIFIED");
}
function vercel(d,e,disabled,appBaseUrl){
  const checkedOrigin=previewBranchOrigin(appBaseUrl);
  need(checkedOrigin!==null,"CLEANUP_BRANCH_ORIGIN_REJECTED");
  need(deploymentId(disabled)&&disabled!==e.deployment&&d.project?.id===vp,"CLEANUP_VERCEL_SCOPE_REJECTED");
  need(d.old?.id===e.deployment&&(d.old.status===404||d.old.status===200&&d.old.body?.id===e.deployment&&d.old.body.projectId===vp&&(d.old.body.target===null||d.old.body.target==="preview")&&d.old.body.readyState==="CANCELED"),"CLEANUP_OLD_PREVIEW_NOT_RETIRED");
  const p=d.replacement;
  need(p?.id===disabled&&p.projectId===vp&&(p.target===null||p.target==="preview")&&p.readyState==="READY"&&p.meta?.githubCommitSha===e.main&&p.meta?.githubCommitRef===preview.branch,"CLEANUP_DISABLED_PREVIEW_REJECTED");
  const host=new URL(checkedOrigin).hostname;
  need(d.alias?.id===disabled&&d.alias.projectId===vp&&Array.isArray(d.aliases?.aliases)&&d.aliases.aliases.some(x=>(typeof x==="string"?x:x.alias)===host),"CLEANUP_ALIAS_REJECTED");
  need(Array.isArray(d.env?.envs)&&!d.env.pagination?.next,"CLEANUP_ENV_INVENTORY_REJECTED");
  const flags=d.env.envs.filter(x=>x.key==="AGENCY_OPERATIONAL_API_ENABLED"&&x.gitBranch===preview.branch&&x.target?.includes("preview"));
  need(flags.length===1&&flags[0].target.length===1&&flags[0].value==="false","CLEANUP_PREVIEW_FLAG_NOT_FALSE");
}
function verify(d,e,disabled,now=Date.now(),appBaseUrl){
  need(Number.isFinite(now)&&Number.isFinite(Date.parse(e?.expires_at||""))&&Date.parse(e.expires_at)>now,"CLEANUP_EVIDENCE_EXPIRED");
  neon(d.neon,e);vercel(d.vercel,e,disabled,appBaseUrl);
  return {result:"PASS_POSTMERGE_EXACT_REMOTE_RESOURCE_ABSENCE_AND_PREVIEW_CONFIG",main:e.main,original_deployment:e.deployment,disabled_deployment:disabled,resources:resources(e),checked_at:new Date(now).toISOString(),expires_at:e.expires_at,neon_inventory:"ACTIVE_BRANCH_AND_ENDPOINT_ABSENCE",preview_flag:"CONFIG_READBACK_FALSE",tested_deployment:"RETIRED",auth0_cleanup:"VERIFIED_BY_E2E_LOG",runtime_http_disable:"NOT_ATTESTED",financial_scope:"ISOLATED_CI_ONLY",release:"HOLD_NOT_ATTESTED"};
}
async function request(url,token,allow404=false){
  need(typeof token==="string"&&token.length>0&&!/\s/.test(token),"CLEANUP_READ_TOKEN_MISSING");
  const res=await fetch(url,{method:"GET",headers:{authorization:"Bearer "+token,accept:"application/json"},redirect:"error",signal:AbortSignal.timeout(15000)});
  if(allow404&&res.status===404)return {status:404};
  need(res.status===200,"CLEANUP_API_READBACK_FAILED");
  return {status:200,body:await res.json()};
}
// Enumerate all documented branch pages. Reject loops, duplicates, invalid cursors
// and unexpected endpoint pagination instead of assuming a partial list is complete.
async function listBranches(n){
  const rows=[],seen=new Set();
  let cursor=null;
  for(let page=0;page<100;page++){
    const p=(await n("/branches?limit=100"+(cursor===null?"":"&cursor="+encodeURIComponent(cursor)))).body;
    need(Array.isArray(p?.branches),"CLEANUP_BRANCH_PAGE_INVALID");
    rows.push(...p.branches);
    const next=p.pagination?.next;
    if(next===undefined||next===null||next==="")return rows;
    need(typeof next==="string"&&next.length<=4096&&!seen.has(next)&&p.branches.length>0,"CLEANUP_BRANCH_CURSOR_INVALID");
    seen.add(next);cursor=next;
  }
  throw Error("CLEANUP_BRANCH_PAGE_LIMIT");
}
async function readback(e,disabled,env=process.env){
  const rs=resources(e),appBaseUrl=previewBranchOrigin(env.APP_BASE_URL),nroot="https://console.neon.tech/api/v2/projects/"+project,vroot="https://api.vercel.com",q="?teamId="+team;
  need(appBaseUrl!==null,"CLEANUP_BRANCH_ORIGIN_REJECTED");
  const n=(path,allow404=false)=>request(nroot+path,env.AGENCY_P2_NEON_METADATA_TOKEN,allow404);
  const v=(path,allow404=false)=>request(vroot+path,env.VERCEL_READ_TOKEN,allow404);
  const [np,prod,vpRead]=await Promise.all([n(""),n("/branches/"+production),v("/v9/projects/"+vp+q)]);
  need(np.body?.project?.id===project&&prod.body?.branch?.id===production&&vpRead.body?.id===vp,"CLEANUP_PROJECT_READBACK_REJECTED");
  const [branches,endpoints,old,replacement,alias,aliases,flags]=await Promise.all([
    Promise.all(rs.map(async x=>({id:x.branch,status:(await n("/branches/"+x.branch,true)).status}))),
    Promise.all(rs.map(async x=>({id:x.endpoint,status:(await n("/endpoints/"+x.endpoint,true)).status}))),
    v("/v13/deployments/"+e.deployment+q,true),v("/v13/deployments/"+disabled+q),v("/v13/deployments/"+new URL(appBaseUrl).hostname+q),v("/v2/deployments/"+disabled+"/aliases"+q),v("/v9/projects/"+vp+"/env"+q+"&gitBranch="+encodeURIComponent(preview.branch)+"&decrypt=false")]);
  const [branchInventory,endpointPage]=await Promise.all([listBranches(n),n("/endpoints")]);
  need(Array.isArray(endpointPage.body?.endpoints)&&!endpointPage.body.pagination?.next,"CLEANUP_ENDPOINT_PAGE_INVALID");
  const endpointInventory=endpointPage.body.endpoints;
  return {neon:{project:np.body,production:prod.body,branches,endpoints,branchInventory,endpointInventory},vercel:{project:vpRead.body,old:{id:e.deployment,...old},replacement:replacement.body,alias:alias.body,aliases:aliases.body,env:flags.body}};
}
function selftest(){
 const now=Date.parse("2026-12-07T11:30:00Z"),appBaseUrl="https://sistema-agenciador-peos-p2-git-peos-postmerge-preview-aoa4.vercel.app",main="a".repeat(40),e={result:"PASS_POSTMERGE_FOUR_RUN_EVIDENCE_ONLY",release:"HOLD_NOT_ATTESTED",main,deployment:"dpl_Old",branch:"br-runtime-123",endpoint:"ep-runtime-123",expires_at:"2026-12-07T12:00:00Z",custody_resources:{runtime:{branch:"br-runtime-123",endpoint:"ep-runtime-123"},source:{branch:"br-source-123",endpoint:"ep-source-123"},restore:{branch:"br-restore-123",endpoint:"ep-restore-123"}}},disabled="dpl_Disabled";
 const replacement={id:disabled,projectId:vp,target:null,readyState:"READY",meta:{githubCommitSha:main,githubCommitRef:preview.branch}},rs=resources(e);
 const d={neon:{project:{project:{id:project}},production:{branch:{id:production,project_id:project,default:true}},branchInventory:[{id:production,project_id:project,default:true}],endpointInventory:[{id:productionEndpoint,project_id:project,branch_id:production}],branches:rs.map(x=>({id:x.branch,status:404})),endpoints:rs.map(x=>({id:x.endpoint,status:404}))},vercel:{project:{id:vp},old:{id:e.deployment,status:404},replacement,alias:replacement,aliases:{aliases:[{alias:new URL(appBaseUrl).hostname}]},env:{envs:[{key:"AGENCY_OPERATIONAL_API_ENABLED",gitBranch:preview.branch,target:["preview"],value:"false"}]}}};
 assert.equal(verify(d,e,disabled,now,appBaseUrl).release,"HOLD_NOT_ATTESTED");
 const cases=[x=>delete x.neon.branchInventory,x=>delete x.neon.endpointInventory,x=>x.neon.branchInventory.push({id:e.branch,project_id:project,default:false}),x=>x.neon.endpointInventory.push({id:e.endpoint,project_id:project,branch_id:production}),x=>x.neon.branchInventory.push(x.neon.branchInventory[0]),x=>x.neon.endpointInventory.push(x.neon.endpointInventory[0]),x=>x.neon.endpointInventory[0].branch_id=e.branch,x=>x.neon.branchInventory[0].project_id="wrong",x=>x.neon.project.project.id="wrong",x=>x.neon.production.branch.default=false,x=>x.neon.branches[0].status=200,x=>x.neon.endpoints[2].status=403,x=>x.neon.branches.pop(),x=>x.neon.endpoints[0].id="ep-other-123",x=>x.vercel.project.id="wrong",x=>x.vercel.old.status=200,x=>x.vercel.replacement.target="production",x=>x.vercel.replacement.meta.githubCommitSha="b".repeat(40),x=>x.vercel.alias={id:"dpl_Old"},x=>x.vercel.aliases.aliases=[],x=>x.vercel.env.envs[0].value="true",x=>x.vercel.env.envs[0].target.push("production"),x=>x.vercel.env.envs.push(x.vercel.env.envs[0]),x=>x.vercel.env.pagination={next:123}];
 for(const mutate of cases){const x=JSON.parse(JSON.stringify(d));mutate(x);assert.throws(()=>verify(x,e,disabled,now,appBaseUrl))}
 assert.throws(()=>verify(d,e,disabled,Date.parse(e.expires_at),appBaseUrl));assert.throws(()=>verify(d,e,e.deployment,now,appBaseUrl));assert.throws(()=>resources({...e,branch:production}));assert.throws(()=>resources({...e,custody_resources:{...e.custody_resources,source:{branch:production,endpoint:"ep-source-123"}}}));
 console.log(JSON.stringify({result:"PASS_POSTMERGE_CLEANUP_SYNTHETIC",rejected:cases.length+4}));
}
try{
 const [mode,main,deployment,e2e,custody,probe,financial,disabled]=process.argv.slice(2);
 if(mode==="selftest"&&process.argv.length===3)selftest();
 else{
  need(mode==="verify"&&process.argv.length===10&&/^[a-f0-9]{40}$/.test(main||"")&&deploymentId(deployment)&&deploymentId(disabled)&&disabled!==deployment&&[e2e,custody,probe,financial].every(x=>/^[1-9][0-9]*$/.test(x||"")&&Number.isSafeInteger(Number(x)))&&new Set([e2e,custody,probe,financial]).size===4,"CLEANUP_USAGE_REJECTED");
  const profile={main,deployment,e2e:Number(e2e),custody:Number(custody),probe:Number(probe),financial:Number(financial)};
  const runtimeEnv=process.env;
  const evidence=read(profile);const snapshot=await readback(evidence,disabled,runtimeEnv);
  const latest=read(profile);need(JSON.stringify(evidence)===JSON.stringify(latest),"CLEANUP_EVIDENCE_CHANGED");
  console.log(JSON.stringify(verify(snapshot,latest,disabled,Date.now(),runtimeEnv.APP_BASE_URL),null,2));
 }
}catch(e){console.error("HOLD "+(/^[A-Z0-9_]{1,100}$/.test(e?.message||"")?e.message:"CLEANUP_READBACK_FAILED"));process.exitCode=1;}
