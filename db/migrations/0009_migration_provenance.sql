-- P3: strengthen migration provenance across the complete nine-version chain.
-- The source_commit column is the chain-origin anchor; this migration's own
-- contents are independently authenticated by the SHA-256 manifest.
-- Applied only by the hash-verified PG19 bootstrap or guarded P2 upgrade.
-- Never run on Production.
BEGIN;
SET LOCAL ROLE agenciador_owner;

ALTER TABLE agency.schema_migrations
  DROP CONSTRAINT schema_migrations_version_check;
ALTER TABLE agency.schema_migrations
  ADD CONSTRAINT schema_migrations_version_check
  CHECK (version ~ '^000[1-9]$');

CREATE OR REPLACE FUNCTION agency.migration_history_matches(p_expected jsonb)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
  SELECT count(*) = 9
    AND count(DISTINCT source_commit) = 1
    AND coalesce(jsonb_object_agg(version, sha256), '{}'::jsonb) = p_expected
    AND coalesce(bool_and(source_commit ~ '^[0-9a-f]{40}$'), false)
  FROM agency.schema_migrations
$$;

REVOKE ALL ON FUNCTION agency.migration_history_matches(jsonb)
  FROM PUBLIC, agenciador_runtime, agenciador_audit_reader,
       agenciador_migrator, agenciador_migrator_login, agenciador_audit_login;
GRANT EXECUTE ON FUNCTION agency.migration_history_matches(jsonb)
  TO agenciador_runtime;

-- Record the exact file digest supplied by the hash-verifying executor.
-- For an existing database, preserve its verified chain-origin source_commit.
-- For a fresh bootstrap, use the commit of the complete bootstrap source tree.
DO $record_migration$
DECLARE
  chain_source text := current_setting('agency.migration_source_commit', true);
  migration_digest text := current_setting('agency.migration_0009_sha256', true);
BEGIN
  IF chain_source IS NULL OR chain_source !~ '^[0-9a-f]{40}$'
     OR migration_digest IS NULL OR migration_digest !~ '^[0-9a-f]{64}$' THEN
    RAISE EXCEPTION 'MIGRATION_0009_PROVENANCE_BINDING_REQUIRED';
  END IF;
  IF EXISTS (
    SELECT 1 FROM agency.schema_migrations
    WHERE source_commit <> chain_source
  ) THEN
    RAISE EXCEPTION 'MIGRATION_0009_CHAIN_SOURCE_MISMATCH';
  END IF;
  IF EXISTS (
    SELECT 1 FROM agency.schema_migrations
    WHERE version = '0009'
  ) THEN
    RAISE EXCEPTION 'MIGRATION_0009_ALREADY_RECORDED';
  END IF;
  INSERT INTO agency.schema_migrations(version, sha256, source_commit)
  VALUES ('0009', migration_digest, chain_source);
END
$record_migration$;

COMMIT;
