-- Foundation reconciliation PR #1 -> #2. PostgreSQL 19, isolated validation only.
-- No production application or new runtime writes. Do not edit 0001-0003.
BEGIN;
SET LOCAL ROLE agenciador_owner;
-- A populated vehicle table requires an explicitly reviewed plate backfill first.
ALTER TABLE agency.vehicles ADD COLUMN plate text NOT NULL UNIQUE CHECK (plate ~ '^[A-Z]{3}[0-9][A-Z0-9][0-9]{2}$'),
 ADD COLUMN documents_checked_at timestamptz, ADD COLUMN archived_at timestamptz;
ALTER TABLE agency.drivers ADD COLUMN documents_checked_at timestamptz;

-- Never invent individual receipts from an unexplained historical aggregate.
CREATE POLICY foundation_owner_read ON agency.freights FOR SELECT TO agenciador_owner USING (true);
DO $$ BEGIN
 IF EXISTS (SELECT 1 FROM agency.freights WHERE received_cents <> 0) THEN
   RAISE EXCEPTION 'LEGACY_RECEIPTS_REQUIRE_RECONCILIATION';
 END IF;
END $$;
CREATE TABLE agency.commission_receipts (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 freight_id uuid NOT NULL REFERENCES agency.freights(id),
 amount_cents bigint NOT NULL CHECK (amount_cents > 0),
 received_at timestamptz NOT NULL,
 reference text NOT NULL UNIQUE CHECK (reference = btrim(reference) AND length(reference) BETWEEN 1 AND 200),
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX commission_receipts_freight_idx ON agency.commission_receipts(freight_id);
ALTER TABLE agency.commission_receipts ENABLE ROW LEVEL SECURITY;
ALTER TABLE agency.commission_receipts FORCE ROW LEVEL SECURITY;
REVOKE ALL ON agency.commission_receipts FROM PUBLIC, agenciador_runtime, agenciador_audit_reader;
-- Private owner-only routines, not reachable by the application runtime.
CREATE POLICY foundation_owner_receipts_read ON agency.commission_receipts FOR SELECT TO agenciador_owner USING (true);
CREATE POLICY foundation_owner_receipts_insert ON agency.commission_receipts FOR INSERT TO agenciador_owner WITH CHECK (true);
CREATE POLICY foundation_owner_freight_update ON agency.freights FOR UPDATE TO agenciador_owner USING (true) WITH CHECK (true);
CREATE POLICY foundation_owner_audit_insert ON agency.audit_events FOR INSERT TO agenciador_owner WITH CHECK (true);
CREATE POLICY foundation_owner_load_read ON agency.loads FOR SELECT TO agenciador_owner USING (true);
CREATE POLICY foundation_owner_driver_read ON agency.drivers FOR SELECT TO agenciador_owner USING (true);
CREATE POLICY foundation_owner_vehicle_read ON agency.vehicles FOR SELECT TO agenciador_owner USING (true);
-- Row locks require UPDATE privileges and matching RLS policies; owner is the trusted DDL role.
CREATE POLICY foundation_owner_load_lock ON agency.loads FOR UPDATE TO agenciador_owner USING (true) WITH CHECK (true);
CREATE POLICY foundation_owner_driver_lock ON agency.drivers FOR UPDATE TO agenciador_owner USING (true) WITH CHECK (true);
CREATE POLICY foundation_owner_vehicle_lock ON agency.vehicles FOR UPDATE TO agenciador_owner USING (true) WITH CHECK (true);

CREATE FUNCTION agency.confirm_freight(p_freight uuid) RETURNS void
LANGUAGE plpgsql SECURITY INVOKER SET search_path = pg_catalog, pg_temp AS $$
DECLARE f agency.freights%ROWTYPE; l agency.loads%ROWTYPE; d agency.drivers%ROWTYPE; v agency.vehicles%ROWTYPE;
BEGIN
 IF current_user <> 'agenciador_owner' OR NOT agency.is_owner() THEN RAISE EXCEPTION 'ACCESS_DENIED'; END IF;
 SELECT * INTO f FROM agency.freights WHERE id=p_freight FOR UPDATE;
 IF NOT FOUND OR f.status NOT IN ('available','negotiating') OR f.driver_id IS NULL OR f.vehicle_id IS NULL THEN
   RAISE EXCEPTION 'CONFIRMATION_BLOCKED';
 END IF;
 SELECT * INTO l FROM agency.loads WHERE id=f.load_id FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'CONFIRMATION_BLOCKED'; END IF;
 SELECT * INTO d FROM agency.drivers WHERE id=f.driver_id FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'CONFIRMATION_BLOCKED'; END IF;
 SELECT * INTO v FROM agency.vehicles WHERE id=f.vehicle_id FOR SHARE;
 IF NOT FOUND OR v.driver_id <> d.id OR d.availability <> 'available'
   OR d.archived_at IS NOT NULL OR v.archived_at IS NOT NULL
   OR d.documents_checked_at IS NULL OR v.documents_checked_at IS NULL
   OR d.documents_checked_at > statement_timestamp() OR v.documents_checked_at > statement_timestamp()
   OR v.kind <> l.vehicle_kind OR v.capacity_kg < l.weight_kg THEN
   RAISE EXCEPTION 'CONFIRMATION_BLOCKED';
 END IF;
 UPDATE agency.freights SET status='confirmed' WHERE id=p_freight;
 INSERT INTO agency.audit_events(actor_subject,entity_id,event_type)
 VALUES(current_setting('agency.subject'),p_freight,'freight.confirmed');
END $$;
REVOKE ALL ON FUNCTION agency.confirm_freight(uuid) FROM PUBLIC, agenciador_runtime, agenciador_audit_reader;

CREATE FUNCTION agency.record_commission_receipt(p_freight uuid,p_amount bigint,p_reference text,p_received_at timestamptz)
RETURNS uuid LANGUAGE plpgsql SECURITY INVOKER SET search_path = pg_catalog, pg_temp AS $$
DECLARE f agency.freights%ROWTYPE; receipt_id uuid; total numeric;
BEGIN
 IF current_user <> 'agenciador_owner' OR NOT agency.is_owner() THEN RAISE EXCEPTION 'ACCESS_DENIED'; END IF;
 IF p_amount IS NULL OR p_amount <= 0 OR p_reference IS NULL OR p_reference <> btrim(p_reference)
   OR length(p_reference) NOT BETWEEN 1 AND 200 OR p_received_at IS NULL OR p_received_at > statement_timestamp() THEN
   RAISE EXCEPTION 'INVALID_RECEIPT';
 END IF;
 SELECT * INTO f FROM agency.freights WHERE id=p_freight FOR UPDATE;
 IF NOT FOUND OR f.status NOT IN ('confirmed','collecting','in_transit','delivered') THEN RAISE EXCEPTION 'RECEIPT_BLOCKED'; END IF;
 SELECT coalesce(sum(amount_cents),0) INTO total FROM agency.commission_receipts WHERE freight_id=p_freight;
 IF total <> f.received_cents THEN RAISE EXCEPTION 'RECEIPT_BALANCE_MISMATCH'; END IF;
 IF p_amount > f.commission_cents-f.received_cents THEN RAISE EXCEPTION 'OVERPAYMENT'; END IF;
 INSERT INTO agency.commission_receipts(freight_id,amount_cents,reference,received_at)
 VALUES(p_freight,p_amount,p_reference,p_received_at) RETURNING id INTO receipt_id;
 UPDATE agency.freights SET received_cents=received_cents+p_amount WHERE id=p_freight;
 INSERT INTO agency.audit_events(actor_subject,entity_id,event_type)
 VALUES(current_setting('agency.subject'),receipt_id,'commission.received');
 RETURN receipt_id;
END $$;
REVOKE ALL ON FUNCTION agency.record_commission_receipt(uuid,bigint,text,timestamptz) FROM PUBLIC, agenciador_runtime, agenciador_audit_reader;
COMMIT;
