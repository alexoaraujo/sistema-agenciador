-- P2: persistent operator attestation and migration provenance.
-- Deliberately reject historical delivered/closed records without evidence.
BEGIN;
SET LOCAL ROLE agenciador_owner;
ALTER TABLE agency.freights ADD COLUMN delivery_reference text,
 ADD COLUMN delivery_sha256 text, ADD COLUMN delivery_attested_at timestamptz,
 ADD COLUMN delivery_attested_by text;
ALTER TABLE agency.freights ADD CONSTRAINT freight_delivery_evidence CHECK (
 (status IN ('delivered','closed') AND delivery_reference IS NOT NULL
 AND length(delivery_reference) BETWEEN 1 AND 200 AND delivery_reference=btrim(delivery_reference)
 AND delivery_sha256 IS NOT NULL AND delivery_sha256 ~ '^[0-9a-f]{64}$'
 AND delivery_attested_at IS NOT NULL AND delivery_attested_by IS NOT NULL AND length(delivery_attested_by)>0)
 OR (status NOT IN ('delivered','closed') AND delivery_reference IS NULL
 AND delivery_sha256 IS NULL AND delivery_attested_at IS NULL AND delivery_attested_by IS NULL));
CREATE FUNCTION agency.protect_delivery_evidence() RETURNS trigger
LANGUAGE plpgsql SET search_path=pg_catalog,pg_temp AS $$
BEGIN
 IF OLD.delivery_attested_at IS NOT NULL AND
 ROW(OLD.delivery_reference,OLD.delivery_sha256,OLD.delivery_attested_at,OLD.delivery_attested_by)
 IS DISTINCT FROM ROW(NEW.delivery_reference,NEW.delivery_sha256,NEW.delivery_attested_at,NEW.delivery_attested_by)
 THEN RAISE EXCEPTION USING ERRCODE='55000',MESSAGE='DELIVERY_EVIDENCE_IMMUTABLE'; END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION agency.protect_delivery_evidence() FROM PUBLIC,agenciador_runtime,agenciador_audit_reader;
CREATE TRIGGER delivery_evidence_immutable BEFORE UPDATE ON agency.freights
FOR EACH ROW EXECUTE FUNCTION agency.protect_delivery_evidence();

CREATE FUNCTION agency.confirm_delivery(p_id uuid,p_reference text,p_sha256 text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE f agency.freights%ROWTYPE;
BEGIN
 PERFORM agency.assert_owner();
 IF p_id IS NULL OR p_reference IS NULL OR length(p_reference) NOT BETWEEN 1 AND 200
 OR p_reference<>btrim(p_reference) OR p_reference ~ '[[:cntrl:]]'
 OR p_sha256 IS NULL OR p_sha256 !~ '^[0-9a-f]{64}$'
 THEN RAISE EXCEPTION USING ERRCODE='22023',MESSAGE='INVALID_DELIVERY_EVIDENCE'; END IF;
 SELECT * INTO f FROM agency.freights WHERE id=p_id FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION USING ERRCODE='P0002',MESSAGE='FREIGHT_NOT_FOUND'; END IF;
 IF f.status IN ('delivered','closed') AND f.delivery_reference=p_reference AND f.delivery_sha256=p_sha256 THEN RETURN; END IF;
 IF f.status<>'in_transit' THEN RAISE EXCEPTION USING ERRCODE='55000',MESSAGE='DELIVERY_BLOCKED'; END IF;
 UPDATE agency.freights SET status='delivered',delivery_reference=p_reference,delivery_sha256=p_sha256,
 delivery_attested_at=clock_timestamp(),delivery_attested_by=current_setting('agency.subject') WHERE id=p_id;
 PERFORM agency.write_audit_event(p_id,'freight.delivery.attested');
END $$;
REVOKE ALL ON FUNCTION agency.confirm_delivery(uuid,text,text) FROM PUBLIC,agenciador_runtime,agenciador_audit_reader,agenciador_migrator,agenciador_migrator_login,agenciador_audit_login;
GRANT EXECUTE ON FUNCTION agency.confirm_delivery(uuid,text,text) TO agenciador_runtime;
CREATE OR REPLACE FUNCTION agency.advance_freight(p_id uuid,p_next_status text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE f agency.freights%ROWTYPE; permitted boolean;
BEGIN
 PERFORM agency.assert_owner();
 SELECT * INTO f FROM agency.freights WHERE id=p_id FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION USING ERRCODE='P0002',MESSAGE='FREIGHT_NOT_FOUND'; END IF;
 permitted := (f.status='available' AND p_next_status='negotiating')
 OR (f.status='negotiating' AND p_next_status='available')
 OR (f.status='confirmed' AND p_next_status='collecting')
 OR (f.status='collecting' AND p_next_status='in_transit')
 OR (f.status='delivered' AND p_next_status='closed' AND f.delivery_attested_at IS NOT NULL
 AND f.received_cents=f.commission_cents
 AND f.received_cents=(SELECT coalesce(sum(signed_cents),0) FROM agency.commission_ledger WHERE freight_id=p_id));
 IF permitted IS DISTINCT FROM true THEN RAISE EXCEPTION USING ERRCODE='55000',MESSAGE='INVALID_FREIGHT_TRANSITION'; END IF;
 UPDATE agency.freights SET status=p_next_status WHERE id=p_id;
 PERFORM agency.write_audit_event(p_id,'freight.status.'||p_next_status);
END $$;

CREATE TABLE agency.schema_migrations (
 version text PRIMARY KEY CHECK(version ~ '^000[1-7]$'),
 sha256 text NOT NULL CHECK(sha256 ~ '^[0-9a-f]{64}$'),
 source_commit text NOT NULL CHECK(source_commit ~ '^[0-9a-f]{40}$'),
 applied_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 applied_by text NOT NULL DEFAULT session_user);
ALTER TABLE agency.schema_migrations ENABLE ROW LEVEL SECURITY;
ALTER TABLE agency.schema_migrations FORCE ROW LEVEL SECURITY;
REVOKE ALL ON agency.schema_migrations FROM PUBLIC,agenciador_runtime,agenciador_audit_reader;
CREATE POLICY migration_owner_read ON agency.schema_migrations FOR SELECT TO agenciador_owner USING(true);
CREATE POLICY migration_owner_insert ON agency.schema_migrations FOR INSERT TO agenciador_owner WITH CHECK(true);
CREATE POLICY migration_audit_read ON agency.schema_migrations FOR SELECT TO agenciador_audit_reader USING(true);
GRANT SELECT ON agency.schema_migrations TO agenciador_audit_reader;
CREATE TRIGGER schema_migrations_append_only BEFORE UPDATE OR DELETE OR TRUNCATE ON agency.schema_migrations
FOR EACH STATEMENT EXECUTE FUNCTION agency.reject_audit_mutation();
CREATE FUNCTION agency.migration_history_matches(p_expected jsonb) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
 SELECT count(*)=7 AND count(DISTINCT source_commit)=1
 AND coalesce(jsonb_object_agg(version,sha256),'{}'::jsonb)=p_expected FROM agency.schema_migrations
$$;
REVOKE ALL ON FUNCTION agency.migration_history_matches(jsonb) FROM PUBLIC,agenciador_runtime,agenciador_audit_reader,agenciador_migrator,agenciador_migrator_login,agenciador_audit_login;
GRANT EXECUTE ON FUNCTION agency.migration_history_matches(jsonb) TO agenciador_runtime;
COMMIT;
