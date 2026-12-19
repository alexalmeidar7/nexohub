BEGIN;
ALTER TABLE housemix_interaction_activities ADD COLUMN media jsonb,
  ADD CONSTRAINT housemix_interaction_media_valid CHECK (media IS NULL OR jsonb_typeof(media)='object');
COMMIT;
