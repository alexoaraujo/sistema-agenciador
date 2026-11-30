import { neon } from "@neondatabase/serverless";
import { guardedQuery } from "./operational-http.mjs";
import { operationalBinding } from "./operational-binding.mjs";

type Identity = {issuer: string; subject: string};
type Operation = Parameters<typeof guardedQuery>[0] & {values: (string | number | null)[]};

export function operationalEnabled() {
  return operationalBinding(process.env)!==null;
}
export async function executeOperational(auth: Identity, op: Operation) {
  const binding=operationalBinding(process.env);
  if (!binding || !binding.connection) throw new Error("operational API disabled");
  // The SDK uses HTTPS transport; libpq TLS/channel binding is attested separately.
  const sql=neon(binding.connection);
  const [, , , rows]=await sql.transaction([
    sql.query("SET LOCAL ROLE agenciador_runtime", []),
    sql.query("SET LOCAL statement_timeout = '10s'", []),
    sql.query("SELECT set_config('agency.issuer',$1,true),set_config('agency.subject',$2,true)", [auth.issuer,auth.subject]),
    sql.query(guardedQuery(op), op.values)
  ]);
  return rows.length===1 ? rows[0] : null;
}
