BEGIN;
-- An unprovisioned database keeps legacy behavior. A provisioned station has
-- one durable authority row. Freeze waits for every in-flight fenced write.
CREATE TABLE housemix_local_authority (
  tenant_id uuid PRIMARY KEY REFERENCES tenants(id) ON DELETE RESTRICT,
  plan text NOT NULL CHECK (plan IN ('A','B','C')),
  epoch bigint NOT NULL CHECK (epoch > 0),
  frozen boolean NOT NULL DEFAULT false,
  target_plan text CHECK (target_plan IN ('A','B','C')),
  CHECK ((frozen AND target_plan IS NOT NULL AND target_plan<>plan) OR (NOT frozen AND target_plan IS NULL))
);
CREATE FUNCTION housemix_fence_business_write() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE station uuid; stopped boolean;
BEGIN
  IF TG_OP='DELETE' THEN station:=OLD.tenant_id; ELSE station:=NEW.tenant_id; END IF;
  IF TG_OP='UPDATE' AND NEW.tenant_id<>OLD.tenant_id THEN RAISE EXCEPTION 'station_change_forbidden'; END IF;
  SELECT frozen INTO stopped FROM housemix_local_authority WHERE tenant_id=station FOR SHARE;
  IF stopped THEN RAISE EXCEPTION 'station_authority_frozen' USING ERRCODE='55000'; END IF;
  IF TG_OP='DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END $$;
DO $$
DECLARE name text;
BEGIN
  FOREACH name IN ARRAY ARRAY[
    'housemix_local_programs','housemix_program_events','housemix_station_imports',
    'housemix_imported_presenters','housemix_imported_program_sources','housemix_station_media',
    'housemix_local_music_state','housemix_local_music_plays','housemix_local_music_events',
    'housemix_local_music_blocked','housemix_local_music_curiosities','housemix_music_imports',
    'housemix_music_source_rows','housemix_local_music_legacy_plays','housemix_local_music_catalog_edits',
    'housemix_local_music_blocked_edits','sync_outbox'
  ] LOOP
    EXECUTE format('CREATE TRIGGER housemix_authority_fence BEFORE INSERT OR UPDATE OR DELETE ON %I FOR EACH ROW EXECUTE FUNCTION housemix_fence_business_write()',name);
  END LOOP;
END $$;
COMMIT;
