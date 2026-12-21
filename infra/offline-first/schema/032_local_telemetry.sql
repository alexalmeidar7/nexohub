BEGIN;
-- Additive and idempotent: the local API applies the same statements at start
-- (api/telemetry.mjs) so stations provisioned before 032 also receive them.
CREATE TABLE IF NOT EXISTS housemix_device_presence (
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE RESTRICT,
  device_key TEXT NOT NULL CHECK (length(device_key) BETWEEN 1 AND 128),
  kind TEXT NOT NULL CHECK (kind IN ('principal','secundario','vmix','app_tv','player','plano_b','outro')),
  label TEXT NOT NULL DEFAULT '' CHECK (length(label) <= 120),
  reading TEXT NOT NULL DEFAULT '' CHECK (length(reading) <= 200),
  first_seen_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_seen_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, device_key)
);
CREATE TABLE IF NOT EXISTS housemix_usage_daily (
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE RESTRICT,
  day DATE NOT NULL,
  device_key TEXT NOT NULL CHECK (length(device_key) BETWEEN 1 AND 128),
  destination TEXT NOT NULL CHECK (destination IN ('principal','secundario','vmix','app_tv','player','plano_b','outro')),
  reads BIGINT NOT NULL DEFAULT 0 CHECK (reads >= 0),
  bytes BIGINT NOT NULL DEFAULT 0 CHECK (bytes >= 0),
  errors BIGINT NOT NULL DEFAULT 0 CHECK (errors >= 0),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, day, device_key, destination)
);
CREATE TABLE IF NOT EXISTS housemix_error_log (
  id UUID PRIMARY KEY,
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE RESTRICT,
  occurred_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  name TEXT NOT NULL CHECK (length(name) BETWEEN 1 AND 200),
  module TEXT NOT NULL CHECK (length(module) BETWEEN 1 AND 60),
  device_key TEXT NOT NULL DEFAULT '' CHECK (length(device_key) <= 128),
  detail TEXT NOT NULL DEFAULT '' CHECK (length(detail) <= 2000),
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open','resolved')),
  resolved_at TIMESTAMPTZ,
  delivery TEXT NOT NULL DEFAULT 'pending' CHECK (delivery IN ('pending','sent')),
  delivered_at TIMESTAMPTZ,
  delivery_attempts INTEGER NOT NULL DEFAULT 0 CHECK (delivery_attempts >= 0),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK ((status = 'resolved') = (resolved_at IS NOT NULL)),
  CHECK ((delivery = 'sent') = (delivered_at IS NOT NULL))
);
CREATE INDEX IF NOT EXISTS housemix_error_log_month ON housemix_error_log (tenant_id, occurred_at DESC);
CREATE INDEX IF NOT EXISTS housemix_error_log_pending ON housemix_error_log (tenant_id, occurred_at) WHERE delivery = 'pending';
COMMIT;
