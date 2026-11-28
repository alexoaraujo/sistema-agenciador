-- Isolated validation first. Credentials are provisioned outside Git.
BEGIN;
CREATE ROLE agenciador_migrator_login LOGIN NOINHERIT NOCREATEDB NOCREATEROLE NOBYPASSRLS PASSWORD NULL;
CREATE ROLE agenciador_runtime_login LOGIN NOINHERIT NOCREATEDB NOCREATEROLE NOBYPASSRLS PASSWORD NULL;
CREATE ROLE agenciador_audit_login LOGIN NOINHERIT NOCREATEDB NOCREATEROLE NOBYPASSRLS PASSWORD NULL;
GRANT agenciador_migrator TO agenciador_migrator_login WITH INHERIT FALSE, SET TRUE;
GRANT agenciador_runtime TO agenciador_runtime_login WITH INHERIT FALSE, SET TRUE;
GRANT agenciador_audit_reader TO agenciador_audit_login WITH INHERIT FALSE, SET TRUE;
DO $$ BEGIN EXECUTE format('GRANT CONNECT ON DATABASE %I TO agenciador_migrator_login, agenciador_runtime_login, agenciador_audit_login',current_database()); END $$;
COMMIT;
