import { neon } from "@neondatabase/serverless";
import { guardedQuery } from "./operational-http.mjs";

type Identity = {issuer: string; subject: string};
type Operation = Parameters<typeof guardedQuery>[0] & {values: (string | number | null)[]};

export function operationalEnabled() {
  return process.env.VERCEL_ENV === "preview" &&
    process.env.AGENCY_OPERATIONAL_API_ENABLED === "true" &&
    !!process.env.AGENCY_OPERATIONAL_DB_HOST &&
    process.env.AGENCY_OPERATIONAL_DB_HOST === process.env.AGENCY_DB_HOST;
}
export async function executeOperational(auth: Identity, op: Operation) {
  if (!operationalEnabled()) throw new Error("operational API disabled");
  const connection = process.env.DATABASE_URL;
  if (!connection) throw new Error("database unavailable");
  const u = new URL(connection);
  if (!["postgres:", "postgresql:"].includes(u.protocol) ||
      u.username !== "agenciador_runtime_login" || !u.password ||
      u.hostname !== process.env.AGENCY_OPERATIONAL_DB_HOST ||
      !u.hostname.endsWith(".neon.tech") || u.hostname.includes("-pooler.") ||
      u.port || u.hash || u.pathname !== "/agenciador_db" ||
      u.searchParams.getAll("sslmode").length !== 1 || u.searchParams.get("sslmode") !== "verify-full")
    throw new Error("database configuration rejected");
  const sql = neon(connection);
  const [, , rows] = await sql.transaction([
    sql.query("SET LOCAL ROLE agenciador_runtime", []),
    sql.query("SELECT set_config('agency.issuer',$1,true),set_config('agency.subject',$2,true)", [auth.issuer,auth.subject]),
    sql.query(guardedQuery(op), op.values)
  ]);
  return rows.length === 1 ? rows[0] : null;
}
