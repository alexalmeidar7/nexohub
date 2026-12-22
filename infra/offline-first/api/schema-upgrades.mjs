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
