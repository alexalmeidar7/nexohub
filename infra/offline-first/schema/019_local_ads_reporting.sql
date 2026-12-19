BEGIN;
ALTER TABLE housemix_commercial_records DROP CONSTRAINT housemix_commercial_records_domain_v2_check,
  ADD CONSTRAINT housemix_commercial_records_domain_v3_check CHECK (domain IN ('citations','promotions','campaigns','ads-categories'));
ALTER TABLE housemix_commercial_imports DROP CONSTRAINT housemix_commercial_imports_domain_v2_check,
  ADD CONSTRAINT housemix_commercial_imports_domain_v3_check CHECK (domain IN ('citations','promotions','campaigns','ads-categories'));
CREATE TABLE housemix_ads_report_sources (
  tenant_id uuid PRIMARY KEY REFERENCES tenants(id),
  imported_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE housemix_ads_report_events (
  tenant_id uuid NOT NULL REFERENCES tenants(id),
  id uuid NOT NULL,
  campaign_id uuid NOT NULL,
  event_type text NOT NULL CHECK (event_type IN ('impression','click','qr_open','started','completed','interrupted')),
  source_record jsonb NOT NULL,
  PRIMARY KEY (tenant_id,id)
);
CREATE INDEX housemix_ads_report_events_campaign_idx ON housemix_ads_report_events (tenant_id,campaign_id,event_type);
CREATE TRIGGER housemix_authority_fence BEFORE INSERT OR UPDATE ON housemix_ads_report_sources
  FOR EACH ROW EXECUTE FUNCTION housemix_fence_business_write();
CREATE TRIGGER housemix_authority_fence BEFORE INSERT OR UPDATE ON housemix_ads_report_events
  FOR EACH ROW EXECUTE FUNCTION housemix_fence_business_write();
COMMIT;
