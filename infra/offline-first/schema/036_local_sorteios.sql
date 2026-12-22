BEGIN;
-- Adds the prize-draw domains (and the read-only listener list the draws use) to the
-- commercial domain checks. No row is read or changed. The new list is the UNION of
-- what the existing check allows and what this migration adds, so independent
-- migrations of other modules can be applied in any order. Idempotent; also applied
-- by the local API at start (api/schema-upgrades.mjs).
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
        WHERE conrelid = tbl::regclass AND contype = 'c' AND conname LIKE tbl || '\_domain\_%check' LOOP
      merged := merged || ARRAY(SELECT m[1] FROM regexp_matches(found.def, '''([a-z0-9-]+)''', 'g') AS m);
      EXECUTE format('ALTER TABLE %I DROP CONSTRAINT %I', tbl, found.conname);
    END LOOP;
    EXECUTE format('ALTER TABLE %I ADD CONSTRAINT %I CHECK (domain IN (%s))', tbl, tbl || '_domain_ext_check',
      (SELECT string_agg(DISTINCT quote_literal(item), ',' ORDER BY quote_literal(item)) FROM unnest(merged) AS item));
  END LOOP;
END $$;
COMMIT;
