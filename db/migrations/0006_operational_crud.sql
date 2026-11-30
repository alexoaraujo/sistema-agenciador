-- P1 operational CRUD foundation for PostgreSQL 19.
-- Runtime reads remain RLS-protected; all writes go through audited SECURITY DEFINER routines.
-- Delete semantics: archive master data and cancel pre-confirmation freights; never hard-delete history.
BEGIN;
SET LOCAL ROLE agenciador_owner;
ALTER TABLE agency.loads ADD COLUMN archived_at timestamptz;

CREATE POLICY foundation_owner_company_read ON agency.companies FOR SELECT TO agenciador_owner USING (true);
CREATE POLICY foundation_owner_company_insert ON agency.companies FOR INSERT TO agenciador_owner WITH CHECK (true);
CREATE POLICY foundation_owner_company_update ON agency.companies FOR UPDATE TO agenciador_owner USING (true) WITH CHECK (true);
CREATE POLICY foundation_owner_driver_insert ON agency.drivers FOR INSERT TO agenciador_owner WITH CHECK (true);
CREATE POLICY foundation_owner_vehicle_insert ON agency.vehicles FOR INSERT TO agenciador_owner WITH CHECK (true);
CREATE POLICY foundation_owner_load_insert ON agency.loads FOR INSERT TO agenciador_owner WITH CHECK (true);
CREATE POLICY foundation_owner_freight_insert ON agency.freights FOR INSERT TO agenciador_owner WITH CHECK (true);

CREATE FUNCTION agency.reject_audit_mutation() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
BEGIN RAISE EXCEPTION USING ERRCODE='55000', MESSAGE='AUDIT_EVENT_APPEND_ONLY'; END $$;
REVOKE ALL ON FUNCTION agency.reject_audit_mutation() FROM PUBLIC,agenciador_runtime,agenciador_audit_reader,agenciador_migrator;
CREATE TRIGGER audit_events_append_only BEFORE UPDATE OR DELETE OR TRUNCATE ON agency.audit_events
FOR EACH STATEMENT EXECUTE FUNCTION agency.reject_audit_mutation();

CREATE FUNCTION agency.assert_owner() RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
 IF NOT agency.is_owner() THEN RAISE EXCEPTION USING ERRCODE='42501', MESSAGE='ACCESS_DENIED'; END IF;
END $$;
REVOKE ALL ON FUNCTION agency.assert_owner() FROM PUBLIC,agenciador_runtime,agenciador_audit_reader,agenciador_migrator,agenciador_migrator_login,agenciador_audit_login;

CREATE FUNCTION agency.write_audit_event(p_entity_id uuid,p_event_type text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
 PERFORM agency.assert_owner();
 IF p_entity_id IS NULL OR p_event_type IS NULL OR p_event_type<>btrim(p_event_type)
    OR length(p_event_type) NOT BETWEEN 1 AND 100 THEN
  RAISE EXCEPTION USING ERRCODE='22023', MESSAGE='INVALID_AUDIT_EVENT';
 END IF;
 INSERT INTO agency.audit_events(actor_subject,entity_id,event_type)
 VALUES(current_setting('agency.subject'),p_entity_id,p_event_type);
END $$;
REVOKE ALL ON FUNCTION agency.write_audit_event(uuid,text) FROM PUBLIC,agenciador_runtime,agenciador_audit_reader,agenciador_migrator,agenciador_migrator_login,agenciador_audit_login;

-- Companies: create, update, archive.
CREATE FUNCTION agency.create_company(p_name text,p_city text,p_uf text) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE v_id uuid;
BEGIN
 PERFORM agency.assert_owner();
 IF coalesce(btrim(p_name),'')='' OR coalesce(btrim(p_city),'')='' OR upper(btrim(coalesce(p_uf,''))) !~ '^[A-Z]{2}$'
 THEN RAISE EXCEPTION USING ERRCODE='22023', MESSAGE='INVALID_COMPANY'; END IF;
 INSERT INTO agency.companies(name,city,uf) VALUES(btrim(p_name),btrim(p_city),upper(btrim(p_uf))) RETURNING id INTO v_id;
 PERFORM agency.write_audit_event(v_id,'company.created'); RETURN v_id;
END $$;

CREATE FUNCTION agency.update_company(p_id uuid,p_name text,p_city text,p_uf text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE v_id uuid;
BEGIN
 PERFORM agency.assert_owner();
 IF p_id IS NULL OR coalesce(btrim(p_name),'')='' OR coalesce(btrim(p_city),'')='' OR upper(btrim(coalesce(p_uf,''))) !~ '^[A-Z]{2}$'
 THEN RAISE EXCEPTION USING ERRCODE='22023', MESSAGE='INVALID_COMPANY'; END IF;
 UPDATE agency.companies SET name=btrim(p_name),city=btrim(p_city),uf=upper(btrim(p_uf))
 WHERE id=p_id AND archived_at IS NULL RETURNING id INTO v_id;
 IF NOT FOUND THEN RAISE EXCEPTION USING ERRCODE='P0002', MESSAGE='COMPANY_NOT_FOUND_OR_ARCHIVED'; END IF;
 PERFORM agency.write_audit_event(v_id,'company.updated');
END $$;

CREATE FUNCTION agency.archive_company(p_id uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE v_id uuid;
BEGIN
 PERFORM agency.assert_owner();
 SELECT id INTO v_id FROM agency.companies WHERE id=p_id AND archived_at IS NULL FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION USING ERRCODE='P0002', MESSAGE='COMPANY_NOT_FOUND_OR_ARCHIVED'; END IF;
 IF EXISTS(SELECT 1 FROM agency.loads WHERE company_id=p_id AND archived_at IS NULL)
 THEN RAISE EXCEPTION USING ERRCODE='55000', MESSAGE='COMPANY_HAS_UNARCHIVED_LOADS'; END IF;
 UPDATE agency.companies SET archived_at=statement_timestamp() WHERE id=v_id;
 PERFORM agency.write_audit_event(v_id,'company.archived');
END $$;

-- Drivers: create, update, attest document review, archive.
CREATE FUNCTION agency.create_driver(p_name text) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE v_id uuid;
BEGIN
 PERFORM agency.assert_owner();
 IF coalesce(btrim(p_name),'')='' THEN RAISE EXCEPTION USING ERRCODE='22023', MESSAGE='INVALID_DRIVER'; END IF;
 INSERT INTO agency.drivers(name) VALUES(btrim(p_name)) RETURNING id INTO v_id;
 PERFORM agency.write_audit_event(v_id,'driver.created'); RETURN v_id;
END $$;

CREATE FUNCTION agency.update_driver(p_id uuid,p_name text,p_availability text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE v_checked timestamptz; v_archived timestamptz; v_id uuid;
BEGIN
 PERFORM agency.assert_owner();
 IF p_id IS NULL OR coalesce(btrim(p_name),'')='' OR p_availability IS NULL OR p_availability NOT IN ('available','busy','unavailable')
 THEN RAISE EXCEPTION USING ERRCODE='22023', MESSAGE='INVALID_DRIVER'; END IF;
 SELECT documents_checked_at,archived_at INTO v_checked,v_archived FROM agency.drivers WHERE id=p_id FOR UPDATE;
 IF NOT FOUND OR v_archived IS NOT NULL THEN RAISE EXCEPTION USING ERRCODE='P0002', MESSAGE='DRIVER_NOT_FOUND_OR_ARCHIVED'; END IF;
 IF p_availability='available' AND (v_checked IS NULL OR v_checked>statement_timestamp())
 THEN RAISE EXCEPTION USING ERRCODE='55000', MESSAGE='DRIVER_DOCUMENTS_NOT_CHECKED'; END IF;
 UPDATE agency.drivers SET name=btrim(p_name),availability=p_availability WHERE id=p_id RETURNING id INTO v_id;
 PERFORM agency.write_audit_event(v_id,'driver.updated');
END $$;

CREATE FUNCTION agency.attest_driver_documents(p_id uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE v_id uuid;
BEGIN
 PERFORM agency.assert_owner();
 UPDATE agency.drivers SET documents_checked_at=statement_timestamp()
 WHERE id=p_id AND archived_at IS NULL RETURNING id INTO v_id;
 IF NOT FOUND THEN RAISE EXCEPTION USING ERRCODE='P0002', MESSAGE='DRIVER_NOT_FOUND_OR_ARCHIVED'; END IF;
 PERFORM agency.write_audit_event(v_id,'driver.documents_checked');
END $$;

CREATE FUNCTION agency.archive_driver(p_id uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE v_id uuid;
BEGIN
 PERFORM agency.assert_owner();
 SELECT id INTO v_id FROM agency.drivers WHERE id=p_id AND archived_at IS NULL FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION USING ERRCODE='P0002', MESSAGE='DRIVER_NOT_FOUND_OR_ARCHIVED'; END IF;
 IF EXISTS(SELECT 1 FROM agency.freights WHERE driver_id=p_id AND status IN ('confirmed','collecting','in_transit'))
 THEN RAISE EXCEPTION USING ERRCODE='55000', MESSAGE='DRIVER_HAS_ACTIVE_FREIGHT'; END IF;
 UPDATE agency.drivers SET archived_at=statement_timestamp(),availability='unavailable' WHERE id=v_id;
 PERFORM agency.write_audit_event(v_id,'driver.archived');
END $$;

-- Vehicles: create, update (forces a new document check), attest and archive.
CREATE FUNCTION agency.create_vehicle(p_driver_id uuid,p_kind text,p_capacity_kg integer,p_plate text) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE v_id uuid;
BEGIN
 PERFORM agency.assert_owner();
 IF p_driver_id IS NULL OR coalesce(btrim(p_kind),'')='' OR p_capacity_kg IS NULL OR p_capacity_kg<=0
    OR upper(btrim(coalesce(p_plate,''))) !~ '^[A-Z]{3}[0-9][A-Z0-9][0-9]{2}$'
 THEN RAISE EXCEPTION USING ERRCODE='22023', MESSAGE='INVALID_VEHICLE'; END IF;
 PERFORM 1 FROM agency.drivers WHERE id=p_driver_id AND archived_at IS NULL FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION USING ERRCODE='55000', MESSAGE='VEHICLE_DRIVER_NOT_AVAILABLE'; END IF;
 INSERT INTO agency.vehicles(driver_id,kind,capacity_kg,plate)
 VALUES(p_driver_id,btrim(p_kind),p_capacity_kg,upper(btrim(p_plate))) RETURNING id INTO v_id;
 PERFORM agency.write_audit_event(v_id,'vehicle.created'); RETURN v_id;
END $$;

CREATE FUNCTION agency.update_vehicle(p_id uuid,p_driver_id uuid,p_kind text,p_capacity_kg integer,p_plate text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE v_id uuid;
BEGIN
 PERFORM agency.assert_owner();
 IF p_id IS NULL OR p_driver_id IS NULL OR coalesce(btrim(p_kind),'')='' OR p_capacity_kg IS NULL OR p_capacity_kg<=0
    OR upper(btrim(coalesce(p_plate,''))) !~ '^[A-Z]{3}[0-9][A-Z0-9][0-9]{2}$'
 THEN RAISE EXCEPTION USING ERRCODE='22023', MESSAGE='INVALID_VEHICLE'; END IF;
 PERFORM 1 FROM agency.vehicles WHERE id=p_id AND archived_at IS NULL FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION USING ERRCODE='P0002', MESSAGE='VEHICLE_NOT_FOUND_OR_ARCHIVED'; END IF;
 IF EXISTS(SELECT 1 FROM agency.freights WHERE vehicle_id=p_id AND status IN ('confirmed','collecting','in_transit'))
 THEN RAISE EXCEPTION USING ERRCODE='55000', MESSAGE='VEHICLE_HAS_ACTIVE_FREIGHT'; END IF;
 PERFORM 1 FROM agency.drivers WHERE id=p_driver_id AND archived_at IS NULL FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION USING ERRCODE='55000', MESSAGE='VEHICLE_DRIVER_NOT_AVAILABLE'; END IF;
 UPDATE agency.vehicles SET driver_id=p_driver_id,kind=btrim(p_kind),capacity_kg=p_capacity_kg,
   plate=upper(btrim(p_plate)),documents_checked_at=NULL WHERE id=p_id RETURNING id INTO v_id;
 PERFORM agency.write_audit_event(v_id,'vehicle.updated');
END $$;

CREATE FUNCTION agency.attest_vehicle_documents(p_id uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE v_id uuid;
BEGIN
 PERFORM agency.assert_owner();
 UPDATE agency.vehicles SET documents_checked_at=statement_timestamp()
 WHERE id=p_id AND archived_at IS NULL RETURNING id INTO v_id;
 IF NOT FOUND THEN RAISE EXCEPTION USING ERRCODE='P0002', MESSAGE='VEHICLE_NOT_FOUND_OR_ARCHIVED'; END IF;
 PERFORM agency.write_audit_event(v_id,'vehicle.documents_checked');
END $$;

CREATE FUNCTION agency.archive_vehicle(p_id uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE v_id uuid;
BEGIN
 PERFORM agency.assert_owner();
 SELECT id INTO v_id FROM agency.vehicles WHERE id=p_id AND archived_at IS NULL FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION USING ERRCODE='P0002', MESSAGE='VEHICLE_NOT_FOUND_OR_ARCHIVED'; END IF;
 IF EXISTS(SELECT 1 FROM agency.freights WHERE vehicle_id=p_id AND status IN ('confirmed','collecting','in_transit'))
 THEN RAISE EXCEPTION USING ERRCODE='55000', MESSAGE='VEHICLE_HAS_ACTIVE_FREIGHT'; END IF;
 UPDATE agency.vehicles SET archived_at=statement_timestamp() WHERE id=v_id;
 PERFORM agency.write_audit_event(v_id,'vehicle.archived');
END $$;

-- Loads: create, update and archive.
CREATE FUNCTION agency.create_load(p_company_id uuid,p_origin text,p_destination text,p_cargo text,p_weight_kg integer,
 p_vehicle_kind text,p_pickup_at timestamptz,p_delivery_due_at timestamptz) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE v_id uuid;
BEGIN
 PERFORM agency.assert_owner();
 IF p_company_id IS NULL OR coalesce(btrim(p_origin),'')='' OR coalesce(btrim(p_destination),'')=''
    OR coalesce(btrim(p_cargo),'')='' OR p_weight_kg IS NULL OR p_weight_kg<=0
    OR coalesce(btrim(p_vehicle_kind),'')='' OR p_pickup_at IS NULL
    OR (p_delivery_due_at IS NOT NULL AND p_delivery_due_at<p_pickup_at)
 THEN RAISE EXCEPTION USING ERRCODE='22023', MESSAGE='INVALID_LOAD'; END IF;
 PERFORM 1 FROM agency.companies WHERE id=p_company_id AND archived_at IS NULL FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION USING ERRCODE='55000', MESSAGE='LOAD_COMPANY_NOT_AVAILABLE'; END IF;
 INSERT INTO agency.loads(company_id,origin,destination,cargo,weight_kg,vehicle_kind,pickup_at,delivery_due_at)
 VALUES(p_company_id,btrim(p_origin),btrim(p_destination),btrim(p_cargo),p_weight_kg,btrim(p_vehicle_kind),p_pickup_at,p_delivery_due_at)
 RETURNING id INTO v_id;
 PERFORM agency.write_audit_event(v_id,'load.created'); RETURN v_id;
END $$;

CREATE FUNCTION agency.update_load(p_id uuid,p_company_id uuid,p_origin text,p_destination text,p_cargo text,p_weight_kg integer,
 p_vehicle_kind text,p_pickup_at timestamptz,p_delivery_due_at timestamptz) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE v_id uuid;
BEGIN
 PERFORM agency.assert_owner();
 IF p_id IS NULL OR p_company_id IS NULL OR coalesce(btrim(p_origin),'')='' OR coalesce(btrim(p_destination),'')=''
    OR coalesce(btrim(p_cargo),'')='' OR p_weight_kg IS NULL OR p_weight_kg<=0
    OR coalesce(btrim(p_vehicle_kind),'')='' OR p_pickup_at IS NULL
    OR (p_delivery_due_at IS NOT NULL AND p_delivery_due_at<p_pickup_at)
 THEN RAISE EXCEPTION USING ERRCODE='22023', MESSAGE='INVALID_LOAD'; END IF;
 PERFORM 1 FROM agency.loads WHERE id=p_id AND archived_at IS NULL FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION USING ERRCODE='P0002', MESSAGE='LOAD_NOT_FOUND_OR_ARCHIVED'; END IF;
 IF EXISTS(SELECT 1 FROM agency.freights WHERE load_id=p_id AND status<>'cancelled')
 THEN RAISE EXCEPTION USING ERRCODE='55000', MESSAGE='LOAD_HAS_FREIGHT_HISTORY'; END IF;
 PERFORM 1 FROM agency.companies WHERE id=p_company_id AND archived_at IS NULL FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION USING ERRCODE='55000', MESSAGE='LOAD_COMPANY_NOT_AVAILABLE'; END IF;
 UPDATE agency.loads SET company_id=p_company_id,origin=btrim(p_origin),destination=btrim(p_destination),
  cargo=btrim(p_cargo),weight_kg=p_weight_kg,vehicle_kind=btrim(p_vehicle_kind),pickup_at=p_pickup_at,delivery_due_at=p_delivery_due_at
 WHERE id=p_id RETURNING id INTO v_id;
 PERFORM agency.write_audit_event(v_id,'load.updated');
END $$;

CREATE FUNCTION agency.archive_load(p_id uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE v_id uuid;
BEGIN
 PERFORM agency.assert_owner();
 SELECT id INTO v_id FROM agency.loads WHERE id=p_id AND archived_at IS NULL FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION USING ERRCODE='P0002', MESSAGE='LOAD_NOT_FOUND_OR_ARCHIVED'; END IF;
 IF EXISTS(SELECT 1 FROM agency.freights WHERE load_id=p_id AND status NOT IN ('cancelled','delivered','closed'))
 THEN RAISE EXCEPTION USING ERRCODE='55000', MESSAGE='LOAD_HAS_ACTIVE_FREIGHT'; END IF;
 UPDATE agency.loads SET archived_at=statement_timestamp() WHERE id=v_id;
 PERFORM agency.write_audit_event(v_id,'load.archived');
END $$;

-- Freights: create/update, controlled state transitions and pre-confirmation cancellation.
CREATE FUNCTION agency.create_freight(p_load_id uuid,p_driver_id uuid,p_vehicle_id uuid,p_freight_cents bigint,
 p_commission_cents bigint,p_commission_payer text) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE v_id uuid;
BEGIN
 PERFORM agency.assert_owner();
 IF p_load_id IS NULL OR p_freight_cents IS NULL OR p_freight_cents<0 OR p_commission_cents IS NULL OR p_commission_cents<0
    OR p_commission_payer IS NULL OR p_commission_payer NOT IN ('contractor','carrier','other')
    OR ((p_driver_id IS NULL) <> (p_vehicle_id IS NULL))
 THEN RAISE EXCEPTION USING ERRCODE='22023', MESSAGE='INVALID_FREIGHT'; END IF;
 PERFORM 1 FROM agency.loads WHERE id=p_load_id AND archived_at IS NULL FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION USING ERRCODE='55000', MESSAGE='FREIGHT_LOAD_NOT_AVAILABLE'; END IF;
 IF EXISTS(SELECT 1 FROM agency.freights WHERE load_id=p_load_id AND status<>'cancelled')
 THEN RAISE EXCEPTION USING ERRCODE='23505', MESSAGE='FREIGHT_ALREADY_EXISTS_FOR_LOAD'; END IF;
 IF p_driver_id IS NOT NULL THEN
  PERFORM 1 FROM agency.drivers WHERE id=p_driver_id AND archived_at IS NULL AND availability='available' FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION USING ERRCODE='55000', MESSAGE='FREIGHT_DRIVER_NOT_AVAILABLE'; END IF;
  PERFORM 1 FROM agency.vehicles WHERE id=p_vehicle_id AND driver_id=p_driver_id AND archived_at IS NULL FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION USING ERRCODE='55000', MESSAGE='FREIGHT_VEHICLE_NOT_AVAILABLE'; END IF;
 END IF;
 INSERT INTO agency.freights(load_id,driver_id,vehicle_id,status,freight_cents,commission_cents,commission_payer)
 VALUES(p_load_id,p_driver_id,p_vehicle_id,'available',p_freight_cents,p_commission_cents,p_commission_payer)
 RETURNING id INTO v_id;
 PERFORM agency.write_audit_event(v_id,'freight.created'); RETURN v_id;
END $$;

CREATE FUNCTION agency.update_freight(p_id uuid,p_driver_id uuid,p_vehicle_id uuid,p_freight_cents bigint,
 p_commission_cents bigint,p_commission_payer text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE v_f agency.freights%ROWTYPE;
BEGIN
 PERFORM agency.assert_owner();
 IF p_id IS NULL OR p_freight_cents IS NULL OR p_freight_cents<0 OR p_commission_cents IS NULL OR p_commission_cents<0
    OR p_commission_payer IS NULL OR p_commission_payer NOT IN ('contractor','carrier','other')
    OR ((p_driver_id IS NULL) <> (p_vehicle_id IS NULL))
 THEN RAISE EXCEPTION USING ERRCODE='22023', MESSAGE='INVALID_FREIGHT'; END IF;
 SELECT * INTO v_f FROM agency.freights WHERE id=p_id FOR UPDATE;
 IF NOT FOUND OR v_f.status NOT IN ('available','negotiating') OR v_f.received_cents<>0
 THEN RAISE EXCEPTION USING ERRCODE='55000', MESSAGE='FREIGHT_NOT_EDITABLE'; END IF;
 IF EXISTS(SELECT 1 FROM agency.commission_receipts WHERE freight_id=p_id)
 THEN RAISE EXCEPTION USING ERRCODE='55000', MESSAGE='FREIGHT_HAS_FINANCIAL_HISTORY'; END IF;
 PERFORM 1 FROM agency.loads WHERE id=v_f.load_id AND archived_at IS NULL FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION USING ERRCODE='55000', MESSAGE='FREIGHT_LOAD_NOT_AVAILABLE'; END IF;
 IF p_driver_id IS NOT NULL THEN
  PERFORM 1 FROM agency.drivers WHERE id=p_driver_id AND archived_at IS NULL AND availability='available' FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION USING ERRCODE='55000', MESSAGE='FREIGHT_DRIVER_NOT_AVAILABLE'; END IF;
  PERFORM 1 FROM agency.vehicles WHERE id=p_vehicle_id AND driver_id=p_driver_id AND archived_at IS NULL FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION USING ERRCODE='55000', MESSAGE='FREIGHT_VEHICLE_NOT_AVAILABLE'; END IF;
 END IF;
 UPDATE agency.freights SET driver_id=p_driver_id,vehicle_id=p_vehicle_id,freight_cents=p_freight_cents,
  commission_cents=p_commission_cents,commission_payer=p_commission_payer WHERE id=p_id;
 PERFORM agency.write_audit_event(p_id,'freight.updated');
END $$;

CREATE FUNCTION agency.cancel_freight(p_id uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE v_f agency.freights%ROWTYPE;
BEGIN
 PERFORM agency.assert_owner();
 SELECT * INTO v_f FROM agency.freights WHERE id=p_id FOR UPDATE;
 IF NOT FOUND OR v_f.status NOT IN ('available','negotiating') OR v_f.received_cents<>0
 THEN RAISE EXCEPTION USING ERRCODE='55000', MESSAGE='FREIGHT_NOT_CANCELLABLE'; END IF;
 IF EXISTS(SELECT 1 FROM agency.commission_receipts WHERE freight_id=p_id)
 THEN RAISE EXCEPTION USING ERRCODE='55000', MESSAGE='FREIGHT_HAS_FINANCIAL_HISTORY'; END IF;
 UPDATE agency.freights SET status='cancelled' WHERE id=p_id;
 PERFORM agency.write_audit_event(p_id,'freight.cancelled');
END $$;

CREATE FUNCTION agency.advance_freight(p_id uuid,p_next_status text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE v_f agency.freights%ROWTYPE; v_allowed boolean:=false;
BEGIN
 PERFORM agency.assert_owner();
 SELECT * INTO v_f FROM agency.freights WHERE id=p_id FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION USING ERRCODE='P0002', MESSAGE='FREIGHT_NOT_FOUND'; END IF;
 v_allowed := (v_f.status='available' AND p_next_status='negotiating')
  OR (v_f.status='negotiating' AND p_next_status='available')
  OR (v_f.status='confirmed' AND p_next_status='collecting')
  OR (v_f.status='collecting' AND p_next_status='in_transit')
  OR (v_f.status='in_transit' AND p_next_status='delivered')
  OR (v_f.status='delivered' AND p_next_status='closed' AND v_f.received_cents=v_f.commission_cents);
 IF NOT v_allowed THEN RAISE EXCEPTION USING ERRCODE='55000', MESSAGE='INVALID_FREIGHT_TRANSITION'; END IF;
 UPDATE agency.freights SET status=p_next_status WHERE id=p_id;
 PERFORM agency.write_audit_event(p_id,'freight.status.'||p_next_status);
END $$;

-- Confirmation and financial operations are narrow owner-executed routines.
CREATE OR REPLACE FUNCTION agency.confirm_freight(p_freight uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE f agency.freights%ROWTYPE; l agency.loads%ROWTYPE; d agency.drivers%ROWTYPE; v agency.vehicles%ROWTYPE;
BEGIN
 PERFORM agency.assert_owner();
 SELECT * INTO f FROM agency.freights WHERE id=p_freight FOR UPDATE;
 IF NOT FOUND OR f.status NOT IN ('available','negotiating') OR f.driver_id IS NULL OR f.vehicle_id IS NULL
 THEN RAISE EXCEPTION USING ERRCODE='55000', MESSAGE='CONFIRMATION_BLOCKED'; END IF;
 SELECT * INTO l FROM agency.loads WHERE id=f.load_id AND archived_at IS NULL FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION USING ERRCODE='55000', MESSAGE='CONFIRMATION_BLOCKED'; END IF;
 SELECT * INTO d FROM agency.drivers WHERE id=f.driver_id FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION USING ERRCODE='55000', MESSAGE='CONFIRMATION_BLOCKED'; END IF;
 SELECT * INTO v FROM agency.vehicles WHERE id=f.vehicle_id FOR SHARE;
 IF NOT FOUND OR v.driver_id<>d.id OR d.availability<>'available' OR d.archived_at IS NOT NULL OR v.archived_at IS NOT NULL
  OR d.documents_checked_at IS NULL OR v.documents_checked_at IS NULL
  OR d.documents_checked_at>statement_timestamp() OR v.documents_checked_at>statement_timestamp()
  OR v.kind<>l.vehicle_kind OR v.capacity_kg<l.weight_kg
 THEN RAISE EXCEPTION USING ERRCODE='55000', MESSAGE='CONFIRMATION_BLOCKED'; END IF;
 UPDATE agency.freights SET status='confirmed' WHERE id=p_freight;
 PERFORM agency.write_audit_event(p_freight,'freight.confirmed');
END $$;

CREATE OR REPLACE FUNCTION agency.record_commission_receipt(p_freight uuid,p_amount bigint,p_reference text,p_received_at timestamptz)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE f agency.freights%ROWTYPE; existing agency.commission_receipts%ROWTYPE; v_receipt_id uuid; v_total numeric;
BEGIN
 PERFORM agency.assert_owner();
 IF p_amount IS NULL OR p_amount<=0 OR p_reference IS NULL OR p_reference<>btrim(p_reference)
  OR length(p_reference) NOT BETWEEN 1 AND 200 OR p_received_at IS NULL OR p_received_at>statement_timestamp()
 THEN RAISE EXCEPTION USING ERRCODE='22023', MESSAGE='INVALID_RECEIPT'; END IF;
 SELECT * INTO f FROM agency.freights WHERE id=p_freight FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION USING ERRCODE='55000', MESSAGE='RECEIPT_BLOCKED'; END IF;
 SELECT * INTO existing FROM agency.commission_receipts WHERE reference=p_reference;
 IF FOUND THEN
  IF existing.freight_id=p_freight AND existing.amount_cents=p_amount AND existing.received_at=p_received_at THEN RETURN existing.id; END IF;
  RAISE EXCEPTION USING ERRCODE='23505', MESSAGE='IDEMPOTENCY_CONFLICT';
 END IF;
 IF f.status NOT IN ('confirmed','collecting','in_transit','delivered') THEN RAISE EXCEPTION USING ERRCODE='55000', MESSAGE='RECEIPT_BLOCKED'; END IF;
 SELECT coalesce(sum(signed_cents),0) INTO v_total FROM agency.commission_ledger WHERE freight_id=p_freight;
 IF v_total<>f.received_cents THEN RAISE EXCEPTION USING ERRCODE='55000', MESSAGE='RECEIPT_BALANCE_MISMATCH'; END IF;
 IF p_amount>f.commission_cents-f.received_cents THEN RAISE EXCEPTION USING ERRCODE='23514', MESSAGE='OVERPAYMENT'; END IF;
 INSERT INTO agency.commission_receipts(freight_id,amount_cents,reference,received_at)
 VALUES(p_freight,p_amount,p_reference,p_received_at) RETURNING id INTO v_receipt_id;
 UPDATE agency.freights SET received_cents=received_cents+p_amount WHERE id=p_freight;
 PERFORM agency.write_audit_event(v_receipt_id,'commission.received');
 RETURN v_receipt_id;
END $$;

CREATE OR REPLACE FUNCTION agency.reverse_commission_receipt(p_receipt uuid,p_reference text,p_reversed_at timestamptz)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE r agency.commission_receipts%ROWTYPE; f agency.freights%ROWTYPE; existing agency.commission_reversals%ROWTYPE; v_reversal_id uuid; v_total numeric;
BEGIN
 PERFORM agency.assert_owner();
 IF p_reference IS NULL OR p_reference<>btrim(p_reference) OR length(p_reference) NOT BETWEEN 1 AND 200
  OR p_reversed_at IS NULL OR p_reversed_at>statement_timestamp()
 THEN RAISE EXCEPTION USING ERRCODE='22023', MESSAGE='INVALID_REVERSAL'; END IF;
 SELECT * INTO r FROM agency.commission_receipts WHERE id=p_receipt;
 IF NOT FOUND OR p_reversed_at<r.received_at THEN RAISE EXCEPTION USING ERRCODE='55000', MESSAGE='REVERSAL_BLOCKED'; END IF;
 SELECT * INTO f FROM agency.freights WHERE id=r.freight_id FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION USING ERRCODE='55000', MESSAGE='REVERSAL_BLOCKED'; END IF;
 SELECT * INTO existing FROM agency.commission_reversals WHERE reference=p_reference;
 IF FOUND THEN
  IF existing.receipt_id=p_receipt AND existing.reversed_at=p_reversed_at THEN RETURN existing.id; END IF;
  RAISE EXCEPTION USING ERRCODE='23505', MESSAGE='IDEMPOTENCY_CONFLICT';
 END IF;
 IF f.status NOT IN ('confirmed','collecting','in_transit','delivered') THEN RAISE EXCEPTION USING ERRCODE='55000', MESSAGE='REVERSAL_BLOCKED'; END IF;
 IF EXISTS(SELECT 1 FROM agency.commission_reversals WHERE receipt_id=p_receipt)
 THEN RAISE EXCEPTION USING ERRCODE='23505', MESSAGE='ALREADY_REVERSED'; END IF;
 SELECT coalesce(sum(signed_cents),0) INTO v_total FROM agency.commission_ledger WHERE freight_id=f.id;
 IF v_total<>f.received_cents OR f.received_cents<r.amount_cents
 THEN RAISE EXCEPTION USING ERRCODE='55000', MESSAGE='RECEIPT_BALANCE_MISMATCH'; END IF;
 INSERT INTO agency.commission_reversals(receipt_id,reference,reversed_at)
 VALUES(p_receipt,p_reference,p_reversed_at) RETURNING id INTO v_reversal_id;
 UPDATE agency.freights SET received_cents=received_cents-r.amount_cents WHERE id=f.id;
 PERFORM agency.write_audit_event(v_reversal_id,'commission.reversed');
 RETURN v_reversal_id;
END $$;

REVOKE INSERT,UPDATE,DELETE,TRUNCATE ON
 agency.companies,agency.drivers,agency.vehicles,agency.loads,agency.freights,
 agency.audit_events,agency.commission_receipts,agency.commission_reversals
FROM PUBLIC,agenciador_runtime,agenciador_audit_reader;

-- Explicitly remove default/public and non-runtime execution before granting the allowlist.
REVOKE ALL ON FUNCTION agency.create_company(text,text,text) FROM PUBLIC,agenciador_runtime,agenciador_audit_reader,agenciador_migrator,agenciador_migrator_login,agenciador_audit_login;
REVOKE ALL ON FUNCTION agency.update_company(uuid,text,text,text) FROM PUBLIC,agenciador_runtime,agenciador_audit_reader,agenciador_migrator,agenciador_migrator_login,agenciador_audit_login;
REVOKE ALL ON FUNCTION agency.archive_company(uuid) FROM PUBLIC,agenciador_runtime,agenciador_audit_reader,agenciador_migrator,agenciador_migrator_login,agenciador_audit_login;
REVOKE ALL ON FUNCTION agency.create_driver(text) FROM PUBLIC,agenciador_runtime,agenciador_audit_reader,agenciador_migrator,agenciador_migrator_login,agenciador_audit_login;
REVOKE ALL ON FUNCTION agency.update_driver(uuid,text,text) FROM PUBLIC,agenciador_runtime,agenciador_audit_reader,agenciador_migrator,agenciador_migrator_login,agenciador_audit_login;
REVOKE ALL ON FUNCTION agency.attest_driver_documents(uuid) FROM PUBLIC,agenciador_runtime,agenciador_audit_reader,agenciador_migrator,agenciador_migrator_login,agenciador_audit_login;
REVOKE ALL ON FUNCTION agency.archive_driver(uuid) FROM PUBLIC,agenciador_runtime,agenciador_audit_reader,agenciador_migrator,agenciador_migrator_login,agenciador_audit_login;
REVOKE ALL ON FUNCTION agency.create_vehicle(uuid,text,integer,text) FROM PUBLIC,agenciador_runtime,agenciador_audit_reader,agenciador_migrator,agenciador_migrator_login,agenciador_audit_login;
REVOKE ALL ON FUNCTION agency.update_vehicle(uuid,uuid,text,integer,text) FROM PUBLIC,agenciador_runtime,agenciador_audit_reader,agenciador_migrator,agenciador_migrator_login,agenciador_audit_login;
REVOKE ALL ON FUNCTION agency.attest_vehicle_documents(uuid) FROM PUBLIC,agenciador_runtime,agenciador_audit_reader,agenciador_migrator,agenciador_migrator_login,agenciador_audit_login;
REVOKE ALL ON FUNCTION agency.archive_vehicle(uuid) FROM PUBLIC,agenciador_runtime,agenciador_audit_reader,agenciador_migrator,agenciador_migrator_login,agenciador_audit_login;
REVOKE ALL ON FUNCTION agency.create_load(uuid,text,text,text,integer,text,timestamptz,timestamptz) FROM PUBLIC,agenciador_runtime,agenciador_audit_reader,agenciador_migrator,agenciador_migrator_login,agenciador_audit_login;
REVOKE ALL ON FUNCTION agency.update_load(uuid,uuid,text,text,text,integer,text,timestamptz,timestamptz) FROM PUBLIC,agenciador_runtime,agenciador_audit_reader,agenciador_migrator,agenciador_migrator_login,agenciador_audit_login;
REVOKE ALL ON FUNCTION agency.archive_load(uuid) FROM PUBLIC,agenciador_runtime,agenciador_audit_reader,agenciador_migrator,agenciador_migrator_login,agenciador_audit_login;
REVOKE ALL ON FUNCTION agency.create_freight(uuid,uuid,uuid,bigint,bigint,text) FROM PUBLIC,agenciador_runtime,agenciador_audit_reader,agenciador_migrator,agenciador_migrator_login,agenciador_audit_login;
REVOKE ALL ON FUNCTION agency.update_freight(uuid,uuid,uuid,bigint,bigint,text) FROM PUBLIC,agenciador_runtime,agenciador_audit_reader,agenciador_migrator,agenciador_migrator_login,agenciador_audit_login;
REVOKE ALL ON FUNCTION agency.cancel_freight(uuid) FROM PUBLIC,agenciador_runtime,agenciador_audit_reader,agenciador_migrator,agenciador_migrator_login,agenciador_audit_login;
REVOKE ALL ON FUNCTION agency.advance_freight(uuid,text) FROM PUBLIC,agenciador_runtime,agenciador_audit_reader,agenciador_migrator,agenciador_migrator_login,agenciador_audit_login;
REVOKE ALL ON FUNCTION agency.confirm_freight(uuid) FROM PUBLIC,agenciador_runtime,agenciador_audit_reader,agenciador_migrator,agenciador_migrator_login,agenciador_audit_login;
REVOKE ALL ON FUNCTION agency.record_commission_receipt(uuid,bigint,text,timestamptz) FROM PUBLIC,agenciador_runtime,agenciador_audit_reader,agenciador_migrator,agenciador_migrator_login,agenciador_audit_login;
REVOKE ALL ON FUNCTION agency.reverse_commission_receipt(uuid,text,timestamptz) FROM PUBLIC,agenciador_runtime,agenciador_audit_reader,agenciador_migrator,agenciador_migrator_login,agenciador_audit_login;

GRANT EXECUTE ON FUNCTION agency.create_company(text,text,text) TO agenciador_runtime;
GRANT EXECUTE ON FUNCTION agency.update_company(uuid,text,text,text) TO agenciador_runtime;
GRANT EXECUTE ON FUNCTION agency.archive_company(uuid) TO agenciador_runtime;
GRANT EXECUTE ON FUNCTION agency.create_driver(text) TO agenciador_runtime;
GRANT EXECUTE ON FUNCTION agency.update_driver(uuid,text,text) TO agenciador_runtime;
GRANT EXECUTE ON FUNCTION agency.attest_driver_documents(uuid) TO agenciador_runtime;
GRANT EXECUTE ON FUNCTION agency.archive_driver(uuid) TO agenciador_runtime;
GRANT EXECUTE ON FUNCTION agency.create_vehicle(uuid,text,integer,text) TO agenciador_runtime;
GRANT EXECUTE ON FUNCTION agency.update_vehicle(uuid,uuid,text,integer,text) TO agenciador_runtime;
GRANT EXECUTE ON FUNCTION agency.attest_vehicle_documents(uuid) TO agenciador_runtime;
GRANT EXECUTE ON FUNCTION agency.archive_vehicle(uuid) TO agenciador_runtime;
GRANT EXECUTE ON FUNCTION agency.create_load(uuid,text,text,text,integer,text,timestamptz,timestamptz) TO agenciador_runtime;
GRANT EXECUTE ON FUNCTION agency.update_load(uuid,uuid,text,text,text,integer,text,timestamptz,timestamptz) TO agenciador_runtime;
GRANT EXECUTE ON FUNCTION agency.archive_load(uuid) TO agenciador_runtime;
GRANT EXECUTE ON FUNCTION agency.create_freight(uuid,uuid,uuid,bigint,bigint,text) TO agenciador_runtime;
GRANT EXECUTE ON FUNCTION agency.update_freight(uuid,uuid,uuid,bigint,bigint,text) TO agenciador_runtime;
GRANT EXECUTE ON FUNCTION agency.cancel_freight(uuid) TO agenciador_runtime;
GRANT EXECUTE ON FUNCTION agency.advance_freight(uuid,text) TO agenciador_runtime;
GRANT EXECUTE ON FUNCTION agency.confirm_freight(uuid) TO agenciador_runtime;
GRANT EXECUTE ON FUNCTION agency.record_commission_receipt(uuid,bigint,text,timestamptz) TO agenciador_runtime;
GRANT EXECUTE ON FUNCTION agency.reverse_commission_receipt(uuid,text,timestamptz) TO agenciador_runtime;
COMMIT;
