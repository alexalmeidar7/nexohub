// Additive schema upgrades applied by the local API at start. The provisioner
// runs the migrations only when it creates a station, so a station activated
// with an older HMD would otherwise never receive them. Each entry is the body
// of schema/<name>.sql (checked by the test), runs once, under an advisory lock.
// `present` tells whether the migration file itself was already applied (by the
// provisioner or by hand): the newest present one and all before it are then
// recorded without running again, so an older body never undoes a newer one.
// From 036 on, a module extends the domain check with a union (housemix_commercial_*_domain_ext_check)
// instead of replacing it by name, so independent modules apply in any order. That check
// already contains everything the numbered ones before it allow.
const constraint = name => `SELECT EXISTS (SELECT 1 FROM pg_constraint WHERE conname IN ('${name}','housemix_commercial_records_domain_ext_check')) AS present`;
const domainsPresent = (...domains) => `SELECT coalesce(bool_and(pg_get_constraintdef(oid) LIKE ALL (ARRAY[${domains.map(d => `'%''${d}''%'`).join(",")}])),false) AS present FROM pg_constraint WHERE conname='housemix_commercial_records_domain_ext_check'`;
export const SCHEMA_UPGRADES = [
  {name: "033_local_vmix", present: constraint("housemix_commercial_records_domain_v12_check"), sql: `
ALTER TABLE housemix_commercial_records DROP CONSTRAINT IF EXISTS housemix_commercial_records_domain_v11_check,
  DROP CONSTRAINT IF EXISTS housemix_commercial_records_domain_v12_check,
  ADD CONSTRAINT housemix_commercial_records_domain_v12_check CHECK (domain IN
    ('citations','promotions','campaigns','ads-categories','presenters','agenda','blitz','clients','blitz-history','promo-screen','broadcast','studio-web','studio-images','teleprompters','poll-history','battle-history','quiz-history','vmix-connections','vmix-buttons','vmix-presets'));
ALTER TABLE housemix_commercial_imports DROP CONSTRAINT IF EXISTS housemix_commercial_imports_domain_v10_check,
  DROP CONSTRAINT IF EXISTS housemix_commercial_imports_domain_v11_check,
  ADD CONSTRAINT housemix_commercial_imports_domain_v11_check CHECK (domain IN
    ('citations','promotions','campaigns','ads-categories','agenda','blitz','clients','blitz-history','promo-screen','broadcast','studio-web','studio-images','teleprompters','poll-history','battle-history','quiz-history','vmix-connections','vmix-buttons','vmix-presets'));
`},
  {name: "034_local_station_profile", present: constraint("housemix_commercial_records_domain_v13_check"), sql: `
ALTER TABLE housemix_commercial_records DROP CONSTRAINT IF EXISTS housemix_commercial_records_domain_v12_check,
  DROP CONSTRAINT IF EXISTS housemix_commercial_records_domain_v13_check,
  ADD CONSTRAINT housemix_commercial_records_domain_v13_check CHECK (domain IN
    ('citations','promotions','campaigns','ads-categories','presenters','agenda','blitz','clients','blitz-history','promo-screen','broadcast','studio-web','studio-images','teleprompters','poll-history','battle-history','quiz-history','vmix-connections','vmix-buttons','vmix-presets','station-profile'));
ALTER TABLE housemix_commercial_imports DROP CONSTRAINT IF EXISTS housemix_commercial_imports_domain_v11_check,
  DROP CONSTRAINT IF EXISTS housemix_commercial_imports_domain_v12_check,
  ADD CONSTRAINT housemix_commercial_imports_domain_v12_check CHECK (domain IN
    ('citations','promotions','campaigns','ads-categories','agenda','blitz','clients','blitz-history','promo-screen','broadcast','studio-web','studio-images','teleprompters','poll-history','battle-history','quiz-history','vmix-connections','vmix-buttons','vmix-presets','station-profile'));
`},
  {name: "035_local_station_settings", present: constraint("housemix_commercial_records_domain_v14_check"), sql: `
ALTER TABLE housemix_commercial_records DROP CONSTRAINT IF EXISTS housemix_commercial_records_domain_v13_check,
  DROP CONSTRAINT IF EXISTS housemix_commercial_records_domain_v14_check,
  ADD CONSTRAINT housemix_commercial_records_domain_v14_check CHECK (domain IN
    ('citations','promotions','campaigns','ads-categories','presenters','agenda','blitz','clients','blitz-history','promo-screen','broadcast','studio-web','studio-images','teleprompters','poll-history','battle-history','quiz-history','vmix-connections','vmix-buttons','vmix-presets','station-profile','station-settings'));
ALTER TABLE housemix_commercial_imports DROP CONSTRAINT IF EXISTS housemix_commercial_imports_domain_v12_check,
  DROP CONSTRAINT IF EXISTS housemix_commercial_imports_domain_v13_check,
  ADD CONSTRAINT housemix_commercial_imports_domain_v13_check CHECK (domain IN
    ('citations','promotions','campaigns','ads-categories','agenda','blitz','clients','blitz-history','promo-screen','broadcast','studio-web','studio-images','teleprompters','poll-history','battle-history','quiz-history','vmix-connections','vmix-buttons','vmix-presets','station-profile','station-settings'));
`},
  {name: "036_local_sorteios", independent: true, present: domainsPresent("sorteio-premios","sorteio-sorteios","sorteio-premio-programas","ouvintes"), sql: `
DO $$
DECLARE
  tbl text;
  found record;
  base text[];
  merged text[];
  added text[] := ARRAY['ouvintes','sorteio-premios','sorteio-sorteios','sorteio-premio-programas'];
BEGIN
  FOREACH tbl IN ARRAY ARRAY['housemix_commercial_records','housemix_commercial_imports'] LOOP
    IF tbl = 'housemix_commercial_records' THEN
      base := ARRAY['citations','promotions','campaigns','ads-categories','presenters','agenda','blitz','clients','blitz-history','promo-screen','broadcast','studio-web','studio-images','teleprompters','poll-history','battle-history','quiz-history','vmix-connections','vmix-buttons','vmix-presets','station-profile','station-settings'];
    ELSE
      base := ARRAY['citations','promotions','campaigns','ads-categories','agenda','blitz','clients','blitz-history','promo-screen','broadcast','studio-web','studio-images','teleprompters','poll-history','battle-history','quiz-history','vmix-connections','vmix-buttons','vmix-presets','station-profile','station-settings'];
    END IF;
    merged := base || added;
    FOR found IN SELECT conname, pg_get_constraintdef(oid) AS def FROM pg_constraint
        WHERE conrelid = tbl::regclass AND contype = 'c' AND conname LIKE tbl || '\\_domain\\_%check' LOOP
      merged := merged || ARRAY(SELECT m[1] FROM regexp_matches(found.def, '''([a-z0-9-]+)''', 'g') AS m);
      EXECUTE format('ALTER TABLE %I DROP CONSTRAINT %I', tbl, found.conname);
    END LOOP;
    EXECUTE format('ALTER TABLE %I ADD CONSTRAINT %I CHECK (domain IN (%s))', tbl, tbl || '_domain_ext_check',
      (SELECT string_agg(DISTINCT quote_literal(item), ',' ORDER BY quote_literal(item)) FROM unnest(merged) AS item));
  END LOOP;
END $$;
`},
  {name: "037_local_audiencia", independent: true, present: domainsPresent("audience-history"), sql: `
DO $$
DECLARE
  tbl text;
  found record;
  base text[];
  merged text[];
  added text[] := ARRAY['audience-history'];
BEGIN
  FOREACH tbl IN ARRAY ARRAY['housemix_commercial_records','housemix_commercial_imports'] LOOP
    IF tbl = 'housemix_commercial_records' THEN
      base := ARRAY['citations','promotions','campaigns','ads-categories','presenters','agenda','blitz','clients','blitz-history','promo-screen','broadcast','studio-web','studio-images','teleprompters','poll-history','battle-history','quiz-history','vmix-connections','vmix-buttons','vmix-presets','station-profile','station-settings'];
    ELSE
      base := ARRAY['citations','promotions','campaigns','ads-categories','agenda','blitz','clients','blitz-history','promo-screen','broadcast','studio-web','studio-images','teleprompters','poll-history','battle-history','quiz-history','vmix-connections','vmix-buttons','vmix-presets','station-profile','station-settings'];
    END IF;
    merged := base || added;
    FOR found IN SELECT conname, pg_get_constraintdef(oid) AS def FROM pg_constraint
        WHERE conrelid = tbl::regclass AND contype = 'c' AND conname LIKE tbl || '\\_domain\\_%check' LOOP
      merged := merged || ARRAY(SELECT m[1] FROM regexp_matches(found.def, '''([a-z0-9-]+)''', 'g') AS m);
      EXECUTE format('ALTER TABLE %I DROP CONSTRAINT %I', tbl, found.conname);
    END LOOP;
    EXECUTE format('ALTER TABLE %I ADD CONSTRAINT %I CHECK (domain IN (%s))', tbl, tbl || '_domain_ext_check',
      (SELECT string_agg(DISTINCT quote_literal(item), ',' ORDER BY quote_literal(item)) FROM unnest(merged) AS item));
  END LOOP;
END $$;
`},
  // 038: the local change journal (one table, one function, one trigger per table). Idempotent.
  {name: "038_local_change_journal", independent: true, present: "SELECT EXISTS (SELECT 1 FROM pg_proc WHERE proname='housemix_journal_change') AND NOT EXISTS (SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND c.relkind='r' AND c.relname NOT IN ('housemix_local_change_journal','housemix_device_presence','housemix_usage_daily','housemix_schema_upgrades') AND NOT EXISTS (SELECT 1 FROM pg_trigger t WHERE t.tgrelid=c.oid AND t.tgname='housemix_local_change_journal_row')) AS present", sql: `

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

`},
  {name: "039_local_channels", independent: true, present: domainsPresent("channels"), sql: `
DO $$
DECLARE
  tbl text;
  found record;
  base text[];
  merged text[];
  added text[] := ARRAY['channels'];
BEGIN
  FOREACH tbl IN ARRAY ARRAY['housemix_commercial_records','housemix_commercial_imports'] LOOP
    IF tbl = 'housemix_commercial_records' THEN
      base := ARRAY['citations','promotions','campaigns','ads-categories','presenters','agenda','blitz','clients','blitz-history','promo-screen','broadcast','studio-web','studio-images','teleprompters','poll-history','battle-history','quiz-history','vmix-connections','vmix-buttons','vmix-presets','station-profile','station-settings'];
    ELSE
      base := ARRAY['citations','promotions','campaigns','ads-categories','agenda','blitz','clients','blitz-history','promo-screen','broadcast','studio-web','studio-images','teleprompters','poll-history','battle-history','quiz-history','vmix-connections','vmix-buttons','vmix-presets','station-profile','station-settings'];
    END IF;
    merged := base || added;
    FOR found IN SELECT conname, pg_get_constraintdef(oid) AS def FROM pg_constraint
        WHERE conrelid = tbl::regclass AND contype = 'c' AND conname LIKE tbl || '\\_domain\\_%check' LOOP
      merged := merged || ARRAY(SELECT m[1] FROM regexp_matches(found.def, '''([a-z0-9-]+)''', 'g') AS m);
      EXECUTE format('ALTER TABLE %I DROP CONSTRAINT %I', tbl, found.conname);
    END LOOP;
    EXECUTE format('ALTER TABLE %I ADD CONSTRAINT %I CHECK (domain IN (%s))', tbl, tbl || '_domain_ext_check',
      (SELECT string_agg(DISTINCT quote_literal(item), ',' ORDER BY quote_literal(item)) FROM unnest(merged) AS item));
  END LOOP;
END $$;
`},
  {name: "040_local_music_master", independent: true, present: "SELECT to_regclass('housemix_local_music_master') IS NOT NULL AS present", sql: `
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
`},
  {name: "041_local_station_content", independent: true, present: domainsPresent("station-content"), sql: `
DO $$
DECLARE
  tbl text;
  found record;
  base text[];
  merged text[];
  added text[] := ARRAY['station-content'];
BEGIN
  FOREACH tbl IN ARRAY ARRAY['housemix_commercial_records','housemix_commercial_imports'] LOOP
    IF tbl = 'housemix_commercial_records' THEN
      base := ARRAY['citations','promotions','campaigns','ads-categories','presenters','agenda','blitz','clients','blitz-history','promo-screen','broadcast','studio-web','studio-images','teleprompters','poll-history','battle-history','quiz-history','vmix-connections','vmix-buttons','vmix-presets','station-profile','station-settings'];
    ELSE
      base := ARRAY['citations','promotions','campaigns','ads-categories','agenda','blitz','clients','blitz-history','promo-screen','broadcast','studio-web','studio-images','teleprompters','poll-history','battle-history','quiz-history','vmix-connections','vmix-buttons','vmix-presets','station-profile','station-settings'];
    END IF;
    merged := base || added;
    FOR found IN SELECT conname, pg_get_constraintdef(oid) AS def FROM pg_constraint
        WHERE conrelid = tbl::regclass AND contype = 'c' AND conname LIKE tbl || '\\_domain\\_%check' LOOP
      merged := merged || ARRAY(SELECT m[1] FROM regexp_matches(found.def, '''([a-z0-9-]+)''', 'g') AS m);
      EXECUTE format('ALTER TABLE %I DROP CONSTRAINT %I', tbl, found.conname);
    END LOOP;
    EXECUTE format('ALTER TABLE %I ADD CONSTRAINT %I CHECK (domain IN (%s))', tbl, tbl || '_domain_ext_check',
      (SELECT string_agg(DISTINCT quote_literal(item), ',' ORDER BY quote_literal(item)) FROM unnest(merged) AS item));
  END LOOP;
END $$;
`},
  {name: "042_local_team_access", independent: true, present: "SELECT to_regclass('housemix_device_access') IS NOT NULL AS present", sql: `
CREATE TABLE IF NOT EXISTS housemix_team_access (
  tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE RESTRICT,
  profile text NOT NULL CHECK (profile IN ('locutor','recepcao','producao','comercial','opec')),
  access_key text NOT NULL CHECK (access_key ~ '^[2-9A-HJ-NP-Z]{8}$'),
  salt text NOT NULL CHECK (salt ~ '^[0-9a-f]{32}$'),
  modules text[] NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id,profile)
);
CREATE TABLE IF NOT EXISTS housemix_device_access (
  tenant_id uuid NOT NULL, device_id uuid NOT NULL,
  kind text NOT NULL CHECK (kind IN ('team','online')),
  user_subject text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id,device_id),
  FOREIGN KEY (tenant_id,device_id) REFERENCES local_devices(tenant_id,id) ON DELETE RESTRICT
);
`},
  {name: "043_local_music_cleaning", independent: true, present: "SELECT to_regclass('housemix_music_cleaning_settings') IS NOT NULL AS present", sql: `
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
`},
  {name: "044_local_vmix_scores", independent: true, present: "SELECT to_regclass('housemix_vmix_clicks') IS NOT NULL AND EXISTS(SELECT 1 FROM information_schema.columns WHERE table_name='housemix_music_cleaning' AND column_name='artist_url') AS present", sql: `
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
`},
  {name: "045_local_online", independent: true, present: "SELECT EXISTS(SELECT 1 FROM information_schema.columns WHERE table_name='housemix_local_music_master' AND column_name='online_enabled') AND EXISTS(SELECT 1 FROM information_schema.columns WHERE table_name='housemix_device_access' AND column_name='last_seen_at') AS present", sql: `
ALTER TABLE housemix_local_music_master ADD COLUMN IF NOT EXISTS online_enabled boolean NOT NULL DEFAULT false;
ALTER TABLE housemix_device_access ADD COLUMN IF NOT EXISTS last_seen_at timestamptz;
`},
  {name: "046_local_audience", independent: true, present: "SELECT to_regclass('housemix_audience_samples') IS NOT NULL AS present", sql: `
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
`},
  {name: "047_local_modules", independent: true, present: "SELECT EXISTS(SELECT 1 FROM information_schema.columns WHERE table_name='housemix_local_music_master' AND column_name='page_problem') AS present", sql: `
ALTER TABLE housemix_team_access DROP CONSTRAINT IF EXISTS housemix_team_access_profile_check;
ALTER TABLE housemix_team_access ADD CONSTRAINT housemix_team_access_profile_check CHECK (profile IN ('locutor','recepcao','producao','comercial','opec','vmix','player'));
ALTER TABLE housemix_local_music_master ADD COLUMN IF NOT EXISTS page_at timestamptz;
ALTER TABLE housemix_local_music_master ADD COLUMN IF NOT EXISTS page_problem text;
`},
  {name: "048_local_presenter_swaps", independent: true, present: "SELECT to_regclass('housemix_presenter_swaps') IS NOT NULL AS present", sql: `
-- "Quem está no estúdio?": another presenter does only this edition of the programme. The grid itself never changes.
CREATE TABLE IF NOT EXISTS housemix_presenter_swaps (
  tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE RESTRICT,
  program_id uuid NOT NULL,
  presenters uuid[] NOT NULL CHECK (cardinality(presenters) BETWEEN 1 AND 6),
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  created_by text NOT NULL DEFAULT '',
  CHECK (expires_at > created_at AND expires_at < created_at + interval '25 hours'),
  PRIMARY KEY (tenant_id,program_id)
);
`},
  {name: "049_local_team_people", independent: true, present: "SELECT to_regclass('housemix_computers') IS NOT NULL AS present", sql: `
-- Each function has a password of its own, readable by the owner in the principal: the short key is gone.
ALTER TABLE housemix_team_access DROP CONSTRAINT IF EXISTS housemix_team_access_access_key_check;
ALTER TABLE housemix_team_access ADD CONSTRAINT housemix_team_access_access_key_check CHECK (length(access_key) BETWEEN 8 AND 64);
-- Who uses the computers of the station: only a name and a picture, never a login.
CREATE TABLE IF NOT EXISTS housemix_people (
  tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE RESTRICT,
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  user_subject text NOT NULL,
  name text NOT NULL CHECK (length(name) BETWEEN 1 AND 40),
  color text NOT NULL CHECK (color ~ '^#[0-9a-f]{6}$'),
  photo text CHECK (photo IS NULL OR length(photo) < 160000),
  created_at timestamptz NOT NULL DEFAULT now(),
  removed_at timestamptz,
  PRIMARY KEY (tenant_id,id)
);
CREATE TABLE IF NOT EXISTS housemix_computers (
  tenant_id uuid NOT NULL, device_id uuid NOT NULL,
  place text NOT NULL DEFAULT '' CHECK (length(place) <= 40),
  person_id uuid,
  ask_password boolean NOT NULL DEFAULT false,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id,device_id),
  FOREIGN KEY (tenant_id,device_id) REFERENCES local_devices(tenant_id,id) ON DELETE RESTRICT,
  FOREIGN KEY (tenant_id,person_id) REFERENCES housemix_people(tenant_id,id) ON DELETE RESTRICT
);
`},
];
const LOCK = 7262033;

export async function applySchemaUpgrades(db, upgrades = SCHEMA_UPGRADES) {
  const applied = [];
  await db.begin(async tx => {
    await tx`SELECT pg_advisory_xact_lock(${LOCK})`;
    await tx.unsafe(`CREATE TABLE IF NOT EXISTS housemix_schema_upgrades (
      name TEXT PRIMARY KEY CHECK (name ~ '^[0-9]{3}_[a-z0-9_]+$'),
      applied_at TIMESTAMPTZ NOT NULL DEFAULT now())`);
    const done = new Set((await tx`SELECT name FROM housemix_schema_upgrades`).map(row => row.name));
    let baseline = -1;
    for (let index = upgrades.length - 1; index >= 0; index--) {
      if (upgrades[index].independent) continue;
      if (done.has(upgrades[index].name)) { baseline = index; break; }
      const [row] = upgrades[index].present ? await tx.unsafe(upgrades[index].present) : [];
      if (row?.present) { baseline = index; break; }
    }
    for (const [index, upgrade] of upgrades.entries()) {
      if (done.has(upgrade.name)) continue;
      // An independent migration is idempotent and judged by its own marker, never by order.
      const [own] = upgrade.independent ? await tx.unsafe(upgrade.present) : [];
      if (upgrade.independent ? !own?.present : index > baseline) {
        await tx.unsafe(upgrade.sql);
        applied.push(upgrade.name);
      }
      await tx`INSERT INTO housemix_schema_upgrades (name) VALUES (${upgrade.name})`;
    }
  });
  return applied;
}
