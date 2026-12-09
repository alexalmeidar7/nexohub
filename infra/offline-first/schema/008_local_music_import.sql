BEGIN;
CREATE TABLE housemix_music_imports (
  tenant_id uuid PRIMARY KEY REFERENCES tenants(id) ON DELETE RESTRICT,
  source_station_id uuid NOT NULL UNIQUE,
  source_owner_id uuid NOT NULL UNIQUE,
  source_digest text NOT NULL CHECK (source_digest ~ '^[0-9a-f]{64}$'),
  counts jsonb NOT NULL,
  imported_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE housemix_music_source_rows (
  tenant_id uuid NOT NULL REFERENCES housemix_music_imports(tenant_id) ON DELETE RESTRICT,
  kind text NOT NULL CHECK (kind IN ('history','curiosity','blocked','shared_catalog','settings')),
  id uuid NOT NULL,
  record jsonb NOT NULL CHECK (jsonb_typeof(record)='object'),
  PRIMARY KEY (tenant_id,kind,id)
);
CREATE TABLE housemix_local_music_legacy_plays (
  tenant_id uuid NOT NULL REFERENCES housemix_music_imports(tenant_id) ON DELETE RESTRICT,
  id uuid NOT NULL,
  observed_ms bigint NOT NULL,
  artista text NOT NULL, musica text NOT NULL,
  PRIMARY KEY (tenant_id,id)
);
CREATE INDEX housemix_music_legacy_order ON housemix_local_music_legacy_plays(tenant_id,observed_ms DESC,id DESC);
COMMIT;
