BEGIN;
-- The operational commercial catalogue is station scoped, with immutable
-- revisions and source archives. Removing an item is a new inactive revision.
CREATE TABLE housemix_commercial_records (
  tenant_id uuid NOT NULL REFERENCES housemix_station_imports(tenant_id) ON DELETE RESTRICT,
  domain text NOT NULL CHECK (domain IN ('citations','promotions')),
  id uuid NOT NULL,
  version integer NOT NULL CHECK (version > 0),
  inactive boolean NOT NULL DEFAULT false,
  data jsonb NOT NULL CHECK (jsonb_typeof(data) = 'object'),
  PRIMARY KEY (tenant_id, domain, id)
);
CREATE TABLE housemix_commercial_revisions (
  tenant_id uuid NOT NULL,
  domain text NOT NULL,
  id uuid NOT NULL,
  version integer NOT NULL CHECK (version > 0),
  sequence bigint NOT NULL CHECK (sequence > 0),
  operation_id uuid NOT NULL,
  device_id uuid NOT NULL,
  operator_subject text NOT NULL,
  inactive boolean NOT NULL,
  data jsonb NOT NULL CHECK (jsonb_typeof(data) = 'object'),
  request jsonb NOT NULL CHECK (jsonb_typeof(request) = 'object'),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, domain, id, version),
  UNIQUE (tenant_id, sequence),
  UNIQUE (tenant_id, operation_id),
  FOREIGN KEY (tenant_id, domain, id) REFERENCES housemix_commercial_records(tenant_id, domain, id) ON DELETE RESTRICT,
  FOREIGN KEY (tenant_id, device_id) REFERENCES local_devices(tenant_id, id) ON DELETE RESTRICT
);
CREATE TABLE housemix_commercial_sources (
  tenant_id uuid NOT NULL,
  domain text NOT NULL,
  id uuid NOT NULL,
  digest text NOT NULL CHECK (digest ~ '^[a-f0-9]{64}$'),
  source_record jsonb NOT NULL CHECK (jsonb_typeof(source_record) = 'object'),
  applied_version integer CHECK (applied_version > 0),
  imported_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, domain, id, digest),
  FOREIGN KEY (tenant_id, domain, id) REFERENCES housemix_commercial_records(tenant_id, domain, id) ON DELETE RESTRICT,
  FOREIGN KEY (tenant_id, domain, id, applied_version) REFERENCES housemix_commercial_revisions(tenant_id, domain, id, version) ON DELETE RESTRICT
);
CREATE TABLE housemix_commercial_imports (
  tenant_id uuid NOT NULL REFERENCES housemix_station_imports(tenant_id) ON DELETE RESTRICT,
  domain text NOT NULL CHECK (domain IN ('citations','promotions')),
  source_count integer NOT NULL CHECK (source_count >= 0),
  source_digest text NOT NULL CHECK (source_digest ~ '^[a-f0-9]{64}$'),
  imported_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, domain)
);
CREATE TABLE housemix_commercial_checkpoints (
  tenant_id uuid NOT NULL,
  device_id uuid NOT NULL,
  sequence bigint NOT NULL,
  PRIMARY KEY (tenant_id, device_id),
  FOREIGN KEY (tenant_id, device_id) REFERENCES local_devices(tenant_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (tenant_id, sequence) REFERENCES housemix_commercial_revisions(tenant_id, sequence) ON DELETE RESTRICT
);
DO $$
DECLARE name text;
BEGIN
  FOREACH name IN ARRAY ARRAY['housemix_commercial_records','housemix_commercial_revisions','housemix_commercial_sources','housemix_commercial_imports'] LOOP
    EXECUTE format('CREATE TRIGGER housemix_authority_fence BEFORE INSERT OR UPDATE OR DELETE ON %I FOR EACH ROW EXECUTE FUNCTION housemix_fence_business_write()',name);
  END LOOP;
END $$;
COMMIT;
