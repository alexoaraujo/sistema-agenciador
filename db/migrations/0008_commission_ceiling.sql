-- P2: enforce the commission ceiling at the HTTP and database boundaries.
BEGIN;
SET LOCAL ROLE agenciador_owner;

ALTER TABLE agency.freights
  ADD CONSTRAINT freights_commission_ceiling
  CHECK (commission_cents <= freight_cents);

CREATE OR REPLACE FUNCTION agency.create_freight(
 p_load_id uuid,p_driver_id uuid,p_vehicle_id uuid,p_freight_cents bigint,
 p_commission_cents bigint,p_commission_payer text
) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE v_id uuid;
BEGIN
 PERFORM agency.assert_owner();
 IF p_load_id IS NULL OR p_freight_cents IS NULL OR p_freight_cents<0
    OR p_commission_cents IS NULL OR p_commission_cents<0 OR p_commission_cents>p_freight_cents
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

CREATE OR REPLACE FUNCTION agency.update_freight(
 p_id uuid,p_driver_id uuid,p_vehicle_id uuid,p_freight_cents bigint,
 p_commission_cents bigint,p_commission_payer text
) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE v_f agency.freights%ROWTYPE;
BEGIN
 PERFORM agency.assert_owner();
 IF p_id IS NULL OR p_freight_cents IS NULL OR p_freight_cents<0
    OR p_commission_cents IS NULL OR p_commission_cents<0 OR p_commission_cents>p_freight_cents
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

ALTER TABLE agency.schema_migrations
  DROP CONSTRAINT schema_migrations_version_check;
ALTER TABLE agency.schema_migrations
  ADD CONSTRAINT schema_migrations_version_check CHECK (version ~ '^000[1-8]$');

CREATE OR REPLACE FUNCTION agency.migration_history_matches(p_expected jsonb) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
 SELECT count(*)=8
 AND coalesce(jsonb_object_agg(version,sha256),'{}'::jsonb)=p_expected
 AND coalesce(bool_and(source_commit ~ '^[0-9a-f]{40}$'),false)
 FROM agency.schema_migrations
$$;

COMMIT;
