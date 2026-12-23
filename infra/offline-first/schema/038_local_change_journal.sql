-- Records every change made in this local database, row by row, so it can be sent to the cloud later.
-- Additive only: one new table, one function, one AFTER trigger per business table. Nothing existing
-- is altered or removed. The station copy (activation import) turns the journal off for its own
-- transaction (housemix.journal = off): only changes made after the copy are recorded.
-- Secrets (password verifier, device key hash) and media bytes are never copied into the journal;
-- the media row keeps its sha256, the bytes stay in housemix_station_media.
BEGIN;

CREATE TABLE IF NOT EXISTS housemix_local_change_journal (
  id BIGSERIAL PRIMARY KEY,
  tenant_id UUID,
  table_name TEXT NOT NULL,
  operation TEXT NOT NULL CHECK (operation IN ('INSERT', 'UPDATE', 'DELETE')),
  local_mode BOOLEAN NOT NULL,
  old_row JSONB,
  new_row JSONB,
  changed_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
  transaction_id BIGINT NOT NULL DEFAULT txid_current(),
  sent_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS housemix_local_change_journal_pending_idx
  ON housemix_local_change_journal (tenant_id, id) WHERE sent_at IS NULL;

CREATE OR REPLACE FUNCTION housemix_journal_change() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  before_row JSONB;
  after_row JSONB;
  tenant TEXT;
BEGIN
  IF current_setting('housemix.journal', true) = 'off' THEN
    RETURN NULL;
  END IF;
  IF TG_OP <> 'INSERT' THEN
    before_row := to_jsonb(OLD) - 'content' - 'password_verifier' - 'device_key_hash';
  END IF;
  IF TG_OP <> 'DELETE' THEN
    after_row := to_jsonb(NEW) - 'content' - 'password_verifier' - 'device_key_hash';
  END IF;
  IF TG_OP = 'UPDATE' AND before_row = after_row THEN
    RETURN NULL;
  END IF;
  tenant := coalesce(after_row, before_row) ->> 'tenant_id';
  INSERT INTO housemix_local_change_journal (tenant_id, table_name, operation, local_mode, old_row, new_row)
  VALUES (
    CASE WHEN tenant ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN tenant::uuid END,
    TG_TABLE_NAME, TG_OP,
    EXISTS (SELECT 1 FROM housemix_local_authority a WHERE a.plan = 'A' AND NOT a.frozen),
    before_row, after_row);
  RETURN NULL;
END $$;

-- Every business table of the public schema; not the journal itself nor the API's own heartbeat rows.
DO $$
DECLARE
  item TEXT;
BEGIN
  FOR item IN
    SELECT c.relname FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public' AND c.relkind = 'r'
      AND c.relname NOT IN ('housemix_local_change_journal', 'housemix_device_presence',
                            'housemix_usage_daily', 'housemix_schema_upgrades')
  LOOP
    EXECUTE format('CREATE OR REPLACE TRIGGER housemix_local_change_journal_row AFTER INSERT OR UPDATE OR DELETE ON %I FOR EACH ROW EXECUTE FUNCTION housemix_journal_change()', item);
  END LOOP;
END $$;

COMMIT;
