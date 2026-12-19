-- Local PostgreSQL only. Signed administrative changes are append-only.
BEGIN;
CREATE TABLE IF NOT EXISTS housemix_access_log (
  tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE RESTRICT,
  revision bigint NOT NULL CHECK (revision > 0),
  digest text NOT NULL CHECK (digest ~ '^[0-9a-f]{64}$'),
  event_kind text NOT NULL,
  applied_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id,revision),
  UNIQUE(tenant_id,digest)
);
CREATE TABLE IF NOT EXISTS housemix_access_policy (
  tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE RESTRICT,
  user_subject text NOT NULL,
  modules text[] NOT NULL,
  valid_until timestamptz,
  enabled boolean NOT NULL,
  revision bigint NOT NULL,
  PRIMARY KEY (tenant_id,user_subject),
  FOREIGN KEY (tenant_id,revision) REFERENCES housemix_access_log(tenant_id,revision) ON DELETE RESTRICT
);
COMMIT;
