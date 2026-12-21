// Additive schema upgrades applied by the local API at start. The provisioner
// runs the migrations only when it creates a station, so a station activated
// with an older HMD would otherwise never receive them. Each entry is the body
// of schema/<name>.sql (checked by the test), runs once, under an advisory lock.
export const SCHEMA_UPGRADES = [
  {name: "033_local_vmix", sql: `
ALTER TABLE housemix_commercial_records DROP CONSTRAINT IF EXISTS housemix_commercial_records_domain_v11_check,
  DROP CONSTRAINT IF EXISTS housemix_commercial_records_domain_v12_check,
  ADD CONSTRAINT housemix_commercial_records_domain_v12_check CHECK (domain IN
    ('citations','promotions','campaigns','ads-categories','presenters','agenda','blitz','clients','blitz-history','promo-screen','broadcast','studio-web','studio-images','teleprompters','poll-history','battle-history','quiz-history','vmix-connections','vmix-buttons','vmix-presets'));
ALTER TABLE housemix_commercial_imports DROP CONSTRAINT IF EXISTS housemix_commercial_imports_domain_v10_check,
  DROP CONSTRAINT IF EXISTS housemix_commercial_imports_domain_v11_check,
  ADD CONSTRAINT housemix_commercial_imports_domain_v11_check CHECK (domain IN
    ('citations','promotions','campaigns','ads-categories','agenda','blitz','clients','blitz-history','promo-screen','broadcast','studio-web','studio-images','teleprompters','poll-history','battle-history','quiz-history','vmix-connections','vmix-buttons','vmix-presets'));
`},
  {name: "034_local_station_profile", sql: `
ALTER TABLE housemix_commercial_records DROP CONSTRAINT IF EXISTS housemix_commercial_records_domain_v12_check,
  DROP CONSTRAINT IF EXISTS housemix_commercial_records_domain_v13_check,
  ADD CONSTRAINT housemix_commercial_records_domain_v13_check CHECK (domain IN
    ('citations','promotions','campaigns','ads-categories','presenters','agenda','blitz','clients','blitz-history','promo-screen','broadcast','studio-web','studio-images','teleprompters','poll-history','battle-history','quiz-history','vmix-connections','vmix-buttons','vmix-presets','station-profile'));
ALTER TABLE housemix_commercial_imports DROP CONSTRAINT IF EXISTS housemix_commercial_imports_domain_v11_check,
  DROP CONSTRAINT IF EXISTS housemix_commercial_imports_domain_v12_check,
  ADD CONSTRAINT housemix_commercial_imports_domain_v12_check CHECK (domain IN
    ('citations','promotions','campaigns','ads-categories','agenda','blitz','clients','blitz-history','promo-screen','broadcast','studio-web','studio-images','teleprompters','poll-history','battle-history','quiz-history','vmix-connections','vmix-buttons','vmix-presets','station-profile'));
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
    for (const upgrade of upgrades) {
      if (done.has(upgrade.name)) continue;
      await tx.unsafe(upgrade.sql);
      await tx`INSERT INTO housemix_schema_upgrades (name) VALUES (${upgrade.name})`;
      applied.push(upgrade.name);
    }
  });
  return applied;
}
