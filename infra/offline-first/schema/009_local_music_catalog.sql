BEGIN;
ALTER TABLE housemix_local_music_curiosities ADD COLUMN version integer NOT NULL DEFAULT 1 CHECK(version>0);
CREATE TABLE housemix_local_music_catalog_edits (
  tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE RESTRICT,
  operation_id uuid NOT NULL,
  device_id uuid NOT NULL,
  operator_subject text NOT NULL,
  artist_key text NOT NULL,
  title_key text NOT NULL,
  expected_version integer NOT NULL,
  previous_text text,
  new_text text NOT NULL,
  result_version integer NOT NULL CHECK(result_version>0),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(tenant_id,operation_id),
  FOREIGN KEY(tenant_id,device_id) REFERENCES local_devices(tenant_id,id) ON DELETE RESTRICT
);
CREATE INDEX housemix_music_catalog_edits_track ON housemix_local_music_catalog_edits(tenant_id,artist_key,title_key,result_version);
COMMIT;
