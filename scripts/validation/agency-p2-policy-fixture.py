"""Emit a rollback-only regression fixture for an isolated PostgreSQL cluster."""
from pathlib import Path
from runpy import run_path

predicate = run_path(str(Path(__file__).with_name("agency-p2-runtime.py")))["RUNTIME_POLICY_QUERY"]


def expect(matches):
    print(f"DO $$ BEGIN IF ({predicate}) IS DISTINCT FROM {str(matches).upper()} THEN "
          f"RAISE EXCEPTION 'expected policy contract {matches}'; END IF; END $$;")


print("""
BEGIN;
CREATE ROLE agenciador_runtime;
CREATE ROLE agenciador_runtime_login;
CREATE ROLE agenciador_owner;
CREATE SCHEMA agency;
CREATE FUNCTION agency.is_owner() RETURNS boolean LANGUAGE sql AS 'SELECT false';
""")
for table in ("vehicles", "drivers", "loads", "freights", "companies"):
    print(f"CREATE TABLE agency.{table} (id integer);")
    print(f"CREATE POLICY runtime_read ON agency.{table} FOR SELECT "
          "TO agenciador_runtime USING (agency.is_owner());")

print("CREATE POLICY owner_read ON agency.loads FOR SELECT TO agenciador_owner USING (true);")
expect(True)
for role in ("agenciador_runtime", "agenciador_runtime_login", "PUBLIC"):
    print(f"CREATE POLICY extra ON agency.loads FOR SELECT TO {role} USING (false);")
    expect(False)
    print("DROP POLICY extra ON agency.loads;")

print("ALTER POLICY runtime_read ON agency.drivers USING (false);")
expect(False)
print("ALTER POLICY runtime_read ON agency.drivers USING (agency.is_owner());")
print("DROP POLICY runtime_read ON agency.freights;")
expect(False)
print("CREATE TABLE agency.other_table (id integer);")
print("CREATE POLICY runtime_read ON agency.other_table FOR SELECT "
      "TO agenciador_runtime USING (agency.is_owner());")
expect(False)
print("ROLLBACK;")
