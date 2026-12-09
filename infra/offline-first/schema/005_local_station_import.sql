BEGIN;
CREATE TABLE housemix_station_imports (
  tenant_id uuid PRIMARY KEY REFERENCES tenants(id) ON DELETE RESTRICT,
  source_station_id uuid NOT NULL UNIQUE,
  source_owner_id uuid NOT NULL UNIQUE,
  source_digest text NOT NULL CHECK (source_digest ~ '^[0-9a-f]{64}$'),
  imported_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE housemix_imported_presenters (
  tenant_id uuid NOT NULL REFERENCES housemix_station_imports(tenant_id) ON DELETE RESTRICT,
  id uuid NOT NULL,
  source_record jsonb NOT NULL CHECK (jsonb_typeof(source_record) = 'object'),
  PRIMARY KEY (tenant_id, id)
);
CREATE TABLE housemix_imported_program_sources (
  tenant_id uuid NOT NULL REFERENCES housemix_station_imports(tenant_id) ON DELETE RESTRICT,
  id uuid NOT NULL,
  source_record jsonb NOT NULL CHECK (jsonb_typeof(source_record) = 'object'),
  PRIMARY KEY (tenant_id, id),
  FOREIGN KEY (tenant_id, id) REFERENCES housemix_local_programs(tenant_id, id) ON DELETE RESTRICT
);
COMMIT;
