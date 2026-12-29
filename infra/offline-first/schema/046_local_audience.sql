BEGIN;
-- Listeners (audio) and viewers (video) read from the streaming servers every 15 minutes, for the reports.
CREATE TABLE IF NOT EXISTS housemix_audience_samples (
  tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE RESTRICT,
  slot timestamptz NOT NULL,
  collected_at timestamptz NOT NULL,
  program text NOT NULL,
  audio integer CHECK (audio BETWEEN 0 AND 10000000),
  video integer CHECK (video BETWEEN 0 AND 10000000),
  CHECK (audio IS NOT NULL OR video IS NOT NULL),
  PRIMARY KEY (tenant_id,slot)
);
CREATE INDEX IF NOT EXISTS housemix_audience_samples_time ON housemix_audience_samples(tenant_id,collected_at DESC);
COMMIT;
