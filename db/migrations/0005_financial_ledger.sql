-- PG19 foundation: append-only financial events and idempotent full reversals.
-- Isolated validation only. No runtime write/execute grants.
BEGIN;
SET LOCAL ROLE agenciador_owner;
CREATE TABLE agency.commission_reversals (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 receipt_id uuid NOT NULL UNIQUE REFERENCES agency.commission_receipts(id),
 reference text NOT NULL UNIQUE CHECK (reference=btrim(reference) AND length(reference) BETWEEN 1 AND 200),
 reversed_at timestamptz NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE agency.commission_reversals ENABLE ROW LEVEL SECURITY;
ALTER TABLE agency.commission_reversals FORCE ROW LEVEL SECURITY;
REVOKE ALL ON agency.commission_reversals FROM PUBLIC,agenciador_runtime,agenciador_audit_reader;
CREATE POLICY owner_reversal_read ON agency.commission_reversals FOR SELECT TO agenciador_owner USING (true);
CREATE POLICY owner_reversal_insert ON agency.commission_reversals FOR INSERT TO agenciador_owner WITH CHECK (true);
-- Reject ordinary mutation even by the table owner. This is not tamper-proof against DDL administrators.
CREATE FUNCTION agency.reject_financial_mutation() RETURNS trigger
LANGUAGE plpgsql SET search_path=pg_catalog,pg_temp AS $$
BEGIN RAISE EXCEPTION 'FINANCIAL_EVENT_APPEND_ONLY'; END $$;
REVOKE ALL ON FUNCTION agency.reject_financial_mutation() FROM PUBLIC,agenciador_runtime,agenciador_audit_reader;
CREATE TRIGGER receipts_append_only BEFORE UPDATE OR DELETE OR TRUNCATE ON agency.commission_receipts
FOR EACH STATEMENT EXECUTE FUNCTION agency.reject_financial_mutation();
CREATE TRIGGER reversals_append_only BEFORE UPDATE OR DELETE OR TRUNCATE ON agency.commission_reversals
FOR EACH STATEMENT EXECUTE FUNCTION agency.reject_financial_mutation();
CREATE VIEW agency.commission_ledger WITH (security_invoker=true,security_barrier=true) AS
 SELECT r.id AS event_id,r.freight_id,r.id AS receipt_id,'receipt'::text AS event_kind,r.amount_cents AS signed_cents,r.reference,r.received_at AS occurred_at
 FROM agency.commission_receipts r
 UNION ALL
 SELECT v.id,r.freight_id,r.id,'reversal'::text,-r.amount_cents,v.reference,v.reversed_at
 FROM agency.commission_reversals v JOIN agency.commission_receipts r ON r.id=v.receipt_id;
REVOKE ALL ON agency.commission_ledger FROM PUBLIC,agenciador_runtime,agenciador_audit_reader;

CREATE OR REPLACE FUNCTION agency.record_commission_receipt(p_freight uuid,p_amount bigint,p_reference text,p_received_at timestamptz)
RETURNS uuid LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,pg_temp AS $$
DECLARE f agency.freights%ROWTYPE; existing agency.commission_receipts%ROWTYPE; receipt_id uuid; total numeric;
BEGIN
 IF current_user <> 'agenciador_owner' OR NOT agency.is_owner() THEN RAISE EXCEPTION 'ACCESS_DENIED'; END IF;
 IF p_amount IS NULL OR p_amount<=0 OR p_reference IS NULL OR p_reference<>btrim(p_reference)
 OR length(p_reference) NOT BETWEEN 1 AND 200 OR p_received_at IS NULL OR p_received_at>statement_timestamp()
 THEN RAISE EXCEPTION 'INVALID_RECEIPT'; END IF;
 SELECT * INTO f FROM agency.freights WHERE id=p_freight FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'RECEIPT_BLOCKED'; END IF;
 SELECT * INTO existing FROM agency.commission_receipts WHERE reference=p_reference;
 IF FOUND THEN
  IF existing.freight_id=p_freight AND existing.amount_cents=p_amount AND existing.received_at=p_received_at THEN RETURN existing.id; END IF;
  RAISE EXCEPTION 'IDEMPOTENCY_CONFLICT';
 END IF;
 IF f.status NOT IN ('confirmed','collecting','in_transit','delivered') THEN RAISE EXCEPTION 'RECEIPT_BLOCKED'; END IF;
 SELECT coalesce(sum(signed_cents),0) INTO total FROM agency.commission_ledger WHERE freight_id=p_freight;
 IF total<>f.received_cents THEN RAISE EXCEPTION 'RECEIPT_BALANCE_MISMATCH'; END IF;
 IF p_amount>f.commission_cents-f.received_cents THEN RAISE EXCEPTION 'OVERPAYMENT'; END IF;
 INSERT INTO agency.commission_receipts(freight_id,amount_cents,reference,received_at)
 VALUES(p_freight,p_amount,p_reference,p_received_at) RETURNING id INTO receipt_id;
 UPDATE agency.freights SET received_cents=received_cents+p_amount WHERE id=p_freight;
 INSERT INTO agency.audit_events(actor_subject,entity_id,event_type) VALUES(current_setting('agency.subject'),receipt_id,'commission.received');
 RETURN receipt_id;
END $$;
REVOKE ALL ON FUNCTION agency.record_commission_receipt(uuid,bigint,text,timestamptz) FROM PUBLIC,agenciador_runtime,agenciador_audit_reader;

CREATE FUNCTION agency.reverse_commission_receipt(p_receipt uuid,p_reference text,p_reversed_at timestamptz)
RETURNS uuid LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,pg_temp AS $$
DECLARE r agency.commission_receipts%ROWTYPE; f agency.freights%ROWTYPE; existing agency.commission_reversals%ROWTYPE; reversal_id uuid; total numeric;
BEGIN
 IF current_user <> 'agenciador_owner' OR NOT agency.is_owner() THEN RAISE EXCEPTION 'ACCESS_DENIED'; END IF;
 IF p_reference IS NULL OR p_reference<>btrim(p_reference) OR length(p_reference) NOT BETWEEN 1 AND 200
 OR p_reversed_at IS NULL OR p_reversed_at>statement_timestamp() THEN RAISE EXCEPTION 'INVALID_REVERSAL'; END IF;
 SELECT * INTO r FROM agency.commission_receipts WHERE id=p_receipt;
 IF NOT FOUND OR p_reversed_at<r.received_at THEN RAISE EXCEPTION 'REVERSAL_BLOCKED'; END IF;
 SELECT * INTO f FROM agency.freights WHERE id=r.freight_id FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'REVERSAL_BLOCKED'; END IF;
 SELECT * INTO existing FROM agency.commission_reversals WHERE reference=p_reference;
 IF FOUND THEN
  IF existing.receipt_id=p_receipt AND existing.reversed_at=p_reversed_at THEN RETURN existing.id; END IF;
  RAISE EXCEPTION 'IDEMPOTENCY_CONFLICT';
 END IF;
 IF f.status NOT IN ('confirmed','collecting','in_transit','delivered') THEN RAISE EXCEPTION 'REVERSAL_BLOCKED'; END IF;
 IF EXISTS (SELECT 1 FROM agency.commission_reversals WHERE receipt_id=p_receipt) THEN RAISE EXCEPTION 'ALREADY_REVERSED'; END IF;
 SELECT coalesce(sum(signed_cents),0) INTO total FROM agency.commission_ledger WHERE freight_id=f.id;
 IF total<>f.received_cents OR f.received_cents<r.amount_cents THEN RAISE EXCEPTION 'RECEIPT_BALANCE_MISMATCH'; END IF;
 INSERT INTO agency.commission_reversals(receipt_id,reference,reversed_at)
 VALUES(p_receipt,p_reference,p_reversed_at) RETURNING id INTO reversal_id;
 UPDATE agency.freights SET received_cents=received_cents-r.amount_cents WHERE id=f.id;
 INSERT INTO agency.audit_events(actor_subject,entity_id,event_type) VALUES(current_setting('agency.subject'),reversal_id,'commission.reversed');
 RETURN reversal_id;
END $$;
REVOKE ALL ON FUNCTION agency.reverse_commission_receipt(uuid,text,timestamptz) FROM PUBLIC,agenciador_runtime,agenciador_audit_reader;
COMMIT;
