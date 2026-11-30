import { neon } from "@neondatabase/serverless";

export async function verifyDatabaseOwner(issuer: string, subject: string): Promise<boolean> {
  const connection = process.env.DATABASE_URL;
  const expectedHost = process.env.AGENCY_DB_HOST;
  if (!connection || !expectedHost) throw new Error("database unavailable");
  const u = new URL(connection);
  if (!["postgres:", "postgresql:"].includes(u.protocol) || u.username !== "agenciador_runtime_login" || u.hostname !== expectedHost || !u.hostname.endsWith(".neon.tech") || !!u.port || !!u.hash || !u.password || u.searchParams.getAll("sslmode").length !== 1 || u.pathname !== "/agenciador_db" || u.searchParams.get("sslmode") !== "verify-full") throw new Error("database configuration rejected");
  // Neon HTTPS transport performs certificate validation. Transaction-local context
  // cannot survive into another request; never accept issuer/subject from a browser.
  const sql = neon(connection);
  const [, , rows] = await sql.transaction([
    sql`SET LOCAL ROLE agenciador_runtime`,
    sql`SELECT set_config('agency.issuer', ${issuer}, true), set_config('agency.subject', ${subject}, true)`,
    sql`SELECT agency.is_owner() AS allowed, session_user = 'agenciador_runtime_login' AND current_user = 'agenciador_runtime' AND NOT r.rolbypassrls AND NOT r.rolsuper AND NOT r.rolcreaterole AND NOT r.rolcreatedb AND NOT r.rolinherit AND NOT pg_has_role(session_user, 'agenciador_owner', 'MEMBER') AND NOT pg_has_role(session_user, 'agenciador_migrator', 'MEMBER') AND NOT pg_has_role(session_user, 'agenciador_audit_reader', 'MEMBER') AND NOT pg_has_role(session_user, 'neon_superuser', 'MEMBER') AND EXISTS (SELECT 1 FROM pg_roles g WHERE g.rolname = current_user AND NOT g.rolcanlogin AND NOT g.rolsuper AND NOT g.rolbypassrls AND NOT g.rolcreaterole AND NOT g.rolcreatedb AND NOT g.rolinherit) AND current_setting('server_version_num')::integer BETWEEN 190000 AND 199999 AS restricted,
      (SELECT count(*) = 2 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='agency' AND c.relname IN ('commission_receipts','commission_reversals') AND c.relkind='r' AND c.relrowsecurity AND c.relforcerowsecurity) AND to_regclass('agency.commission_ledger') IS NOT NULL AND to_regprocedure('agency.reverse_commission_receipt(uuid,text,timestamp with time zone)') IS NOT NULL AND (SELECT count(*)=2 FROM pg_trigger t JOIN pg_class c ON c.oid=t.tgrelid JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='agency' AND NOT t.tgisinternal AND t.tgenabled IN ('O','A') AND ((c.relname='commission_receipts' AND t.tgname='receipts_append_only') OR (c.relname='commission_reversals' AND t.tgname='reversals_append_only'))) AND NOT has_table_privilege(current_user,to_regclass('agency.commission_receipts'),'INSERT,UPDATE,DELETE,TRUNCATE') AND NOT has_table_privilege(current_user,to_regclass('agency.commission_reversals'),'INSERT,UPDATE,DELETE,TRUNCATE') AND NOT has_table_privilege(current_user,to_regclass('agency.commission_ledger'),'SELECT') AND NOT has_function_privilege(current_user,to_regprocedure('agency.record_commission_receipt(uuid,bigint,text,timestamp with time zone)'),'EXECUTE') AND NOT has_function_privilege(current_user,to_regprocedure('agency.reverse_commission_receipt(uuid,text,timestamp with time zone)'),'EXECUTE') AS schema_ready FROM pg_roles r WHERE r.rolname = session_user`
  ]);
  if (rows.length !== 1 || rows[0].restricted !== true) throw new Error("database role rejected");
  if (rows[0].schema_ready !== true) throw new Error("database schema rejected");
  return rows[0].allowed === true;
}
