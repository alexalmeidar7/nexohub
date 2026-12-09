BEGIN;
CREATE TABLE housemix_local_music_state (
  tenant_id uuid PRIMARY KEY REFERENCES tenants(id) ON DELETE RESTRICT,
  sequence bigint NOT NULL CHECK (sequence > 0),
  data jsonb NOT NULL CHECK (jsonb_typeof(data) = 'object')
);
CREATE TABLE housemix_local_music_plays (
  tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE RESTRICT,
  start_ms bigint NOT NULL CHECK (start_ms BETWEEN 946684800000 AND 4102444800000),
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  artista text NOT NULL, musica text NOT NULL,
  duration_seconds integer NOT NULL CHECK (duration_seconds BETWEEN 0 AND 86400),
  PRIMARY KEY (tenant_id,start_ms), UNIQUE (tenant_id,id)
);
CREATE TABLE housemix_local_music_events (
  tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE RESTRICT,
  sequence bigint NOT NULL CHECK (sequence > 0),
  id uuid NOT NULL DEFAULT gen_random_uuid() UNIQUE,
  device_id uuid NOT NULL, operation_id uuid NOT NULL,
  request jsonb NOT NULL, data jsonb NOT NULL CHECK (jsonb_typeof(data) = 'object'),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id,sequence), UNIQUE (tenant_id,operation_id),
  FOREIGN KEY (tenant_id,device_id) REFERENCES local_devices(tenant_id,id) ON DELETE RESTRICT
);
CREATE TABLE housemix_local_music_checkpoints (
  tenant_id uuid NOT NULL, device_id uuid NOT NULL, sequence bigint NOT NULL,
  PRIMARY KEY (tenant_id,device_id),
  FOREIGN KEY (tenant_id,device_id) REFERENCES local_devices(tenant_id,id) ON DELETE RESTRICT,
  FOREIGN KEY (tenant_id,sequence) REFERENCES housemix_local_music_events(tenant_id,sequence) ON DELETE RESTRICT
);
CREATE TABLE housemix_local_music_blocked (
  tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE RESTRICT,
  term text NOT NULL CHECK (length(term) BETWEEN 1 AND 500), PRIMARY KEY (tenant_id,term)
);
CREATE TABLE housemix_local_music_curiosities (
  tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE RESTRICT,
  artist_key text NOT NULL, title_key text NOT NULL,
  curiosity text NOT NULL CHECK (length(curiosity) BETWEEN 1 AND 16000),
  PRIMARY KEY (tenant_id,artist_key,title_key)
);
COMMIT;
