BEGIN;
-- Additive only. Records each automatic takeover (B assumes after a paired
-- workstation attests that A is unreachable on the station LAN) and marks a
-- former writer that has seen a newer epoch. No existing row is changed.
ALTER TABLE housemix_local_authority
  ADD COLUMN IF NOT EXISTS superseded_by_epoch bigint CHECK (superseded_by_epoch IS NULL OR superseded_by_epoch > epoch);

CREATE TABLE IF NOT EXISTS housemix_authority_takeovers (
  tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE RESTRICT,
  from_epoch bigint NOT NULL CHECK (from_epoch > 0),
  to_epoch bigint NOT NULL CHECK (to_epoch = from_epoch + 1),
  from_plan text NOT NULL CHECK (from_plan IN ('A','B','C')),
  to_plan text NOT NULL CHECK (to_plan IN ('A','B','C') AND to_plan <> from_plan),
  workstation_id uuid NOT NULL,
  attestation jsonb NOT NULL,
  fork_point jsonb NOT NULL,
  proof jsonb NOT NULL,
  recorded_role text NOT NULL CHECK (recorded_role IN ('successor','superseded')),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, from_epoch),
  FOREIGN KEY (tenant_id, workstation_id) REFERENCES local_devices(tenant_id, id) ON DELETE RESTRICT
);
COMMIT;
