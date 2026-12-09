BEGIN;
CREATE TABLE housemix_local_programs (
  tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE RESTRICT,
  id uuid NOT NULL,
  version integer NOT NULL CHECK (version > 0),
  data jsonb NOT NULL CHECK (jsonb_typeof(data) = 'object'),
  PRIMARY KEY (tenant_id, id)
);
CREATE TABLE housemix_program_events (
  tenant_id uuid NOT NULL,
  sequence bigint NOT NULL CHECK (sequence > 0),
  id uuid NOT NULL DEFAULT gen_random_uuid() UNIQUE,
  program_id uuid NOT NULL,
  device_id uuid NOT NULL,
  operator_subject text NOT NULL,
  operation_id uuid NOT NULL,
  version integer NOT NULL CHECK (version > 0),
  data jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, sequence),
  UNIQUE (tenant_id, operation_id),
  FOREIGN KEY (tenant_id, program_id) REFERENCES housemix_local_programs(tenant_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (tenant_id, device_id) REFERENCES local_devices(tenant_id, id) ON DELETE RESTRICT
);
CREATE TABLE housemix_program_checkpoints (
  tenant_id uuid NOT NULL,
  device_id uuid NOT NULL,
  sequence bigint NOT NULL CHECK (sequence > 0),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, device_id),
  FOREIGN KEY (tenant_id, device_id) REFERENCES local_devices(tenant_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (tenant_id, sequence) REFERENCES housemix_program_events(tenant_id, sequence) ON DELETE RESTRICT
);
COMMIT;
