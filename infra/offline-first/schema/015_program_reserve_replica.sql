BEGIN;
CREATE TABLE housemix_reserve_program_events (
  tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE RESTRICT,
  sequence bigint NOT NULL CHECK (sequence > 0),
  id uuid NOT NULL,
  program_id uuid NOT NULL,
  version integer NOT NULL CHECK (version > 0),
  data jsonb NOT NULL CHECK (jsonb_typeof(data) = 'object'),
  PRIMARY KEY (tenant_id, sequence),
  UNIQUE (tenant_id, id),
  UNIQUE (tenant_id, program_id, version)
);

CREATE VIEW housemix_reserve_programs WITH (security_invoker = true) AS
SELECT DISTINCT ON (tenant_id, program_id) tenant_id, program_id AS id, version, data
FROM housemix_reserve_program_events
ORDER BY tenant_id, program_id, version DESC;
COMMIT;
