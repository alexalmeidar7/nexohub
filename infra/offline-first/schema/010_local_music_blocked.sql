BEGIN;
ALTER TABLE housemix_local_music_blocked ADD COLUMN active boolean NOT NULL DEFAULT true;
ALTER TABLE housemix_local_music_blocked ADD COLUMN version integer NOT NULL DEFAULT 1 CHECK(version>0);
CREATE TABLE housemix_local_music_blocked_edits (
  tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE RESTRICT,
  operation_id uuid NOT NULL,
  device_id uuid NOT NULL,
  operator_subject text NOT NULL,
  term text NOT NULL,
  expected_version integer NOT NULL,
  previous_active boolean,
  active boolean NOT NULL,
  result_version integer NOT NULL CHECK(result_version>0),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(tenant_id,operation_id),
  FOREIGN KEY(tenant_id,device_id) REFERENCES local_devices(tenant_id,id) ON DELETE RESTRICT
);
COMMIT;
