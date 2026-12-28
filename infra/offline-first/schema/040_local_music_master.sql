BEGIN;
-- Songs written in different ways share one curiosity; the master table (Hostinger) exchanges texts with every
-- station; blocked songs keep their own cover and artist images. Additive and idempotent; also applied by the local
-- API at start (api/schema-upgrades.mjs).
ALTER TABLE housemix_local_music_blocked ADD COLUMN IF NOT EXISTS cover_url text, ADD COLUMN IF NOT EXISTS artist_url text;
CREATE TABLE IF NOT EXISTS housemix_local_music_texts (
  tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE RESTRICT,
  match_key text NOT NULL CHECK (length(match_key) BETWEEN 3 AND 1100),
  curiosity text NOT NULL CHECK (length(curiosity) BETWEEN 1 AND 16000),
  from_master boolean NOT NULL DEFAULT false,
  PRIMARY KEY (tenant_id,match_key)
);
CREATE TABLE IF NOT EXISTS housemix_local_music_sent (
  tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE RESTRICT,
  match_key text NOT NULL, with_text boolean NOT NULL,
  PRIMARY KEY (tenant_id,match_key)
);
CREATE TABLE IF NOT EXISTS housemix_local_music_master (
  tenant_id uuid PRIMARY KEY REFERENCES tenants(id) ON DELETE RESTRICT,
  secret text NOT NULL CHECK (length(secret) BETWEEN 40 AND 128),
  status text NOT NULL DEFAULT 'new', cursor bigint NOT NULL DEFAULT 0,
  counted_on date, page_hash text, images jsonb NOT NULL DEFAULT '{}'::jsonb, checked_at timestamptz,
  default_cover text, default_artist text
);
COMMIT;
