-- PostgreSQL 19 target. UNTESTED: apply only to a disposable Neon PG19 branch after review; never to production.
BEGIN;
CREATE SCHEMA agency;
REVOKE ALL ON SCHEMA agency FROM PUBLIC;
CREATE TABLE agency.owner_identity (
 singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton),
 issuer text NOT NULL CHECK (length(issuer)>0),
 subject text NOT NULL CHECK (length(subject)>0)
);
CREATE TABLE agency.companies (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 name text NOT NULL CHECK (length(btrim(name))>0),
 city text NOT NULL, uf text NOT NULL CHECK (uf ~ '^[A-Z]{2}$'),
 archived_at timestamptz, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE agency.drivers (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 name text NOT NULL CHECK (length(btrim(name))>0),
 availability text NOT NULL DEFAULT 'unavailable' CHECK (availability IN ('available','busy','unavailable')),
 archived_at timestamptz, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE agency.vehicles (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 driver_id uuid NOT NULL REFERENCES agency.drivers(id),
 kind text NOT NULL, capacity_kg integer NOT NULL CHECK (capacity_kg>0),
 UNIQUE(id,driver_id)
);
CREATE TABLE agency.loads (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 company_id uuid NOT NULL REFERENCES agency.companies(id),
 origin text NOT NULL, destination text NOT NULL, cargo text NOT NULL,
 weight_kg integer NOT NULL CHECK(weight_kg>0),
 vehicle_kind text NOT NULL, pickup_at timestamptz NOT NULL,
 delivery_due_at timestamptz CHECK(delivery_due_at>=pickup_at),
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE agency.freights (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 load_id uuid NOT NULL REFERENCES agency.loads(id),
 driver_id uuid REFERENCES agency.drivers(id),
 vehicle_id uuid,
 FOREIGN KEY(vehicle_id,driver_id) REFERENCES agency.vehicles(id,driver_id),
 CHECK(vehicle_id IS NULL OR driver_id IS NOT NULL),
 status text NOT NULL DEFAULT 'available' CHECK(status IN ('available','negotiating','confirmed','collecting','in_transit','delivered','closed','cancelled')),
 freight_cents bigint NOT NULL CHECK(freight_cents>=0),
 commission_cents bigint NOT NULL CHECK(commission_cents>=0),
 received_cents bigint NOT NULL DEFAULT 0 CHECK(received_cents BETWEEN 0 AND commission_cents),
 commission_payer text NOT NULL CHECK(commission_payer IN ('contractor','carrier','other')),
 CHECK(status NOT IN ('confirmed','collecting','in_transit','delivered','closed') OR (driver_id IS NOT NULL AND vehicle_id IS NOT NULL)),
 CHECK(status <> 'closed' OR received_cents=commission_cents),
 CHECK(status <> 'cancelled' OR received_cents=0),
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX freight_load_live ON agency.freights(load_id) WHERE status <> 'cancelled';
CREATE UNIQUE INDEX freight_driver_active ON agency.freights(driver_id) WHERE status IN ('confirmed','collecting','in_transit');
CREATE UNIQUE INDEX freight_vehicle_active ON agency.freights(vehicle_id) WHERE status IN ('confirmed','collecting','in_transit');
CREATE TABLE agency.audit_events (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 actor_subject text NOT NULL, entity_id uuid NOT NULL, event_type text NOT NULL,
 occurred_at timestamptz NOT NULL DEFAULT now()
);
DO $block$
DECLARE tbl text;
BEGIN
 FOREACH tbl IN ARRAY ARRAY['owner_identity','companies','drivers','vehicles','loads','freights','audit_events']
 LOOP
  EXECUTE format('ALTER TABLE agency.%I ENABLE ROW LEVEL SECURITY',tbl);
  EXECUTE format('ALTER TABLE agency.%I FORCE ROW LEVEL SECURITY',tbl);
  EXECUTE format('REVOKE ALL ON TABLE agency.%I FROM PUBLIC',tbl);
 END LOOP;
END $block$;
-- Deliberately no policies or runtime grants: default deny until authenticated transaction design is tested.
COMMIT;
