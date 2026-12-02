-- Run as trusted bootstrap administrator after 0001. One-time migration, isolated validation first.
BEGIN;
CREATE ROLE agenciador_owner NOLOGIN NOINHERIT NOCREATEDB NOCREATEROLE NOBYPASSRLS;
CREATE ROLE agenciador_migrator NOLOGIN NOINHERIT NOCREATEDB NOCREATEROLE NOBYPASSRLS;
CREATE ROLE agenciador_runtime NOLOGIN NOINHERIT NOCREATEDB NOCREATEROLE NOBYPASSRLS;
CREATE ROLE agenciador_audit_reader NOLOGIN NOINHERIT NOCREATEDB NOCREATEROLE NOBYPASSRLS;
GRANT agenciador_owner TO agenciador_migrator WITH INHERIT FALSE, SET TRUE;
DO $$
BEGIN
 EXECUTE format('GRANT agenciador_owner TO %I WITH INHERIT FALSE, SET TRUE',current_user);
 EXECUTE format('GRANT CREATE ON DATABASE %I TO agenciador_owner',current_database());
END $$;
ALTER SCHEMA agency OWNER TO agenciador_owner;
ALTER TABLE agency.owner_identity OWNER TO agenciador_owner;
ALTER TABLE agency.companies OWNER TO agenciador_owner;
ALTER TABLE agency.drivers OWNER TO agenciador_owner;
ALTER TABLE agency.vehicles OWNER TO agenciador_owner;
ALTER TABLE agency.loads OWNER TO agenciador_owner;
ALTER TABLE agency.freights OWNER TO agenciador_owner;
ALTER TABLE agency.audit_events OWNER TO agenciador_owner;
SET LOCAL ROLE agenciador_owner;
GRANT USAGE ON SCHEMA agency TO agenciador_runtime, agenciador_audit_reader;
GRANT SELECT ON agency.companies, agency.drivers, agency.vehicles, agency.loads, agency.freights TO agenciador_runtime;
GRANT SELECT ON agency.audit_events TO agenciador_audit_reader;
CREATE POLICY owner_identity_lookup ON agency.owner_identity FOR SELECT TO agenciador_owner USING (true);
CREATE POLICY owner_identity_setup ON agency.owner_identity FOR INSERT TO agenciador_owner WITH CHECK (true);
CREATE FUNCTION agency.is_owner() RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$ SELECT EXISTS (SELECT 1 FROM agency.owner_identity WHERE issuer = current_setting('agency.issuer', true) AND subject = current_setting('agency.subject', true)) $$;
REVOKE ALL ON FUNCTION agency.is_owner() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION agency.is_owner() TO agenciador_runtime;
CREATE POLICY runtime_read ON agency.companies FOR SELECT TO agenciador_runtime USING (agency.is_owner());
CREATE POLICY runtime_read ON agency.drivers FOR SELECT TO agenciador_runtime USING (agency.is_owner());
CREATE POLICY runtime_read ON agency.vehicles FOR SELECT TO agenciador_runtime USING (agency.is_owner());
CREATE POLICY runtime_read ON agency.loads FOR SELECT TO agenciador_runtime USING (agency.is_owner());
CREATE POLICY runtime_read ON agency.freights FOR SELECT TO agenciador_runtime USING (agency.is_owner());
CREATE POLICY audit_read ON agency.audit_events FOR SELECT TO agenciador_audit_reader USING (true);
RESET ROLE;
DO $$ BEGIN EXECUTE format('REVOKE CREATE ON DATABASE %I FROM agenciador_owner',current_database()); END $$;
COMMIT;
-- Custom GUCs are trusted backend context, not cryptographic identity. Never expose SQL access to clients.
-- No runtime writes or login credentials are provisioned here.
