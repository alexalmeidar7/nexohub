BEGIN;
ALTER TABLE housemix_commercial_records DROP CONSTRAINT housemix_commercial_records_domain_v7_check,
  ADD CONSTRAINT housemix_commercial_records_domain_v8_check CHECK (domain IN
    ('citations','promotions','campaigns','ads-categories','presenters','agenda','blitz','clients','blitz-history','promo-screen','broadcast','studio-web'));
ALTER TABLE housemix_commercial_imports DROP CONSTRAINT housemix_commercial_imports_domain_v6_check,
  ADD CONSTRAINT housemix_commercial_imports_domain_v7_check CHECK (domain IN
    ('citations','promotions','campaigns','ads-categories','agenda','blitz','clients','blitz-history','promo-screen','broadcast','studio-web'));
COMMIT;
