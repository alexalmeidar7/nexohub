BEGIN;
-- Additive only. Journals every committed change of the fenced business
-- tables into sync_outbox so a returning former writer can apply exactly what
-- the successor changed. Existing rows and existing outbox semantics are kept:
-- journal entries use aggregate_type 'row:<table>' and are hidden from the
-- device change feed.
ALTER TABLE sync_outbox
  ADD COLUMN IF NOT EXISTS authority_epoch bigint,
  ADD COLUMN IF NOT EXISTS source_plan text CHECK (source_plan IS NULL OR source_plan IN ('A','B','C')),
  ADD COLUMN IF NOT EXISTS journal_seq bigint;
CREATE SEQUENCE IF NOT EXISTS housemix_row_journal_seq;
CREATE INDEX IF NOT EXISTS idx_sync_outbox_row_journal
  ON sync_outbox (tenant_id, source_plan, authority_epoch, journal_seq) WHERE journal_seq IS NOT NULL;

-- Rows applied on the returning node that need a human decision (deletions,
-- rows only the former writer has, media without content).
CREATE TABLE IF NOT EXISTS housemix_return_pending (
  tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE RESTRICT,
  table_name text NOT NULL,
  row_key jsonb NOT NULL,
  reason text NOT NULL CHECK (reason IN ('successor_deleted','former_only','media_content_required')),
  successor_epoch bigint NOT NULL,
  detail jsonb,
  recorded_at timestamptz NOT NULL DEFAULT now(),
  resolved_at timestamptz,
  PRIMARY KEY (tenant_id, table_name, row_key, reason)
);
-- One row per return: the divergence capture happens exactly once.
CREATE TABLE IF NOT EXISTS housemix_return_runs (
  tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE RESTRICT,
  successor_epoch bigint NOT NULL,
  divergent_entries integer NOT NULL CHECK (divergent_entries >= 0),
  captured_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, successor_epoch)
);
-- Writes the former node made after the fork point, preserved verbatim.
CREATE TABLE IF NOT EXISTS housemix_return_divergence (
  tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE RESTRICT,
  outbox_id uuid NOT NULL,
  authority_epoch bigint NOT NULL,
  table_name text NOT NULL,
  row_key jsonb NOT NULL,
  operation text NOT NULL,
  payload jsonb,
  current_row jsonb,
  successor_epoch bigint NOT NULL,
  recorded_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, outbox_id)
);

CREATE FUNCTION housemix_row_journal() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  station uuid; row_data jsonb; key_data jsonb; pk text[]; a record; origin uuid; seq bigint;
BEGIN
  IF current_setting('housemix.journal_suppress', true) = 'on' THEN RETURN NULL; END IF;
  IF TG_OP = 'DELETE' THEN row_data := to_jsonb(OLD); ELSE row_data := to_jsonb(NEW); END IF;
  station := (row_data->>'tenant_id')::uuid;
  SELECT plan, epoch INTO a FROM housemix_local_authority WHERE tenant_id = station;
  IF NOT FOUND THEN RETURN NULL; END IF;
  SELECT id INTO origin FROM local_devices WHERE tenant_id = station AND status = 'active'
    AND device_role = CASE WHEN a.plan = 'A' THEN 'primary_server' ELSE 'standby_server' END
    ORDER BY created_at, id LIMIT 1;
  IF origin IS NULL THEN RETURN NULL; END IF;
  SELECT array_agg(att.attname::text ORDER BY array_position(ix.indkey, att.attnum)) INTO pk
    FROM pg_index ix JOIN pg_attribute att ON att.attrelid = ix.indrelid AND att.attnum = ANY(ix.indkey)
    WHERE ix.indrelid = TG_RELID AND ix.indisprimary;
  SELECT jsonb_object_agg(k, row_data->k) INTO key_data FROM unnest(pk) AS k;
  IF TG_TABLE_NAME = 'housemix_station_media' AND TG_OP <> 'DELETE' THEN
    row_data := row_data - 'content' || jsonb_build_object('content_omitted', true);
  END IF;
  seq := nextval('housemix_row_journal_seq');
  INSERT INTO sync_outbox (tenant_id, origin_device_id, aggregate_type, aggregate_id, operation, payload,
    idempotency_key, authority_epoch, source_plan, journal_seq)
  VALUES (station, origin, 'row:' || TG_TABLE_NAME, key_data::text,
    CASE WHEN TG_OP = 'DELETE' THEN 'delete' ELSE 'upsert' END,
    CASE WHEN TG_OP = 'DELETE' THEN NULL ELSE row_data END,
    'row:' || a.plan || ':' || a.epoch || ':' || seq, a.epoch, a.plan, seq);
  RETURN NULL;
END $$;

DO $$
DECLARE name text;
BEGIN
  FOR name IN SELECT c.relname FROM pg_trigger t JOIN pg_class c ON c.oid = t.tgrelid
    WHERE t.tgname = 'housemix_authority_fence' AND c.relname <> 'sync_outbox'
      AND c.relnamespace = 'public'::regnamespace ORDER BY 1
  LOOP
    EXECUTE format('CREATE TRIGGER housemix_row_journal AFTER INSERT OR UPDATE OR DELETE ON %I FOR EACH ROW EXECUTE FUNCTION housemix_row_journal()', name);
  END LOOP;
END $$;
COMMIT;
