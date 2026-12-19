BEGIN;
ALTER TABLE housemix_commercial_records DROP CONSTRAINT housemix_commercial_records_domain_v4_check,
  ADD CONSTRAINT housemix_commercial_records_domain_v5_check CHECK (domain IN
    ('citations','promotions','campaigns','ads-categories','presenters','agenda','blitz','clients'));
ALTER TABLE housemix_commercial_imports DROP CONSTRAINT housemix_commercial_imports_domain_v3_check,
  ADD CONSTRAINT housemix_commercial_imports_domain_v4_check CHECK (domain IN
    ('citations','promotions','campaigns','ads-categories','agenda','blitz','clients'));
COMMIT;
