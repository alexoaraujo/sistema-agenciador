import {authClient,authConfig} from "../../lib/auth0";
import {ownerAccess} from "../../lib/owner-access";
import {operationalEnabled} from "../../lib/operational-db";
import Operations from "./operations";
export const dynamic="force-dynamic";
export const runtime="nodejs";
export default async function OperationsPage(){
 const config=authConfig();
 if(!config||!operationalEnabled())return <main className="shell"><section className="panel"><h1>Operações indisponíveis</h1><p>O ambiente de validação P2 não está habilitado.</p><a href="/">Voltar</a></section></main>;
 let decision:200|401|403;
 try{decision=ownerAccess(await authClient(config).getSession(),config);}catch{return <main className="shell"><section className="panel"><h1>Serviço indisponível</h1><a href="/">Voltar</a></section></main>;}
 if(decision!==200)return <main className="shell"><section className="panel"><h1>{decision===401?"Acesso autenticado":"Acesso não autorizado"}</h1>{decision===401?<a href="/auth/login?returnTo=%2Foperacoes">Entrar</a>:<a href="/auth/logout">Sair</a>}</section></main>;
 return <Operations/>;
}
