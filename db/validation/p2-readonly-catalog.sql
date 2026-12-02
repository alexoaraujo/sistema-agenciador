-- P2 read-only catalog contract for the seven-migration operational schema.
-- Run only on the attested isolated PostgreSQL 19 branch.
-- Every returned boolean must be true. This is not an Auth0 or HTTP E2E test.
WITH expected(name, runtime_read, audit_read) AS (
  VALUES
    ('companies', true, false),
    ('drivers', true, false),
    ('vehicles', true, false),
    ('loads', true, false),
    ('freights', true, false),
    ('owner_identity', false, false),
    ('audit_events', false, true),
    ('commission_receipts', false, false),
    ('commission_reversals', false, false),
    ('schema_migrations', false, true)
), actual AS (
  SELECT
    c.relname AS name,
    c.oid,
    c.relrowsecurity,
    c.relforcerowsecurity,
    pg_get_userbyid(c.relowner) AS owner
  FROM pg_class c
  JOIN pg_namespace n ON n.oid = c.relnamespace
  WHERE n.nspname = 'agency' AND c.relkind = 'r'
), checks AS (
  SELECT
    current_setting('server_version_num')::integer BETWEEN 190000 AND 199999 AS pg19,
    (SELECT count(*) = 10 FROM actual) AS exact_table_count,
    (
      SELECT count(*) = 10 AND coalesce(bool_and(
        a.relrowsecurity
        AND a.relforcerowsecurity
        AND a.owner = 'agenciador_owner'
        AND has_table_privilege('agenciador_runtime', a.oid, 'SELECT') = e.runtime_read
        AND NOT has_table_privilege('agenciador_runtime', a.oid, 'INSERT,UPDATE,DELETE,TRUNCATE')
        AND has_table_privilege('agenciador_audit_reader', a.oid, 'SELECT') = e.audit_read
        AND NOT has_table_privilege('agenciador_audit_reader', a.oid, 'INSERT,UPDATE,DELETE,TRUNCATE')
      ), false)
      FROM expected e
      JOIN actual a ON a.name = e.name
    ) AS table_acl_rls,
    (
      SELECT count(*) = 5
        AND count(DISTINCT tablename) = 5
        AND array_agg(tablename::text ORDER BY tablename::text) =
          ARRAY['companies', 'drivers', 'freights', 'loads', 'vehicles']::text[]
        AND coalesce(bool_and(
          policyname = 'runtime_read'
          AND permissive = 'PERMISSIVE'
          AND roles = ARRAY['agenciador_runtime']::name[]
          AND cmd = 'SELECT'
          AND qual = 'agency.is_owner()'
          AND with_check IS NULL
        ), false)
      FROM pg_policies
      WHERE schemaname = 'agency'
        AND (
          roles @> ARRAY['agenciador_runtime']::name[]
          OR roles @> ARRAY['agenciador_runtime_login']::name[]
          OR roles @> ARRAY['public']::name[]
        )
    ) AS runtime_policies,
    (
      SELECT count(*) = 1 AND coalesce(bool_and(
        p.prosecdef
        AND p.provolatile = 's'
        AND pg_get_userbyid(p.proowner) = 'agenciador_owner'
        AND p.proconfig = ARRAY['search_path=pg_catalog, pg_temp']
        AND has_function_privilege('agenciador_runtime', p.oid, 'EXECUTE')
        AND NOT has_function_privilege('agenciador_audit_reader', p.oid, 'EXECUTE')
        AND NOT EXISTS (
          SELECT 1
          FROM aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
          WHERE a.grantee = 0 AND a.privilege_type = 'EXECUTE'
        )
      ), false)
      FROM pg_proc p
      JOIN pg_namespace n ON n.oid = p.pronamespace
      WHERE n.nspname = 'agency' AND p.proname = 'is_owner' AND p.pronargs = 0
    ) AS owner_function,
    (
      SELECT count(*) = 2 AND coalesce(bool_and(
        NOT rolsuper
        AND NOT rolbypassrls
        AND NOT rolcreaterole
        AND NOT rolcreatedb
        AND NOT rolinherit
        AND rolcanlogin = (rolname = 'agenciador_runtime_login')
      ), false)
      FROM pg_roles
      WHERE rolname IN ('agenciador_runtime', 'agenciador_runtime_login')
    ) AS runtime_role_flags,
    NOT pg_has_role('agenciador_runtime_login', 'neon_superuser', 'MEMBER')
      AND NOT pg_has_role('agenciador_runtime_login', 'agenciador_owner', 'MEMBER')
      AND NOT pg_has_role('agenciador_runtime_login', 'agenciador_migrator', 'MEMBER')
      AND NOT pg_has_role('agenciador_runtime_login', 'agenciador_audit_reader', 'MEMBER')
      AND pg_has_role('agenciador_runtime_login', 'agenciador_runtime', 'MEMBER')
      AS runtime_membership
)
SELECT * FROM checks;
