BEGIN;
CREATE TABLE housemix_reserve_program_provenance (
  tenant_id uuid NOT NULL,
  sequence bigint NOT NULL,
  device_id uuid NOT NULL,
  operator_subject text NOT NULL,
  operation_id uuid NOT NULL,
  created_at timestamptz NOT NULL,
  PRIMARY KEY (tenant_id, sequence),
  FOREIGN KEY (tenant_id, sequence)
    REFERENCES housemix_reserve_program_events (tenant_id, sequence) ON DELETE RESTRICT
);
COMMIT;
