BEGIN;
-- House Mix Online: the owner turns it on in the station; when each device was used from outside for the last time.
ALTER TABLE housemix_local_music_master ADD COLUMN IF NOT EXISTS online_enabled boolean NOT NULL DEFAULT false;
ALTER TABLE housemix_device_access ADD COLUMN IF NOT EXISTS last_seen_at timestamptz;
COMMIT;
