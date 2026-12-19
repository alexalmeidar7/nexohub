BEGIN;
CREATE TABLE housemix_listener_credentials (
  tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE RESTRICT,
  listener_id uuid NOT NULL,
  credential_hash bytea NOT NULL UNIQUE CHECK (octet_length(credential_hash) = 32),
  expires_at timestamptz NOT NULL,
  revoked_at timestamptz,
  PRIMARY KEY (tenant_id, listener_id)
);
CREATE TABLE housemix_listener_votes (
  tenant_id uuid NOT NULL,
  activity_id uuid NOT NULL,
  listener_id uuid NOT NULL,
  operation_id uuid NOT NULL,
  choice smallint NOT NULL CHECK (choice BETWEEN 0 AND 9),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, activity_id, listener_id),
  UNIQUE (tenant_id, operation_id),
  FOREIGN KEY (tenant_id, activity_id) REFERENCES housemix_interaction_activities(tenant_id,id) ON DELETE RESTRICT,
  FOREIGN KEY (tenant_id, listener_id) REFERENCES housemix_listener_credentials(tenant_id,listener_id) ON DELETE RESTRICT
);
CREATE TRIGGER housemix_authority_fence BEFORE INSERT OR UPDATE OR DELETE ON housemix_listener_credentials
  FOR EACH ROW EXECUTE FUNCTION housemix_fence_business_write();
CREATE TRIGGER housemix_authority_fence BEFORE INSERT OR UPDATE OR DELETE ON housemix_listener_votes
  FOR EACH ROW EXECUTE FUNCTION housemix_fence_business_write();
COMMIT;
