// Orçamento de tempo local: não substitui autorização remota ou prova de latência.
// A reserva de dez minutos continua intocada inclusive após falha de tempo.
import {performance} from "node:perf_hooks";
import {verifyE2EAuthorization} from "./permanent-e2e-contract.mjs";
const need=v=>{if(!v)throw Error("REJECTED")};
export const cleanupReserveMs=600000;
// Dois snapshots (duas ondas de 15s cada), prova HMAC (15s),
// leitura da autorização de custódia (15s), margem local (30s).
export const custodyGuardBudgetMs=120000;
export function createE2ETimeBudget(e,x,{clock=Date.now,monotonic=()=>performance.now()}={}){
 try{
  const raw=e.PEOS_PERMANENT_E2E_AUTHORIZATION,start=clock(),tick=monotonic();
  const authorization=verifyE2EAuthorization(raw,raw,x,start),expiry=Date.parse(authorization.expiresAt);
  need(Number.isFinite(tick)&&Number.isFinite(expiry));
  let lastWall=start,lastTick=tick,broken=false;
  const remaining=()=>{
   try{
    need(!broken);
    const now=clock(),m=monotonic();
    need(Number.isFinite(now)&&Number.isFinite(m)&&now>=lastWall&&m>=lastTick&&Math.abs((now-start)-(m-tick))<=2000);
    lastWall=now;lastTick=m;
    verifyE2EAuthorization(raw,e.PEOS_PERMANENT_E2E_AUTHORIZATION,x,now);
    return Math.min(expiry-now,expiry-start-(m-tick));
   }catch{broken=true;throw Error("HOLD_E2E_TIME_BUDGET_CLOCK_OR_AUTHORIZATION")}
  };
  const requireRemaining=ms=>{
   need(Number.isSafeInteger(ms)&&ms>=0&&ms<=3600000);
   if(remaining()<=cleanupReserveMs+ms)throw Error("HOLD_E2E_TIME_BUDGET_INSUFFICIENT");
  };
  const runGuard=async fn=>{
   need(typeof fn==="function");
   requireRemaining(custodyGuardBudgetMs);
   const begin=monotonic();
   try{
    const v=await fn();
    const end=monotonic();
    need(Number.isFinite(end)&&end>=begin&&end-begin<=custodyGuardBudgetMs);
    requireRemaining(0);
    return v;
   }catch{broken=true;throw Error("HOLD_E2E_TIME_BUDGET_GUARD")}
  };
  return Object.freeze({remaining,requireRemaining,runGuard});
 }catch{throw Error("HOLD_E2E_TIME_BUDGET_CONFIG")}
}
