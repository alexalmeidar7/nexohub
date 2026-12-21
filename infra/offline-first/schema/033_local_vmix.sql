BEGIN;
-- Widens the domain lists (no row is changed). Idempotent: the local API also
-- applies it at start (api/schema-upgrades.mjs) on stations provisioned before 033.
ALTER TABLE housemix_commercial_records DROP CONSTRAINT IF EXISTS housemix_commercial_records_domain_v11_check,
  DROP CONSTRAINT IF EXISTS housemix_commercial_records_domain_v12_check,
  ADD CONSTRAINT housemix_commercial_records_domain_v12_check CHECK (domain IN
    ('citations','promotions','campaigns','ads-categories','presenters','agenda','blitz','clients','blitz-history','promo-screen','broadcast','studio-web','studio-images','teleprompters','poll-history','battle-history','quiz-history','vmix-connections','vmix-buttons','vmix-presets'));
ALTER TABLE housemix_commercial_imports DROP CONSTRAINT IF EXISTS housemix_commercial_imports_domain_v10_check,
  DROP CONSTRAINT IF EXISTS housemix_commercial_imports_domain_v11_check,
  ADD CONSTRAINT housemix_commercial_imports_domain_v11_check CHECK (domain IN
    ('citations','promotions','campaigns','ads-categories','agenda','blitz','clients','blitz-history','promo-screen','broadcast','studio-web','studio-images','teleprompters','poll-history','battle-history','quiz-history','vmix-connections','vmix-buttons','vmix-presets'));
COMMIT;
