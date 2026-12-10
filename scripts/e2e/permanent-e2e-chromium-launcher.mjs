// Launcher fixo. Não instala pacotes, nem concede autorização de execução.
// O diretório Playwright deve ser preparado sem credenciais de provedores.
// A versão fixa não substitui auditoria de cadeia de suprimentos.
import {createRequire} from "node:module";
import {join,isAbsolute,resolve,relative} from "node:path";
import {lstat,realpath} from "node:fs/promises";
import {verifyPreparedE2EDispatch} from "./permanent-e2e-executor.mjs";
import {verifyE2EAuthorization} from "./permanent-e2e-contract.mjs";
import {exercisePreparedBrowserCore} from "./permanent-e2e-prepared-custody.mjs";
const need=v=>{if(!v)throw Error("REJECTED")};
export const playwrightVersion="1.65.1";
async function safeDirectory(path,privateMode=false){
 need(typeof path==="string"&&isAbsolute(path)&&resolve(path)===path&&await realpath(path)===path);
 const d=await lstat(path);
 need(d.isDirectory()&&!d.isSymbolicLink()&&d.uid===process.getuid()&&(privateMode?(d.mode&0o7777)===0o700:(d.mode&0o7022)===0));
}
function inside(root,path){
 const r=relative(root,path);
 need(r!==""&&r!==".."&&!r.startsWith("../")&&!isAbsolute(r));
}
export async function resolvePreparedChromium(e){
 let stage="RUNNER_ROOT";
 try{
  await safeDirectory(e.RUNNER_TEMP);
  const home=join(e.RUNNER_TEMP,"peos-permanent-e2e-playwright");
  const browsers=join(home,"browsers");
  stage="PRIVATE_DIRECTORIES";
  await safeDirectory(home,true);await safeDirectory(browsers,true);
  // Playwright lê essa configuração ao carregar o módulo. Não aceitar
  // variáveis de override para selecionar outro browser ou instalação.
  stage="BROWSER_PATH_BINDING";
  need(process.env.PLAYWRIGHT_BROWSERS_PATH===browsers&&e.PLAYWRIGHT_BROWSERS_PATH===browsers);
  stage="PACKAGE_RESOLUTION";
  const require=createRequire(join(home,"package.json"));
  for(const name of ["playwright","playwright-core"]){
   const path=require.resolve(name+"/package.json");
   inside(home,path);need(await realpath(path)===path);
   const pkg=require(path);need(pkg.name===name&&pkg.version===playwrightVersion);
  }
  stage="PACKAGE_ENTRY";
  const entry=require.resolve("playwright");
  inside(home,entry);need(await realpath(entry)===entry);
  const {chromium}=require(entry);
  stage="EXECUTABLE_PATH";
  const executable=chromium.executablePath();
  inside(browsers,executable);need(await realpath(executable)===executable);
  stage="EXECUTABLE_PERMISSIONS";
  const st=await lstat(executable);
  need(st.isFile()&&!st.isSymbolicLink()&&st.uid===process.getuid()&&(st.mode&0o7022)===0&&(st.mode&0o100)!==0);
  return Object.freeze({chromium,executable,home});
 }catch{throw Error("HOLD_PREPARED_CHROMIUM_RESOLUTION_"+stage)}
}
export async function launchPreparedChromium(e=process.env){
 try{
  const {chromium,executable,home}=await resolvePreparedChromium(e);
  // Sem credenciais Auth0, GitHub, Neon, B2 ou Vercel no ambiente filho.
  // Não aceitar proxy, executablePath ou flags definidos pelo operador.
  return await chromium.launch({headless:true,executablePath:executable,chromiumSandbox:true,timeout:30000,env:{PATH:"/usr/bin:/bin",HOME:home,LANG:"C.UTF-8",LC_ALL:"C.UTF-8"}});
 }catch(err){
  const m=String(err?.message??"");
  // Somente códigos fixos; mensagens do Playwright podem conter argumentos,
  // caminhos ou outros detalhes que não devem ser registrados.
  const reason=/^HOLD_PREPARED_CHROMIUM_RESOLUTION_(RUNNER_ROOT|PRIVATE_DIRECTORIES|BROWSER_PATH_BINDING|PACKAGE_RESOLUTION|PACKAGE_ENTRY|EXECUTABLE_PATH|EXECUTABLE_PERMISSIONS)$/.test(m)?m:/No usable sandbox|Failed to move to new namespace|namespace sandbox|apparmor/i.test(m)?"SANDBOX_UNAVAILABLE":/error while loading shared libraries|missing dependencies/i.test(m)?"SYSTEM_DEPENDENCY":/Timeout/i.test(m)?"TIMEOUT":"STARTUP_REJECTED";
  throw Error("HOLD_PREPARED_CHROMIUM_LAUNCH_"+reason);
 }
}
export async function runPreparedBrowserComponent(e=process.env){
 let browser;
 try{
  const x=verifyPreparedE2EDispatch(e),raw=e.PEOS_PERMANENT_E2E_AUTHORIZATION;
  verifyE2EAuthorization(raw,e.PEOS_PERMANENT_E2E_AUTHORIZATION,x,Date.now());
  browser=await launchPreparedChromium(e);
  verifyE2EAuthorization(raw,e.PEOS_PERMANENT_E2E_AUTHORIZATION,x,Date.now());
  const r=await exercisePreparedBrowserCore(browser,e);
  need(r.result==="PASS_PERMANENT_BROWSER_CORE_COMPONENT_ONLY"&&r.operationalAdmission==="NOT_ATTESTED"&&r.liveExecutionAuthorized===false);
  return r;
 }catch{throw Error("HOLD_PREPARED_BROWSER_COMPONENT")}
 finally{if(browser)try{await browser.close()}catch{throw Error("HOLD_PREPARED_CHROMIUM_CLOSE")}}
}
