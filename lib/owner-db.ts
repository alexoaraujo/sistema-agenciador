import { neon } from "@neondatabase/serverless";

export async function verifyDatabaseOwner(issuer: string, subject: string): Promise<boolean> {
  const connection = process.env.DATABASE_URL;
  if (!connection) throw new Error("database unavailable");
  const u = new URL(connection);
  if (!["postgres:", "postgresql:"].includes(u.protocol) || u.username !== "agenciador_runtime_login" || !u.hostname.endsWith(".neon.tech") || u.pathname !== "/agenciador_db" || u.searchParams.get("sslmode") !== "verify-full") throw new Error("database configuration rejected");
  // Neon HTTPS transport performs certificate validation. Transaction-local context
  // cannot survive into another request; never accept issuer/subject from a browser.
  const sql = neon(connection);
  const [, , rows] = await sql.transaction([
    sql`SET LOCAL ROLE agenciador_runtime`,
    sql`SELECT set_config('agency.issuer', ${issuer}, true), set_config('agency.subject', ${subject}, true)`,
    sql`SELECT agency.is_owner() AS allowed, session_user = 'agenciador_runtime_login' AND current_user = 'agenciador_runtime' AND NOT r.rolbypassrls AND NOT r.rolsuper AS restricted FROM pg_roles r WHERE r.rolname = session_user`
  ]);
  if (rows.length !== 1 || rows[0].restricted !== true) throw new Error("database role rejected");
  return rows[0].allowed === true;
}
