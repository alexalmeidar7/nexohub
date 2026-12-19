BEGIN;
CREATE TABLE housemix_google_calendar_links (
  tenant_id uuid NOT NULL,
  user_subject text NOT NULL,
  encrypted_refresh bytea NOT NULL,
  active boolean NOT NULL DEFAULT true,
  version bigint NOT NULL DEFAULT 1,
  PRIMARY KEY (tenant_id,user_subject),
  FOREIGN KEY (tenant_id,user_subject) REFERENCES local_operator_accounts(tenant_id,user_subject)
);
COMMIT;
