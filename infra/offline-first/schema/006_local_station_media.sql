BEGIN;
CREATE TABLE housemix_station_media (
  tenant_id uuid NOT NULL REFERENCES housemix_station_imports(tenant_id) ON DELETE RESTRICT,
  sha256 text NOT NULL CHECK (sha256 ~ '^[0-9a-f]{64}$'),
  mime text NOT NULL CHECK (mime IN ('image/png','image/jpeg','image/webp','image/gif','image/avif')),
  content bytea NOT NULL CHECK (octet_length(content) BETWEEN 1 AND 25165824),
  CHECK (sha256 = encode(sha256(content), 'hex')),
  PRIMARY KEY (tenant_id, sha256)
);
ALTER TABLE housemix_imported_presenters ADD COLUMN display_record jsonb;
COMMIT;
