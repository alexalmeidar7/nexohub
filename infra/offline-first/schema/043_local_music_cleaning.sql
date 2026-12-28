BEGIN;
-- Cleaning robot: what is not a song (vinhetas, openings, recorded programmes), one exact song per row. A song the
-- station released is never blocked by the robot again.
CREATE TABLE IF NOT EXISTS housemix_music_cleaning (
  tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE RESTRICT,
  artist_key text NOT NULL CHECK (char_length(artist_key) BETWEEN 1 AND 500),
  title_key text NOT NULL CHECK (char_length(title_key) BETWEEN 1 AND 500),
  artista text NOT NULL, musica text NOT NULL,
  verdict text NOT NULL CHECK (verdict IN ('bloqueada','duvida','liberada')),
  reason text NOT NULL DEFAULT '',
  decided boolean NOT NULL DEFAULT false,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id,artist_key,title_key)
);
CREATE TABLE IF NOT EXISTS housemix_music_cleaning_settings (
  tenant_id uuid PRIMARY KEY REFERENCES tenants(id) ON DELETE RESTRICT,
  enabled boolean NOT NULL DEFAULT true,
  scanned_at timestamptz
);
COMMIT;
