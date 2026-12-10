-- P3 migration provenance contract. Run only on a disposable PostgreSQL 19 bootstrap.
-- Read-only assertions: no rows, roles, grants, or migration history are changed.
DO $test$
DECLARE
  expected jsonb := '{"0001":"1667fd31ba9bbb1a556c52a7892e99f25cd7f9503df9566471dcfc385bc1ef25","0002":"a1be30ccda5361cdf133d500272c7458490a224a495152ea0ca7b7378d04d6c9","0003":"6b727f05e00b1ab5334016ef4ceb43a64686f1b04482ca6143f1e599c2a58d43","0004":"677a9436cd6d83568d822d52004e24582d2a98b2e3209f7309039aff66b9a8b0","0005":"4e788b862cc4b0ad8f5a9a5c319403df9983c6139bf78aad324072fd951624b2","0006":"6cfc6c020c424744437c575ed26e23f43042c2d4d1f84ed05288d33cd8451563","0007":"467abce310102540782b84a72a2d78f3c2566da31def033126b61af28abb9766","0008":"523d9f20a2c8920dceab6962732f883e4bc3e4f4d9da99f3e009c8f123f64e27","0009":"d2ab6250ae21381dc94a5e97387a944077508dbfc7ba5a5706450db7f717c084"}'::jsonb;
  altered jsonb;
  definition text;
BEGIN
  IF current_setting('server_version_num')::integer NOT BETWEEN 190000 AND 199999 THEN
    RAISE EXCEPTION 'TEST_REQUIRES_POSTGRESQL_19';
  END IF;
  IF (SELECT count(*) FROM agency.schema_migrations) <> 9 THEN
    RAISE EXCEPTION 'TEST_MIGRATION_COUNT';
  END IF;
  IF (SELECT count(DISTINCT source_commit) FROM agency.schema_migrations) <> 1 THEN
    RAISE EXCEPTION 'TEST_SOURCE_COMMIT_DIVERGENCE';
  END IF;
  IF NOT agency.migration_history_matches(expected) THEN
    RAISE EXCEPTION 'TEST_EXACT_HISTORY_REJECTED';
  END IF;
  altered := expected || jsonb_build_object('0001', repeat('0', 64));
  IF agency.migration_history_matches(altered) THEN
    RAISE EXCEPTION 'TEST_ALTERED_HASH_ACCEPTED';
  END IF;
  altered := expected - '0009';
  IF agency.migration_history_matches(altered) THEN
    RAISE EXCEPTION 'TEST_MISSING_VERSION_ACCEPTED';
  END IF;
  SELECT pg_get_functiondef('agency.migration_history_matches(jsonb)'::regprocedure)
    INTO definition;
  IF definition !~* 'count\\s*\\(\\s*distinct\\s+source_commit\\s*\\)\\s*=\\s*1' THEN
    RAISE EXCEPTION 'TEST_SOURCE_COMMIT_GUARD_MISSING';
  END IF;
  IF NOT has_function_privilege('agenciador_runtime',
       'agency.migration_history_matches(jsonb)', 'EXECUTE')
     OR EXISTS (
       SELECT 1 FROM pg_proc p
       CROSS JOIN LATERAL aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) acl
       WHERE p.oid = 'agency.migration_history_matches(jsonb)'::regprocedure
         AND acl.grantee = 0 AND acl.privilege_type = 'EXECUTE'
     ) THEN
    RAISE EXCEPTION 'TEST_FUNCTION_GRANTS';
  END IF;
END $test$;
SELECT 'PASS_P3_EXACT_NINE_MIGRATION_HASHES_SINGLE_SOURCE_COMMIT_AND_NEGATIVE_CASES';
