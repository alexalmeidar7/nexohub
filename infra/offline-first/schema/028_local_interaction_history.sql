BEGIN;
ALTER TABLE housemix_commercial_records DROP CONSTRAINT housemix_commercial_records_domain_v10_check,
  ADD CONSTRAINT housemix_commercial_records_domain_v11_check CHECK (domain IN
    ('citations','promotions','campaigns','ads-categories','presenters','agenda','blitz','clients','blitz-history','promo-screen','broadcast','studio-web','studio-images','teleprompters','poll-history','battle-history','quiz-history'));
ALTER TABLE housemix_commercial_imports DROP CONSTRAINT housemix_commercial_imports_domain_v9_check,
  ADD CONSTRAINT housemix_commercial_imports_domain_v10_check CHECK (domain IN
    ('citations','promotions','campaigns','ads-categories','agenda','blitz','clients','blitz-history','promo-screen','broadcast','studio-web','studio-images','teleprompters','poll-history','battle-history','quiz-history'));
COMMIT;
