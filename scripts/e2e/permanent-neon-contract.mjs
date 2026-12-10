// Permanent Neon identity contract. Offline/readback validation only.
// Does not authenticate, provision, grant privileges, or authorize live probes.
const PROJECT="steep-fog-20143280";
const PARENT="br-jolly-queen-b6lebjzw";
const profiles=Object.freeze({
 preview:Object.freeze({branch:"br-quiet-feather-b6j6fdvc",endpoint:"ep-old-recipe-b6ejcurh"}),
 development:Object.freeze({branch:"br-royal-moon-b6mpjt1v",endpoint:"ep-plain-mountain-b6yk11kh"})
});
// Both purposes use independent sessions of the restricted runtime login.
// The historical concurrency role remains NOLOGIN; never activate it here.
const roles=Object.freeze({runtime:"agenciador_runtime_login",concurrency:"agenciador_runtime_login"});
const need=(ok,code)=>{if(!ok)throw Error(code)};
export function permanentNeonProfile(name){
 need(typeof name==="string"&&Object.hasOwn(profiles,name),"PERMANENT_PROFILE_REJECTED");
 const p=profiles[name];
 return Object.freeze({project:PROJECT,parent:PARENT,name,branch:p.branch,endpoint:p.endpoint,
 host:p.endpoint+".c-2.sa-east-1.aws.neon.tech",database:"agenciador"});
}
export function verifyPermanentNeonReadback(name,branch,endpoint){
 const p=permanentNeonProfile(name);
 need(branch?.id===p.branch&&branch.project_id===p.project&&branch.parent_id===p.parent&&
 branch.name===p.name&&branch.default===false&&branch.current_state==="ready"&&
 branch.expires_at==null,"PERMANENT_BRANCH_REJECTED");
 need(endpoint?.id===p.endpoint&&endpoint.project_id===p.project&&endpoint.branch_id===p.branch&&
 endpoint.host===p.host&&endpoint.type==="read_write"&&endpoint.disabled===false,"PERMANENT_ENDPOINT_REJECTED");
 return Object.freeze({result:"PASS_PERMANENT_NEON_IDENTITY_ONLY",profile:name,operationalAdmission:"NOT_ATTESTED"});
}
export function verifyPermanentConnection(name,purpose,value){
 const p=permanentNeonProfile(name);
 need(typeof purpose==="string"&&Object.hasOwn(roles,purpose),"PURPOSE_REJECTED");
 // A porta explícita também é rejeitada pelo runtime; mantenha os contratos alinhados.
 // Never return or log the supplied URL or parsed credentials.
 let u,secret,authority;
 try{u=new URL(value);secret=decodeURIComponent(u.password);authority=value.split("://",2)[1]?.split("/",1)[0]}catch{throw Error("CONNECTION_REJECTED")}
 need(typeof value==="string"&&(u.protocol==="postgres:"||u.protocol==="postgresql:")&&
 authority?.endsWith("@"+p.host)&&u.hostname===p.host&&!u.port&&u.pathname==="/"+p.database&&
 u.username===roles[purpose]&&secret.length>0&&!/[\u0000-\u001f\u007f]/.test(secret)&&
 !value.includes("#")&&!u.hash&&[...u.searchParams].length===2&&u.searchParams.get("sslmode")==="verify-full"&&
 u.searchParams.get("channel_binding")==="require","CONNECTION_REJECTED");
 return Object.freeze({result:"PASS_PERMANENT_CONNECTION_FORMAT_ONLY",profile:name,purpose,operationalAdmission:"NOT_ATTESTED"});
}
