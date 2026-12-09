// Ciclo de usuário temporário; uso futuro exclusivamente pelo controlador protegido.
// Não possui CLI ou instalação de credenciais. Sem alterações de clientes/roles.
import {randomBytes} from "node:crypto";
const domain="https://web-sistema-agenciador.us.auth0.com";
const need=v=>{if(!v)throw Error("REJECTED")};
const userId=v=>typeof v==="string"&&/^auth0\|[A-Za-z0-9_-]{1,200}$/.test(v);
const text=v=>typeof v==="string"&&v.length>0&&v.length<=2048&&!/[\u0000-\u001f\u007f]/.test(v);
const scopes=["create:users","delete:users","read:users"].sort();
export async function withTemporaryNonOwner(e,{guard,journal,operation,fetcher=fetch}){
 let intent,id,token,credentials,creationAttempted=false;
 const cleanError=()=>Error("HOLD_TEMPORARY_AUTH0_USER_OR_CLEANUP");
 try{
  need([guard,journal,operation].every(f=>typeof f==="function")&&e.AUTH0_DOMAIN==="web-sistema-agenciador.us.auth0.com"&&userId(e.AGENCY_OWNER_SUB)&&text(e.AUTH0_E2E_MGMT_CLIENT_ID)&&text(e.AUTH0_E2E_MGMT_CLIENT_SECRET)&&e.AUTH0_E2E_MGMT_CLIENT_ID!==e.AUTH0_CLIENT_ID&&text(e.AUTH0_E2E_CONNECTION)&&/^[a-zA-Z0-9_-]{1,100}$/.test(e.AUTH0_E2E_CONNECTION)&&/^[a-z0-9][a-z0-9.-]*\.[a-z]{2,}$/.test(e.AUTH0_E2E_EMAIL_DOMAIN??"")&&/^[1-9][0-9]{0,15}$/.test(e.GITHUB_RUN_ID??"")&&/^[1-9][0-9]{0,15}$/.test(e.GITHUB_RUN_ATTEMPT??""));
  const request=async(path,method,body,authorized=true)=>{
   need(path.startsWith("/")&&!path.startsWith("//"));
   const url=new URL(path,domain);need(url.origin===domain);
   const response=await fetcher(url.href,{method,headers:{Accept:"application/json",...(body!==undefined?{"content-type":"application/json"}:{}),...(authorized?{Authorization:"Bearer "+token}:{})},...(body!==undefined?{body:JSON.stringify(body)}:{}),redirect:"error",cache:"no-store",credentials:"omit",signal:AbortSignal.timeout(15000)});
   need(!response.redirected);
   return response;
  };
  const json=async r=>{
   need(/^application\/json(?:\s*;|$)/i.test(r.headers.get("content-type")??"")&&r.body);
   const reader=r.body.getReader(),parts=[];let size=0;
   try{while(true){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;need(size<=65536);parts.push(value)}}finally{try{await reader.cancel()}catch{}reader.releaseLock()}
   return JSON.parse(new TextDecoder("utf-8",{fatal:true}).decode(Buffer.concat(parts)));
  };
  await guard();
  const t=await request("/oauth/token","POST",{grant_type:"client_credentials",client_id:e.AUTH0_E2E_MGMT_CLIENT_ID,client_secret:e.AUTH0_E2E_MGMT_CLIENT_SECRET,audience:domain+"/api/v2/"},false);
  need(t.status===200);const body=await json(t);
  need(text(body.access_token)&&typeof body.scope==="string"&&JSON.stringify(body.scope.split(/\s+/).sort())===JSON.stringify(scopes)&&String(body.token_type).toLowerCase()==="bearer");
  token=body.access_token;
  const marker="peos-"+e.GITHUB_RUN_ID+"-"+e.GITHUB_RUN_ATTEMPT+"-"+randomBytes(16).toString("hex");
  const email=marker+"@"+e.AUTH0_E2E_EMAIL_DOMAIN;
  credentials={username:email,password:randomBytes(32).toString("base64url")+"Aa1!"};
  intent={marker,email,connection:e.AUTH0_E2E_CONNECTION};
  const identity=u=>userId(u?.user_id)&&u.user_id!==e.AGENCY_OWNER_SUB&&u.email===email&&u.app_metadata?.peos_e2e_marker===marker&&Array.isArray(u.identities)&&u.identities.length===1&&u.identities[0].provider==="auth0"&&u.identities[0].connection===intent.connection;
  const byId=async value=>request("/api/v2/users/"+encodeURIComponent(value),"GET");
  // A criação sem resposta pode ter sido efetivada. Não repetir POST.
  // Recuperar pelo email exato e exigir marcador aleatório em app_metadata.
  const recover=async()=>{
   const response=await request("/api/v2/users-by-email?email="+encodeURIComponent(email),"GET");
   need(response.status===200);const rows=await json(response);
   need(Array.isArray(rows)&&rows.length===1&&identity(rows[0]));
   return rows[0].user_id;
  };
  let primaryFailed=false, result;
  try{
   await guard();
   await journal({phase:"AUTH0_CREATE_INTENT",...intent});
   // O fsync pode consumir a janela da autorização: revalidar antes do POST.
   await guard();
   creationAttempted=true;
   const created=await request("/api/v2/users","POST",{connection:intent.connection,email,password:credentials.password,email_verified:false,verify_email:false,name:"PEOS temporary non-owner E2E",app_metadata:{peos_e2e_marker:marker}});
   need(created.status===201);
   const user=await json(created);need(identity(user));id=user.user_id;
   await journal({phase:"AUTH0_CREATED",...intent,userId:id});
   const readback=await byId(id);need(readback.status===200);
   const observed=await json(readback);need(identity(observed)&&observed.user_id===id);
   await guard();
   result=await operation(credentials);
  }catch{primaryFailed=true}
  finally{
   // Cleanup não depende da autorização de CRUD, mas usa token e identidade
   // restritos ao usuário desta execução. A futura rotina de recuperação
   // protegida deve ler o journal, sem permitir DELETE de IDs arbitrários.
   // Sem tentativa de POST, não pesquisar nem excluir usuário remoto.
   // Uma intenção já persistida permanece HOLD para reconciliação.
   if(creationAttempted)try{
    if(!id)id=await recover();
    need(userId(id)&&id!==e.AGENCY_OWNER_SUB);
    const check=await byId(id);
    need(check.status===200);
    const observed=await json(check);need(identity(observed)&&observed.user_id===id);
    const deleted=await request("/api/v2/users/"+encodeURIComponent(id),"DELETE");
    need(deleted.status===204);
    const absent=await byId(id);need(absent.status===404);
    await journal({phase:"AUTH0_DELETED_AND_ABSENT",...intent,userId:id});
   }catch{primaryFailed=true}
   credentials.password="";
  }
  need(!primaryFailed);
  return Object.freeze({result:"PASS_TEMPORARY_USER_LIFECYCLE_COMPONENT_ONLY",temporaryUserCleanup:"PASS",operationalAdmission:"NOT_ATTESTED",operationResult:result});
 }catch{throw cleanError()}
}
