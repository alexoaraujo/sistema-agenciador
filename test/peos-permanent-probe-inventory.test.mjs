import {test} from "node:test";
import assert from "node:assert/strict";
import {scope} from "../scripts/e2e/permanent-probe-admission.mjs";
import {verifyProbeInventory} from "../scripts/e2e/permanent-probe-inventory.mjs";
const sha="b".repeat(40),host=scope.neonEndpoint+".c-2.sa-east-1.aws.neon.tech";
const plain={PEOS_PREVIEW_BUILD_APPROVED_SHA:sha,APP_BASE_URL:"https://"+scope.alias,AGENCY_RUNTIME_PROFILE:"permanent-preview",AGENCY_OPERATIONAL_API_ENABLED:"false",AGENCY_OPERATIONAL_BRANCH_ID:scope.neonBranch,AGENCY_OPERATIONAL_ENDPOINT_ID:scope.neonEndpoint,AGENCY_DB_HOST:host,AGENCY_OPERATIONAL_DB_HOST:host,AUTH0_DOMAIN:"synthetic.auth0.com",AUTH0_ISSUER:"https://synthetic.auth0.com/",AGENCY_OWNER_SUB:"synthetic|owner"};
function fixture(){return {envs:[...Object.entries(plain).map(([key,value])=>({key,value,type:"plain",target:["preview"],gitBranch:"preview"})),...["DATABASE_URL","AUTH0_CLIENT_ID","AUTH0_CLIENT_SECRET","AUTH0_SECRET"].map(key=>({key,type:"sensitive",target:["preview"],gitBranch:"preview",value:"redacted-synthetic"}))]}}
const row=(d,k)=>d.envs.find(e=>e.key===k);
test("inventário isolado não atesta operação e não retorna valores",()=>{assert.deepEqual(verifyProbeInventory(fixture(),sha),{result:"PASS_PERMANENT_PROBE_INVENTORY_METADATA_ONLY",operationalAdmission:"NOT_ATTESTED"})});
test("preserva bindings de outras branches e Production",()=>{const d=fixture();d.envs.push({key:"AUTH0_SECRET",target:["production"],type:"sensitive"},{key:"AUTH0_SECRET",target:["preview"],gitBranch:"historical",type:"sensitive"});assert.equal(verifyProbeInventory(d,sha).result,"PASS_PERMANENT_PROBE_INVENTORY_METADATA_ONLY")});
test("permite fallback Preview genérico preservando override exato da branch",()=>{const d=fixture();for(const key of ["AUTH0_CLIENT_ID","AUTH0_CLIENT_SECRET","AUTH0_SECRET"])d.envs.push({key,type:"sensitive",target:["preview"],value:"redacted-generic"});assert.equal(verifyProbeInventory(d,sha).result,"PASS_PERMANENT_PROBE_INVENTORY_METADATA_ONLY")});
for(const [name,mutate] of [
 ["SHA ausente",d=>d.envs=d.envs.filter(e=>e.key!=="PEOS_PREVIEW_BUILD_APPROVED_SHA")],
 ["SHA divergente",d=>row(d,"PEOS_PREVIEW_BUILD_APPROVED_SHA").value="a".repeat(40)],
 ["API habilitada",d=>row(d,"AGENCY_OPERATIONAL_API_ENABLED").value="true"],
 ["host divergente",d=>row(d,"AGENCY_DB_HOST").value="example.invalid"],
 ["endpoint divergente",d=>row(d,"AGENCY_OPERATIONAL_ENDPOINT_ID").value="ep-other"],
 ["alias divergente",d=>row(d,"APP_BASE_URL").value="https://other.vercel.app"],
 ["perfil legado",d=>row(d,"AGENCY_RUNTIME_PROFILE").value="legacy"],
 ["credencial genérica mista",d=>d.envs.push({key:"DATABASE_URL",target:["production","preview"],type:"sensitive"})],
 ["fallback Preview com tipo divergente",d=>d.envs.push({key:"AUTH0_SECRET",target:["preview"],type:"plain"})],
 ["fallback Preview duplicado",d=>d.envs.push({key:"AUTH0_SECRET",target:["preview"],type:"sensitive"},{key:"AUTH0_SECRET",target:["preview"],type:"sensitive"})],
 ["escopo desconhecido",d=>d.envs.push({key:"AUTH0_CLIENT_ID",type:"sensitive"})],
 ["escopo misto",d=>row(d,"DATABASE_URL").target.push("production")],
 ["credencial plain",d=>row(d,"AUTH0_CLIENT_SECRET").type="plain"],
 ["duplicata",d=>d.envs.push({...row(d,"DATABASE_URL")})],
 ["issuer divergente",d=>row(d,"AUTH0_ISSUER").value="https://other.auth0.com/"],
 ["domain incorreto",d=>row(d,"AUTH0_DOMAIN").value="example.invalid"],
 ["owner vazio",d=>row(d,"AGENCY_OWNER_SUB").value=""],
 ["inventário paginado",d=>d.pagination={next:1}]
])test("rejeita "+name,()=>{const d=fixture();mutate(d);assert.throws(()=>verifyProbeInventory(d,sha))});
