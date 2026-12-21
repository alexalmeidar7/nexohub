BEGIN;
-- Widens the domain lists for the station settings used live (no row is changed).
-- Idempotent; also applied by the local API at start (api/schema-upgrades.mjs).
ALTER TABLE housemix_commercial_records DROP CONSTRAINT IF EXISTS housemix_commercial_records_domain_v13_check,
  DROP CONSTRAINT IF EXISTS housemix_commercial_records_domain_v14_check,
  ADD CONSTRAINT housemix_commercial_records_domain_v14_check CHECK (domain IN
    ('citations','promotions','campaigns','ads-categories','presenters','agenda','blitz','clients','blitz-history','promo-screen','broadcast','studio-web','studio-images','teleprompters','poll-history','battle-history','quiz-history','vmix-connections','vmix-buttons','vmix-presets','station-profile','station-settings'));
ALTER TABLE housemix_commercial_imports DROP CONSTRAINT IF EXISTS housemix_commercial_imports_domain_v12_check,
  DROP CONSTRAINT IF EXISTS housemix_commercial_imports_domain_v13_check,
  ADD CONSTRAINT housemix_commercial_imports_domain_v13_check CHECK (domain IN
    ('citations','promotions','campaigns','ads-categories','agenda','blitz','clients','blitz-history','promo-screen','broadcast','studio-web','studio-images','teleprompters','poll-history','battle-history','quiz-history','vmix-connections','vmix-buttons','vmix-presets','station-profile','station-settings'));
COMMIT;
