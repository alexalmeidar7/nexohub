// Additive schema upgrades applied by the local API at start. The provisioner
// runs the migrations only when it creates a station, so a station activated
// with an older HMD would otherwise never receive them. Each entry is the body
// of schema/<name>.sql (checked by the test), runs once, under an advisory lock.
// `present` tells whether the migration file itself was already applied (by the
// provisioner or by hand): the newest present one and all before it are then
// recorded without running again, so an older body never undoes a newer one.
const constraint = name => `SELECT EXISTS (SELECT 1 FROM pg_constraint WHERE conname='${name}') AS present`;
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
      if (done.has(upgrades[index].name)) { baseline = index; break; }
      const [row] = upgrades[index].present ? await tx.unsafe(upgrades[index].present) : [];
      if (row?.present) { baseline = index; break; }
    }
    for (const [index, upgrade] of upgrades.entries()) {
      if (done.has(upgrade.name)) continue;
      if (index > baseline) {
        await tx.unsafe(upgrade.sql);
        applied.push(upgrade.name);
      }
      await tx`INSERT INTO housemix_schema_upgrades (name) VALUES (${upgrade.name})`;
    }
  });
  return applied;
}
