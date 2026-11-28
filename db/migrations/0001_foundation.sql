-- Run once on an isolated database, as a dedicated migration owner.
-- No credentials, no production operations. Runtime privileges intentionally absent.
BEGIN;
CREATE SCHEMA agency;
REVOKE ALL ON SCHEMA agency FROM PUBLIC;
CREATE TABLE agency.owner_identity (
 singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton),
 auth_subject text NOT NULL UNIQUE CHECK (length(btrim(auth_subject)) > 0)
);
CREATE TABLE agency.companies (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 name text NOT NULL CHECK (length(btrim(name)) > 0),
 city text NOT NULL, uf text NOT NULL CHECK (uf ~ '^[A-Z]{2}$'),
 active boolean NOT NULL DEFAULT true,
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE agency.drivers (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 name text NOT NULL CHECK (length(btrim(name)) > 0),
 available boolean NOT NULL DEFAULT false,
 documents_checked_at timestamptz,
 active boolean NOT NULL DEFAULT true
);
CREATE TABLE agency.vehicles (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 driver_id uuid NOT NULL REFERENCES agency.drivers(id),
 plate text NOT NULL UNIQUE CHECK (plate ~ '^[A-Z]{3}[0-9][A-Z0-9][0-9]{2}$'),
 vehicle_type text NOT NULL,
 capacity_kg integer NOT NULL CHECK (capacity_kg > 0),
 documents_checked_at timestamptz,
 active boolean NOT NULL DEFAULT true,
 UNIQUE(id,driver_id)
);
CREATE TABLE agency.loads (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 company_id uuid NOT NULL REFERENCES agency.companies(id),
 origin text NOT NULL, destination text NOT NULL,
 cargo text NOT NULL, vehicle_type text NOT NULL,
 weight_kg integer NOT NULL CHECK (weight_kg > 0),
 pickup_at timestamptz NOT NULL, delivery_due_at timestamptz,
 CHECK (delivery_due_at IS NULL OR delivery_due_at >= pickup_at)
);
CREATE TABLE agency.freights (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 load_id uuid NOT NULL REFERENCES agency.loads(id),
 driver_id uuid NOT NULL REFERENCES agency.drivers(id),
 vehicle_id uuid NOT NULL,
 freight_cents bigint NOT NULL CHECK (freight_cents >= 0),
 commission_cents bigint NOT NULL CHECK (commission_cents >= 0),
 commission_payer text NOT NULL CHECK (commission_payer IN ('contratante','transportador','outro')),
 status text NOT NULL DEFAULT 'confirmado' CHECK (status IN ('confirmado','coleta','transito','entregue','encerrado','cancelado')),
 confirmed_at timestamptz NOT NULL DEFAULT now(),
 documents_checked_at timestamptz NOT NULL,
 FOREIGN KEY (vehicle_id,driver_id) REFERENCES agency.vehicles(id,driver_id)
);
CREATE UNIQUE INDEX one_active_freight_per_load ON agency.freights(load_id) WHERE status <> 'cancelado';
CREATE UNIQUE INDEX one_active_freight_per_driver ON agency.freights(driver_id) WHERE status IN ('confirmado','coleta','transito');
CREATE UNIQUE INDEX one_active_freight_per_vehicle ON agency.freights(vehicle_id) WHERE status IN ('confirmado','coleta','transito');
CREATE TABLE agency.commission_receipts (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 freight_id uuid NOT NULL REFERENCES agency.freights(id),
 amount_cents bigint NOT NULL CHECK (amount_cents > 0),
 received_at timestamptz NOT NULL,
 reference text NOT NULL UNIQUE CHECK (length(btrim(reference)) > 0)
);
CREATE TABLE agency.audit_events (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 action text NOT NULL,
 entity_id uuid,
 occurred_at timestamptz NOT NULL DEFAULT now()
);
-- Deny all non-owner access until narrowly scoped runtime policies and grants
-- are added in a separately reviewed migration. FORCE protects even table owner.
DO $$
DECLARE t text;
BEGIN
 FOR t IN SELECT tablename FROM pg_tables WHERE schemaname='agency' LOOP
  EXECUTE format('ALTER TABLE agency.%I ENABLE ROW LEVEL SECURITY',t);
  EXECUTE format('ALTER TABLE agency.%I FORCE ROW LEVEL SECURITY',t);
  EXECUTE format('REVOKE ALL ON TABLE agency.%I FROM PUBLIC',t);
 END LOOP;
END $$;
REVOKE ALL ON ALL SEQUENCES IN SCHEMA agency FROM PUBLIC;
COMMIT;
