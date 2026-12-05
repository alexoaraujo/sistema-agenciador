-- P1 operational CRUD, database authorization and RLS contract. PG19 disposable branch only.
-- The whole transaction is rolled back; no test fixture persists.
BEGIN;
SET LOCAL ROLE agenciador_runtime;
RESET agency.issuer;
RESET agency.subject;

-- 401-equivalent: missing owner context.
DO $anonymous$
BEGIN
 IF agency.is_owner() THEN RAISE EXCEPTION 'TEST_ANONYMOUS_OWNER_FALSE_POSITIVE'; END IF;
 BEGIN
  PERFORM agency.create_company('PEOS P1 anonymous','Test','SP');
  RAISE EXCEPTION 'TEST_ANONYMOUS_WRITE_ALLOWED';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $anonymous$;

-- 403-equivalent: wrong issuer/subject sees no rows and cannot execute a write.
SET LOCAL agency.issuer='https://wrong.invalid/';
SET LOCAL agency.subject='not-the-owner';
DO $denied$
BEGIN
 IF agency.is_owner() OR EXISTS(SELECT 1 FROM agency.companies) THEN RAISE EXCEPTION 'TEST_NON_OWNER_RLS_FAILED'; END IF;
 BEGIN
  PERFORM agency.create_company('PEOS P1 denied','Test','SP');
  RAISE EXCEPTION 'TEST_NON_OWNER_WRITE_ALLOWED';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $denied$;

-- 200-equivalent: the synthetic Auth0 owner binding can execute the allowlisted routines.
SET LOCAL agency.issuer='https://synthetic.invalid/';
SET LOCAL agency.subject='fixture-owner';
DO $owner$
DECLARE
 v_company uuid; v_driver uuid; v_vehicle uuid; v_load uuid; v_freight uuid;
 v_cancel_load uuid; v_cancel_freight uuid; v_rollback_id uuid;
 v_receipt uuid; v_reversal uuid; v_now timestamptz:=statement_timestamp();
BEGIN
 IF NOT agency.is_owner() THEN RAISE EXCEPTION 'TEST_OWNER_CONTEXT_NOT_RECOGNIZED'; END IF;
 v_company:=agency.create_company('PEOS P1 company','Santos','sp');
 PERFORM agency.update_company(v_company,'PEOS P1 company updated','Santos','SP');
 IF NOT EXISTS(SELECT 1 FROM agency.companies WHERE id=v_company AND uf='SP') THEN RAISE EXCEPTION 'TEST_COMPANY_CRUD_FAILED'; END IF;

 v_driver:=agency.create_driver('PEOS P1 driver');
 PERFORM agency.update_driver(v_driver,'PEOS P1 driver updated','unavailable');
 PERFORM agency.attest_driver_documents(v_driver);
 PERFORM agency.update_driver(v_driver,'PEOS P1 driver updated','available');

 v_vehicle:=agency.create_vehicle(v_driver,'truck',12000,'ZZZ9Z91');
 PERFORM agency.update_vehicle(v_vehicle,v_driver,'truck',15000,'ZZZ9Z92');
 PERFORM agency.attest_vehicle_documents(v_vehicle);

 v_load:=agency.create_load(v_company,'Santos/SP','Campinas/SP','synthetic cargo',10000,'truck',v_now,NULL);
 PERFORM agency.update_load(v_load,v_company,'Santos/SP','Campinas/SP','synthetic cargo updated',11000,'truck',v_now,NULL);

 v_freight:=agency.create_freight(v_load,v_driver,v_vehicle,100000,500,'contractor');
 BEGIN
  PERFORM agency.create_freight(v_load,v_driver,v_vehicle,100,101,'contractor');
  RAISE EXCEPTION 'TEST_CREATE_COMMISSION_CEILING_NOT_ENFORCED';
 EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
 BEGIN
  PERFORM agency.update_freight(v_freight,v_driver,v_vehicle,100,101,'contractor');
  RAISE EXCEPTION 'TEST_UPDATE_COMMISSION_CEILING_NOT_ENFORCED';
 EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
  PERFORM agency.update_freight(v_freight,v_driver,v_vehicle,110000,500,'contractor');
 PERFORM agency.confirm_freight(v_freight);
 PERFORM agency.advance_freight(v_freight,'collecting');
 PERFORM agency.advance_freight(v_freight,'in_transit');
 PERFORM agency.confirm_delivery(v_freight,'synthetic delivery P1',repeat('a',64));

 v_receipt:=agency.record_commission_receipt(v_freight,200,'peos-p1-receipt-partial',v_now-interval '1 second');
 v_reversal:=agency.reverse_commission_receipt(v_receipt,'peos-p1-reversal-partial',v_now);
 IF agency.record_commission_receipt(v_freight,200,'peos-p1-receipt-partial',v_now-interval '1 second') IS DISTINCT FROM v_receipt
 THEN RAISE EXCEPTION 'TEST_RECEIPT_IDEMPOTENCY_FAILED'; END IF;
 IF agency.reverse_commission_receipt(v_receipt,'peos-p1-reversal-partial',v_now) IS DISTINCT FROM v_reversal
 THEN RAISE EXCEPTION 'TEST_REVERSAL_IDEMPOTENCY_FAILED'; END IF;
 PERFORM agency.record_commission_receipt(v_freight,500,'peos-p1-receipt-final',v_now);
 PERFORM agency.advance_freight(v_freight,'closed');
 IF (SELECT received_cents FROM agency.freights WHERE id=v_freight)<>500
 THEN RAISE EXCEPTION 'TEST_FINANCIAL_RECEIVED_BALANCE_FAILED'; END IF;

 v_cancel_load:=agency.create_load(v_company,'Santos/SP','São Paulo/SP','cancel fixture',1000,'truck',v_now,NULL);
 v_cancel_freight:=agency.create_freight(v_cancel_load,NULL,NULL,10000,0,'other');
 PERFORM agency.cancel_freight(v_cancel_freight);
 PERFORM agency.archive_load(v_cancel_load);
 PERFORM agency.archive_load(v_load);
 PERFORM agency.archive_driver(v_driver);
 PERFORM agency.archive_vehicle(v_vehicle);
 PERFORM agency.archive_company(v_company);

 IF NOT EXISTS(SELECT 1 FROM agency.companies WHERE id=v_company AND archived_at IS NOT NULL)
  OR NOT EXISTS(SELECT 1 FROM agency.drivers WHERE id=v_driver AND archived_at IS NOT NULL)
  OR NOT EXISTS(SELECT 1 FROM agency.vehicles WHERE id=v_vehicle AND archived_at IS NOT NULL)
  OR NOT EXISTS(SELECT 1 FROM agency.loads WHERE id=v_load AND archived_at IS NOT NULL)
  OR NOT EXISTS(SELECT 1 FROM agency.freights WHERE id=v_freight AND status='closed')
  OR NOT EXISTS(SELECT 1 FROM agency.freights WHERE id=v_cancel_freight AND status='cancelled')
 THEN RAISE EXCEPTION 'TEST_SOFT_DELETE_AND_HISTORY_FAILED'; END IF;

 -- Force an exception after a successful write; the nested subtransaction must undo row and audit event.
 BEGIN
  v_rollback_id:=agency.create_company('PEOS P1 rollback sentinel','Test','SP');
  RAISE EXCEPTION USING ERRCODE='Z0001',MESSAGE='EXPECTED_P1_ROLLBACK';
 EXCEPTION WHEN SQLSTATE 'Z0001' THEN NULL; END;
 IF EXISTS(SELECT 1 FROM agency.companies WHERE name='PEOS P1 rollback sentinel')
 THEN RAISE EXCEPTION 'TEST_TRANSACTION_ROLLBACK_FAILED'; END IF;

 IF (SELECT count(*) FROM agency.companies WHERE id=v_company)<>1
  OR has_table_privilege(current_user,'agency.companies','INSERT,UPDATE,DELETE,TRUNCATE')
  OR has_table_privilege(current_user,'agency.drivers','INSERT,UPDATE,DELETE,TRUNCATE')
  OR has_table_privilege(current_user,'agency.vehicles','INSERT,UPDATE,DELETE,TRUNCATE')
  OR has_table_privilege(current_user,'agency.loads','INSERT,UPDATE,DELETE,TRUNCATE')
  OR has_table_privilege(current_user,'agency.freights','INSERT,UPDATE,DELETE,TRUNCATE')
  OR has_table_privilege(current_user,'agency.commission_receipts','INSERT,UPDATE,DELETE,TRUNCATE')
  OR has_table_privilege(current_user,'agency.commission_reversals','INSERT,UPDATE,DELETE,TRUNCATE')
  OR has_table_privilege(current_user,'agency.commission_ledger','SELECT')
  OR has_table_privilege(current_user,'agency.audit_events','SELECT')
 THEN RAISE EXCEPTION 'TEST_RUNTIME_TABLE_ACL_FAILED'; END IF;
 IF has_function_privilege(current_user,'agency.write_audit_event(uuid,text)','EXECUTE')
  OR has_function_privilege(current_user,'agency.assert_owner()','EXECUTE')
  OR has_function_privilege('agenciador_audit_reader','agency.create_company(text,text,text)','EXECUTE')
 THEN RAISE EXCEPTION 'TEST_INTERNAL_FUNCTION_ACL_FAILED'; END IF;
 IF NOT has_function_privilege(current_user,'agency.create_company(text,text,text)','EXECUTE')
  OR NOT has_function_privilege(current_user,'agency.record_commission_receipt(uuid,bigint,text,timestamptz)','EXECUTE')
  OR NOT has_function_privilege(current_user,'agency.reverse_commission_receipt(uuid,text,timestamptz)','EXECUTE')
 THEN RAISE EXCEPTION 'TEST_RUNTIME_FUNCTION_ACL_FAILED'; END IF;
END $owner$;

RESET ROLE;
SET LOCAL ROLE agenciador_owner;
DO $commission_ceiling$
DECLARE v_company uuid; v_load uuid;
BEGIN
 v_company:=agency.create_company('PEOS P1 ceiling company','Test','SP');
 v_load:=agency.create_load(v_company,'Santos/SP','Campinas/SP','commission ceiling fixture',10000,'truck',statement_timestamp(),NULL);
 BEGIN
  INSERT INTO agency.freights(load_id,driver_id,vehicle_id,status,freight_cents,commission_cents,commission_payer)
  VALUES(v_load,NULL,NULL,'available',100,101,'other');
  RAISE EXCEPTION 'TEST_COMMISSION_CEILING_CONSTRAINT_NOT_ENFORCED';
 EXCEPTION WHEN check_violation THEN NULL; END;
 IF EXISTS(SELECT 1 FROM agency.freights WHERE load_id=v_load)
 THEN RAISE EXCEPTION 'TEST_COMMISSION_CEILING_CONSTRAINT_INSERT_LEAKED'; END IF;
END $commission_ceiling$;

DO $ledger$
DECLARE v_freight uuid;
BEGIN
 SELECT freight_id INTO STRICT v_freight FROM agency.commission_receipts WHERE reference='peos-p1-receipt-final';
 IF (SELECT sum(signed_cents) FROM agency.commission_ledger WHERE freight_id=v_freight)<>500
    OR (SELECT received_cents FROM agency.freights WHERE id=v_freight)<>500
 THEN RAISE EXCEPTION 'TEST_FINANCIAL_LEDGER_BALANCE_FAILED'; END IF;
END $ledger$;

RESET ROLE;
SET LOCAL ROLE agenciador_audit_reader;
DO $audit$
BEGIN
 IF (SELECT count(*) FROM agency.audit_events WHERE actor_subject='fixture-owner')<20
  OR has_table_privilege(current_user,'agency.companies','SELECT')
  OR has_table_privilege(current_user,'agency.commission_ledger','SELECT')
  OR has_table_privilege(current_user,'agency.audit_events','INSERT,UPDATE,DELETE,TRUNCATE')
 THEN RAISE EXCEPTION 'TEST_AUDITOR_BOUNDARY_OR_AUDIT_COVERAGE_FAILED'; END IF;
END $audit$;

RESET ROLE;
SET LOCAL ROLE agenciador_owner;
DO $immutable$
BEGIN
 BEGIN UPDATE agency.audit_events SET event_type=event_type WHERE false; RAISE EXCEPTION 'TEST_AUDIT_UPDATE_ALLOWED';
 EXCEPTION WHEN object_not_in_prerequisite_state THEN NULL; END;
 BEGIN DELETE FROM agency.audit_events WHERE false; RAISE EXCEPTION 'TEST_AUDIT_DELETE_ALLOWED';
 EXCEPTION WHEN object_not_in_prerequisite_state THEN NULL; END;
 BEGIN TRUNCATE agency.audit_events; RAISE EXCEPTION 'TEST_AUDIT_TRUNCATE_ALLOWED';
 EXCEPTION WHEN object_not_in_prerequisite_state THEN NULL; END;
END $immutable$;
ROLLBACK;
