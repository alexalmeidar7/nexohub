BEGIN;
ALTER TABLE housemix_commercial_records DROP CONSTRAINT housemix_commercial_records_domain_v3_check,
  ADD CONSTRAINT housemix_commercial_records_domain_v4_check CHECK (domain IN ('citations','promotions','campaigns','ads-categories','presenters'));
CREATE VIEW housemix_presenter_catalog AS
  SELECT tenant_id,id,version,data FROM housemix_commercial_records WHERE domain='presenters' AND NOT inactive
  UNION ALL
  SELECT p.tenant_id,p.id,0,coalesce(p.display_record,p.source_record)
  FROM housemix_imported_presenters p
  WHERE NOT EXISTS (SELECT 1 FROM housemix_commercial_records c
    WHERE c.tenant_id=p.tenant_id AND c.id=p.id AND c.domain='presenters');
COMMIT;
