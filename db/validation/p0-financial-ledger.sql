-- Run only on an attested isolated PG19 database as trusted fixture administrator.
-- All test rows are rolled back by an exception subtransaction; sequences may advance.
DO $test$
DECLARE c uuid:=gen_random_uuid(); d uuid:=gen_random_uuid(); v uuid:=gen_random_uuid(); l uuid:=gen_random_uuid(); f uuid:=gen_random_uuid();
 r uuid; rev uuid; i text; s text; t timestamptz:=now(); n numeric; prefix text:=gen_random_uuid()::text;
BEGIN
 BEGIN
  SELECT issuer,subject INTO STRICT i,s FROM agency.owner_identity;
  INSERT INTO agency.companies(id,name,city,uf) VALUES(c,'synthetic ledger test','Test','SP');
  INSERT INTO agency.drivers(id,name,availability,documents_checked_at) VALUES(d,'synthetic driver','available',t);
  INSERT INTO agency.vehicles(id,driver_id,kind,capacity_kg,plate,documents_checked_at) VALUES(v,d,'truck',10000,'ZZZ9Z98',t);
  INSERT INTO agency.loads(id,company_id,origin,destination,cargo,weight_kg,vehicle_kind,pickup_at) VALUES(l,c,'A','B','synthetic',9000,'truck',t);
  INSERT INTO agency.freights(id,load_id,driver_id,vehicle_id,freight_cents,commission_cents,commission_payer) VALUES(f,l,d,v,10000,1000,'contractor');
  PERFORM set_config('agency.issuer',i,true); PERFORM set_config('agency.subject',s,true);
  SET LOCAL ROLE agenciador_owner;
  PERFORM agency.confirm_freight(f);
  r:=agency.record_commission_receipt(f,400,prefix||'-r',t);
  IF agency.record_commission_receipt(f,400,prefix||'-r',t) IS DISTINCT FROM r THEN RAISE EXCEPTION 'TEST_RECEIPT_RETRY'; END IF;
  BEGIN PERFORM agency.record_commission_receipt(f,401,prefix||'-r',t); RAISE EXCEPTION 'TEST_CONFLICT_NOT_REJECTED';
  EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'IDEMPOTENCY_CONFLICT' THEN RAISE; END IF; END;
  rev:=agency.reverse_commission_receipt(r,prefix||'-v',t);
  IF agency.reverse_commission_receipt(r,prefix||'-v',t) IS DISTINCT FROM rev THEN RAISE EXCEPTION 'TEST_REVERSAL_RETRY'; END IF;
  BEGIN PERFORM agency.reverse_commission_receipt(r,prefix||'-other',t); RAISE EXCEPTION 'TEST_DOUBLE_REVERSAL_NOT_REJECTED';
  EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'ALREADY_REVERSED' THEN RAISE; END IF; END;
  SELECT sum(signed_cents) INTO n FROM agency.commission_ledger WHERE freight_id=f;
  IF n IS DISTINCT FROM 0 OR (SELECT received_cents FROM agency.freights WHERE id=f) IS DISTINCT FROM 0
    OR (SELECT count(*) FROM agency.commission_ledger WHERE freight_id=f)<>2 THEN RAISE EXCEPTION 'TEST_LEDGER_BALANCE'; END IF;
  PERFORM agency.record_commission_receipt(f,1000,prefix||'-replacement',t);
  IF (SELECT received_cents FROM agency.freights WHERE id=f)<>1000 OR (SELECT sum(signed_cents) FROM agency.commission_ledger WHERE freight_id=f)<>1000 THEN RAISE EXCEPTION 'TEST_REPLACEMENT_BALANCE'; END IF;
  RESET ROLE;
  IF (SELECT count(*) FROM agency.audit_events WHERE entity_id IN (f,r,rev,(SELECT id FROM agency.commission_receipts WHERE reference=prefix||'-replacement')))<>4 THEN RAISE EXCEPTION 'TEST_AUDIT_DUPLICATION'; END IF;
  RAISE EXCEPTION USING ERRCODE='Z0001',MESSAGE='EXPECTED_TEST_ROLLBACK';
 EXCEPTION WHEN SQLSTATE 'Z0001' THEN NULL; END;
END $test$;
