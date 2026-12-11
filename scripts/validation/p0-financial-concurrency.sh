#!/usr/bin/env bash
set -euo pipefail
umask 077
# Ephemeral, local-only database; never reads DATABASE_URL or any repository secret.
image_id="${AGENCY_PG_IMAGE_ID:?audited image ID required}"
[[ "$image_id" =~ ^sha256:[a-f0-9]{64}$ ]]
test "$(docker image inspect --format '{{.Id}} {{.Os}}/{{.Architecture}}' "$image_id")" = "$image_id linux/amd64"
name="peos-pg19-$(python3 -c 'import uuid; print(uuid.uuid4().hex)')"
restore_name="${name}-restore"
upgrade_name="${name}-upgrade"
tmp=$(mktemp -d)
cleanup() {
  local rc=$?
  trap - EXIT
  for container in "$name" "$restore_name" "$upgrade_name"; do
    if docker container inspect "$container" >/dev/null 2>&1; then
      docker rm -fv "$container" >/dev/null || exit 1
    fi
    test -z "$(docker ps -aq --filter "name=^/$container$")" || exit 1
  done
  rm -rf -- "$tmp"
  test ! -e "$tmp" || exit 1
  echo PASS_FINANCIAL_SYNTHETIC_CLEANUP
  exit "$rc"
}
trap cleanup EXIT
docker run --pull=never -d --network none --name "$name" -e POSTGRES_PASSWORD=synthetic-ci-only -e POSTGRES_DB=agenciador_db "$image_id" >/dev/null
for i in $(seq 1 60); do
  if docker exec "$name" pg_isready -h 127.0.0.1 -U postgres -d agenciador_db >/dev/null 2>&1; then break; fi
  sleep 1
done
psql_db() { docker exec -i "$name" psql -X -v ON_ERROR_STOP=1 -U postgres -d "$1" "${@:2}"; }
psql_main() { psql_db agenciador_db "$@"; }
test "$(psql_main -Atc "SELECT current_setting('server_version_num')::int / 10000")" = 19
python3 scripts/admin/agency-bootstrap-pg19.py > "$tmp/bootstrap.sql"
psql_main < "$tmp/bootstrap.sql" >/dev/null
expected_migrations="$(python3 -c 'import json; print(len(json.load(open("db/migrations.sha256.json"))))')"
test "$(psql_main -Atc 'SELECT count(*) FROM agency.schema_migrations')" = "$expected_migrations"
echo PASS_HASHED_ATOMIC_PG19_BOOTSTRAP
psql_main < db/validation/p3-migration-provenance.sql >/dev/null
echo PASS_P3_MIGRATION_PROVENANCE
python3 scripts/admin/agency-upgrade-pg19.py selftest
docker run --pull=never -d --network none --name "$upgrade_name" -e POSTGRES_PASSWORD=synthetic-upgrade-only -e POSTGRES_DB=agenciador "$image_id" >/dev/null
for i in $(seq 1 60); do
  if docker exec "$upgrade_name" pg_isready -h 127.0.0.1 -U postgres -d agenciador >/dev/null 2>&1; then break; fi
  sleep 1
done
psql_upgrade() { docker exec -i "$upgrade_name" psql -X -v ON_ERROR_STOP=1 -U postgres -d "$1" "${@:2}"; }
python3 scripts/validation/agency-pg19-eight-migration-fixture.py > "$tmp/legacy-eight.sql"
psql_upgrade agenciador < "$tmp/legacy-eight.sql" >/dev/null
psql_upgrade agenciador -c "ALTER ROLE agenciador_migrator_login PASSWORD 'synthetic-ci-only'" >/dev/null
python3 scripts/admin/agency-upgrade-pg19.py > "$tmp/upgrade-nine.sql"
docker exec -i -e PGPASSWORD=synthetic-ci-only "$upgrade_name" psql -X -v ON_ERROR_STOP=1 -h 127.0.0.1 -U agenciador_migrator_login -d agenciador < "$tmp/upgrade-nine.sql" >/dev/null
psql_upgrade agenciador < db/validation/p3-migration-provenance.sql >/dev/null
# Re-entry must fail without modifying the nine-row ledger.
if docker exec -i -e PGPASSWORD=synthetic-ci-only "$upgrade_name" psql -X -v ON_ERROR_STOP=1 -h 127.0.0.1 -U agenciador_migrator_login -d agenciador < "$tmp/upgrade-nine.sql" > "$tmp/upgrade-repeat.log" 2>&1; then
  echo UNEXPECTED_UPGRADE_REENTRY; exit 1
fi
grep -Fq MIGRATION_0009_BASELINE_PROVENANCE_REJECTED "$tmp/upgrade-repeat.log"
psql_upgrade agenciador < db/validation/p3-migration-provenance.sql >/dev/null
echo PASS_PG19_UPGRADE_REENTRY_REJECTED
test "$(psql_upgrade agenciador -Atc "SELECT count(*) || ':' || count(DISTINCT source_commit) || ':' || min(source_commit) FROM agency.schema_migrations")" = "9:1:1d7af21ad116ff8e833f243cc9c0273abde832a2"
docker rm -fv "$upgrade_name" >/dev/null
test -z "$(docker ps -aq --filter "name=^/$upgrade_name$")"
echo PASS_PG19_EXISTING_EIGHT_TO_NINE_MIGRATION_UPGRADE
psql_main <<'SQL'
BEGIN;
SET LOCAL ROLE agenciador_owner;
INSERT INTO agency.owner_identity(issuer,subject) VALUES('https://synthetic.invalid/','fixture-owner');
COMMIT;
INSERT INTO agency.companies(id,name,city,uf) VALUES('10000000-0000-4000-8000-000000000001','synthetic concurrency','Test','SP');
INSERT INTO agency.drivers(id,name,availability,documents_checked_at) VALUES('10000000-0000-4000-8000-000000000002','synthetic driver','available',now());
INSERT INTO agency.vehicles(id,driver_id,kind,capacity_kg,plate,documents_checked_at) VALUES('10000000-0000-4000-8000-000000000003','10000000-0000-4000-8000-000000000002','truck',10000,'ZZZ9Z97',now());
INSERT INTO agency.loads(id,company_id,origin,destination,cargo,weight_kg,vehicle_kind,pickup_at) VALUES('10000000-0000-4000-8000-000000000004','10000000-0000-4000-8000-000000000001','A','B','synthetic',9000,'truck',now());
INSERT INTO agency.freights(id,load_id,driver_id,vehicle_id,freight_cents,commission_cents,commission_payer) VALUES('10000000-0000-4000-8000-000000000005','10000000-0000-4000-8000-000000000004','10000000-0000-4000-8000-000000000002','10000000-0000-4000-8000-000000000003',10000,1000,'contractor');
BEGIN;
SET LOCAL ROLE agenciador_owner;
SET LOCAL agency.issuer='https://synthetic.invalid/';
SET LOCAL agency.subject='fixture-owner';
SELECT agency.confirm_freight('10000000-0000-4000-8000-000000000005');
COMMIT;
SQL
psql_main < db/validation/p0-financial-ledger.sql >/dev/null
psql_main < db/validation/p1-operational-crud.sql >/dev/null
test "$(psql_main -Atc "SELECT count(*) FROM agency.companies WHERE name LIKE 'PEOS P1 %'")" = 0
echo PASS_OPERATIONAL_CRUD_AUTH_RLS_AUDIT_ROLLBACK
# Clone only the local synthetic database, run real HTTP + PG19, then destroy it.
psql_db postgres -c 'CREATE DATABASE agency_http_test TEMPLATE agenciador_db' >/dev/null
AGENCY_HTTP_TEST_CONTAINER="$name" node scripts/validation/p1-operational-http-e2e.mjs
psql_db postgres -c 'DROP DATABASE agency_http_test' >/dev/null
test "$(psql_db postgres -Atc "SELECT count(*) FROM pg_database WHERE datname='agency_http_test'")" = 0
echo PASS_HTTP_FIXTURE_DATABASE_REMOVED
# Benchmark separado: clone sintético, nunca o banco usado na validação financeira.
psql_db postgres -c 'CREATE DATABASE agency_search_bench TEMPLATE agenciador_db' >/dev/null
AGENCY_HTTP_TEST_CONTAINER="$name" node scripts/validation/p1-search-benchmark.mjs
psql_db postgres -c 'DROP DATABASE agency_search_bench' >/dev/null
test "$(psql_db postgres -Atc "SELECT count(*) FROM pg_database WHERE datname='agency_search_bench'")" = 0
echo PASS_SEARCH_BENCHMARK_DATABASE_REMOVED
# Run first connection until it is demonstrably holding the row lock during pg_sleep.
cat > "$tmp/winner.sql" <<'SQL'
SET application_name='peos-winner';
BEGIN;
SET LOCAL ROLE agenciador_owner;
SET LOCAL agency.issuer='https://synthetic.invalid/';
SET LOCAL agency.subject='fixture-owner';
SET LOCAL statement_timeout='35s';
SELECT agency.record_commission_receipt('10000000-0000-4000-8000-000000000005',600,'race-winner','2000-01-01T00:00:00Z');
SELECT pg_sleep(12);
COMMIT;
SQL
cat > "$tmp/loser.sql" <<'SQL'
SET application_name='peos-loser';
BEGIN;
SET LOCAL ROLE agenciador_owner;
SET LOCAL agency.issuer='https://synthetic.invalid/';
SET LOCAL agency.subject='fixture-owner';
SET LOCAL lock_timeout='25s';
DO $$ BEGIN
 BEGIN
  PERFORM agency.record_commission_receipt('10000000-0000-4000-8000-000000000005',600,'race-loser','2000-01-01T00:00:00Z');
  RAISE EXCEPTION 'TEST_OVERPAYMENT_NOT_REJECTED';
 EXCEPTION WHEN raise_exception THEN
  IF SQLERRM <> 'OVERPAYMENT' THEN RAISE; END IF;
 END;
END $$;
COMMIT;
SQL
psql_main < "$tmp/winner.sql" > "$tmp/winner.log" 2>&1 & winner=$!
holding=false
for i in $(seq 1 40); do
  if test "$(psql_main -Atc "SELECT count(*) FROM pg_stat_activity WHERE application_name='peos-winner' AND state='active' AND wait_event='PgSleep'")" = 1; then holding=true; break; fi
  sleep 0.2
done
test "$holding" = true
psql_main < "$tmp/loser.sql" > "$tmp/loser.log" 2>&1 & loser=$!
blocked=false
for i in $(seq 1 35); do
  if test "$(psql_main -Atc "SELECT count(*) FROM pg_stat_activity b JOIN pg_stat_activity a ON a.application_name='peos-winner' WHERE b.application_name='peos-loser' AND a.pid<>b.pid AND a.pid=ANY(pg_blocking_pids(b.pid)) AND b.wait_event_type='Lock'")" = 1; then blocked=true; break; fi
  sleep 0.2
done
wait "$winner" || { cat "$tmp/winner.log"; exit 1; }
wait "$loser" || { cat "$tmp/loser.log"; exit 1; }
test "$blocked" = true
test "$(psql_main -Atc "SELECT received_cents,(SELECT sum(signed_cents) FROM agency.commission_ledger),(SELECT count(*) FROM agency.commission_receipts) FROM agency.freights")" = '600|600|1'
echo PASS_INDEPENDENT_SESSIONS_LOCK_AND_OVERPAYMENT
# Verify statement-level append-only guards with no persistent modifications.
psql_main <<'SQL'
BEGIN;
SET LOCAL ROLE agenciador_owner;
DO $$ BEGIN
 BEGIN UPDATE agency.commission_receipts SET reference=reference WHERE false; RAISE EXCEPTION 'TEST_UPDATE_NOT_BLOCKED';
 EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'FINANCIAL_EVENT_APPEND_ONLY' THEN RAISE; END IF; END;
 BEGIN DELETE FROM agency.commission_receipts WHERE false; RAISE EXCEPTION 'TEST_DELETE_NOT_BLOCKED';
 EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'FINANCIAL_EVENT_APPEND_ONLY' THEN RAISE; END IF; END;
 BEGIN TRUNCATE agency.commission_receipts,agency.commission_reversals; RAISE EXCEPTION 'TEST_TRUNCATE_NOT_BLOCKED';
 EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'FINANCIAL_EVENT_APPEND_ONLY' THEN RAISE; END IF; END;
 BEGIN UPDATE agency.commission_reversals SET reference=reference WHERE false; RAISE EXCEPTION 'TEST_REVERSAL_UPDATE_NOT_BLOCKED';
 EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'FINANCIAL_EVENT_APPEND_ONLY' THEN RAISE; END IF; END;
 BEGIN DELETE FROM agency.commission_reversals WHERE false; RAISE EXCEPTION 'TEST_REVERSAL_DELETE_NOT_BLOCKED';
 EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'FINANCIAL_EVENT_APPEND_ONLY' THEN RAISE; END IF; END;
END $$;
ROLLBACK;
SQL
echo PASS_APPEND_ONLY_MUTATION_GUARDS
# Logical backup/restore to a second isolated PostgreSQL cluster.
# No shared volume, network access or role state; restore roles without passwords.
restore_name="${name}-restore"
docker exec "$name" pg_dump -U postgres -Fc --create agenciador_db > "$tmp/foundation.dump"
docker exec "$name" pg_dumpall -U postgres --roles-only --no-role-passwords > "$tmp/roles.sql"
test -s "$tmp/foundation.dump"
test -s "$tmp/roles.sql"
(cd "$tmp" && sha256sum foundation.dump roles.sql > SHA256SUMS && sha256sum -c SHA256SUMS)
docker run --pull=never -d --network none --name "$restore_name" -e POSTGRES_PASSWORD=synthetic-restore-only "$image_id" >/dev/null
for i in $(seq 1 60); do
  if docker exec "$restore_name" pg_isready -h 127.0.0.1 -U postgres -d postgres >/dev/null 2>&1; then break; fi
  sleep 1
done
psql_restore() { docker exec -i "$restore_name" psql -X -v ON_ERROR_STOP=1 -U postgres -d "$1" "${@:2}"; }
test "$(psql_restore postgres -Atc "SELECT current_setting('server_version_num')::int / 10000")" = 19
test "$(psql_main -Atc 'SELECT system_identifier FROM pg_control_system()')" != "$(psql_restore postgres -Atc 'SELECT system_identifier FROM pg_control_system()')"
# The target bootstrap already has its postgres role. All other roles are restored.
sed '/^CREATE ROLE postgres;$/d' "$tmp/roles.sql" | psql_restore postgres >/dev/null
docker exec -i "$restore_name" pg_restore -U postgres -d postgres --create --exit-on-error < "$tmp/foundation.dump"
readback="SELECT f.received_cents,(SELECT sum(signed_cents) FROM agency.commission_ledger),(SELECT count(*) FROM agency.commission_receipts),(SELECT count(*) FROM agency.audit_events),(SELECT relforcerowsecurity FROM pg_class WHERE oid='agency.commission_reversals'::regclass),has_function_privilege('agenciador_runtime','agency.reverse_commission_receipt(uuid,text,timestamptz)','EXECUTE') FROM agency.freights f"
test "$(psql_main -Atc "$readback")" = '600|600|1|2|t|t'
test "$(psql_restore agenciador_db -Atc "$readback")" = '600|600|1|2|t|t'
rolecheck="SELECT count(*)=7 AND bool_and(NOT rolsuper AND NOT rolbypassrls AND NOT rolcreaterole AND NOT rolcreatedb AND NOT rolinherit) FROM pg_roles WHERE rolname IN ('agenciador_owner','agenciador_migrator','agenciador_runtime','agenciador_audit_reader','agenciador_migrator_login','agenciador_runtime_login','agenciador_audit_login')"
test "$(psql_restore agenciador_db -Atc "$rolecheck")" = t
test "$(psql_restore agenciador_db -Atc "SELECT pg_has_role('agenciador_runtime_login','agenciador_runtime','SET') AND NOT pg_has_role('agenciador_runtime_login','agenciador_owner','MEMBER')")" = t
psql_restore agenciador_db <<'SQL'
BEGIN;
SET LOCAL ROLE agenciador_runtime;
DO $$ BEGIN
 BEGIN PERFORM count(*) FROM agency.commission_ledger; RAISE EXCEPTION 'TEST_RESTORED_RUNTIME_ACCESS';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
ROLLBACK;
SQL
echo PASS_INDEPENDENT_CLUSTER_LOGICAL_RESTORE_BALANCE_RLS_AND_RUNTIME_DENIAL
