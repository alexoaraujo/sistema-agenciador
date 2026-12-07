import { neon } from "@neondatabase/serverless";
import { runtimeDatabaseBinding } from "./database-binding.mjs";
import { guardSql } from "./operational-guard.mjs";

export async function verifyDatabaseOwner(issuer: string, subject: string): Promise<boolean> {
  const binding = runtimeDatabaseBinding(process.env);
  if (!binding) throw new Error("database configuration rejected");

  const sql = neon(binding.connection);
  const [, , rows] = await sql.transaction([
    sql.query("SET LOCAL ROLE agenciador_runtime", []),
    sql.query(
      "SELECT set_config('agency.issuer',$1,true), set_config('agency.subject',$2,true)",
      [issuer, subject],
    ),
    sql.query(guardSql, []),
  ]);

  if (rows.length !== 1 || rows[0].restricted !== true) {
    throw new Error("database role rejected");
  }
  if (rows[0].schema_ready !== true) {
    throw new Error("database schema rejected");
  }
  return rows[0].allowed === true;
}
