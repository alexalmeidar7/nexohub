BEGIN;
CREATE TABLE housemix_local_scripts (
  tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE RESTRICT,
  id uuid NOT NULL,
  version integer NOT NULL CHECK (version > 0),
  PRIMARY KEY (tenant_id, id)
);

CREATE TABLE housemix_local_script_revisions (
  tenant_id uuid NOT NULL,
  script_id uuid NOT NULL,
  version integer NOT NULL CHECK (version > 0),
  operation_id uuid NOT NULL,
  sequence bigint NOT NULL CHECK (sequence > 0),
  device_id uuid NOT NULL,
  operator_subject text NOT NULL,
  data jsonb NOT NULL CHECK (jsonb_typeof(data) = 'object'),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, script_id, version),
  UNIQUE (tenant_id, sequence),
  UNIQUE (tenant_id, operation_id),
  FOREIGN KEY (tenant_id, script_id) REFERENCES housemix_local_scripts(tenant_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (tenant_id, device_id) REFERENCES local_devices(tenant_id, id) ON DELETE RESTRICT
);

CREATE TABLE housemix_local_script_checkpoints (
  tenant_id uuid NOT NULL,
  device_id uuid NOT NULL,
  sequence bigint NOT NULL,
  PRIMARY KEY (tenant_id, device_id),
  FOREIGN KEY (tenant_id, device_id) REFERENCES local_devices(tenant_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (tenant_id, sequence) REFERENCES housemix_local_script_revisions(tenant_id, sequence) ON DELETE RESTRICT
);

CREATE TABLE housemix_local_script_sources (
  tenant_id uuid NOT NULL,
  script_id uuid NOT NULL,
  digest text NOT NULL CHECK (digest ~ '^[a-f0-9]{64}$'),
  applied_version integer,
  source_record jsonb NOT NULL CHECK (jsonb_typeof(source_record) = 'object'),
  media_references jsonb NOT NULL DEFAULT '[]' CHECK (jsonb_typeof(media_references) = 'array'),
  imported_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, script_id, digest),
  UNIQUE (tenant_id, script_id, applied_version),
  FOREIGN KEY (tenant_id, script_id) REFERENCES housemix_local_scripts(tenant_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (tenant_id, script_id, applied_version)
    REFERENCES housemix_local_script_revisions(tenant_id, script_id, version) ON DELETE RESTRICT
);

CREATE TRIGGER housemix_authority_fence BEFORE INSERT OR UPDATE
ON housemix_local_scripts FOR EACH ROW EXECUTE FUNCTION housemix_fence_business_write();
CREATE TRIGGER housemix_authority_fence BEFORE INSERT OR UPDATE
ON housemix_local_script_revisions FOR EACH ROW EXECUTE FUNCTION housemix_fence_business_write();
CREATE TRIGGER housemix_authority_fence BEFORE INSERT OR UPDATE
ON housemix_local_script_sources FOR EACH ROW EXECUTE FUNCTION housemix_fence_business_write();
COMMIT;
