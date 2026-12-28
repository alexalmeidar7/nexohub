BEGIN;
-- Team access (one ready account per function, with a short key) and the devices tied to one account: the
-- computers linked with a key and, when the online House Mix is turned on, each device the owner authorizes.
CREATE TABLE IF NOT EXISTS housemix_team_access (
  tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE RESTRICT,
  profile text NOT NULL CHECK (profile IN ('locutor','recepcao','producao','comercial','opec')),
  access_key text NOT NULL CHECK (access_key ~ '^[2-9A-HJ-NP-Z]{8}$'),
  salt text NOT NULL CHECK (salt ~ '^[0-9a-f]{32}$'),
  modules text[] NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id,profile)
);
CREATE TABLE IF NOT EXISTS housemix_device_access (
  tenant_id uuid NOT NULL, device_id uuid NOT NULL,
  kind text NOT NULL CHECK (kind IN ('team','online')),
  user_subject text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id,device_id),
  FOREIGN KEY (tenant_id,device_id) REFERENCES local_devices(tenant_id,id) ON DELETE RESTRICT
);
COMMIT;
