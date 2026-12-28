BEGIN;
-- Every press of a vMix Control button, with the points it gave to the presenters on air. The scoreboard of the month
-- and the reports of the earlier months come from here, the same in every computer of the station.
CREATE TABLE IF NOT EXISTS housemix_vmix_clicks (
  tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE RESTRICT,
  id uuid NOT NULL,
  created_at timestamptz NOT NULL,
  presenters text[] NOT NULL DEFAULT '{}',
  points numeric NOT NULL CHECK (points BETWEEN 0 AND 9999),
  data jsonb NOT NULL CHECK (jsonb_typeof(data)='object'),
  PRIMARY KEY (tenant_id,id)
);
CREATE INDEX IF NOT EXISTS housemix_vmix_clicks_time ON housemix_vmix_clicks(tenant_id,created_at DESC);
-- Own images of a song blocked by the robot, and the names whose accents could not be repaired alone.
ALTER TABLE housemix_music_cleaning ADD COLUMN IF NOT EXISTS cover_url text;
ALTER TABLE housemix_music_cleaning ADD COLUMN IF NOT EXISTS artist_url text;
COMMIT;
