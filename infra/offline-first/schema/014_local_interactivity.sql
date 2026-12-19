BEGIN;

CREATE TABLE housemix_interaction_activities (
  tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE RESTRICT,
  id uuid NOT NULL,
  kind text NOT NULL CHECK (kind IN ('poll', 'battle', 'quiz')),
  version integer NOT NULL CHECK (version > 0),
  state text NOT NULL CHECK (state IN ('draft', 'open', 'closed')),
  title text NOT NULL CHECK (length(title) BETWEEN 1 AND 300),
  choices jsonb NOT NULL CHECK (jsonb_typeof(choices) = 'array' AND jsonb_array_length(choices) BETWEEN 2 AND 10),
  answer smallint,
  PRIMARY KEY (tenant_id, id),
  CHECK ((kind = 'quiz' AND answer IS NOT NULL AND answer >= 0 AND answer < jsonb_array_length(choices))
      OR (kind <> 'quiz' AND answer IS NULL)),
  CHECK (kind <> 'battle' OR jsonb_array_length(choices) = 2)
);

CREATE TABLE housemix_interaction_changes (
  tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE RESTRICT,
  sequence bigint NOT NULL CHECK (sequence > 0),
  operation_id uuid NOT NULL,
  operation_kind text NOT NULL CHECK (operation_kind IN ('activity', 'vote', 'chat')),
  object_id uuid NOT NULL,
  operator_subject text NOT NULL,
  request jsonb NOT NULL CHECK (jsonb_typeof(request) = 'object'),
  result jsonb NOT NULL CHECK (jsonb_typeof(result) = 'object'),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, sequence),
  UNIQUE (tenant_id, operation_id),
  FOREIGN KEY (tenant_id, operator_subject)
    REFERENCES local_operator_accounts (tenant_id, user_subject) ON DELETE RESTRICT
);

CREATE TABLE housemix_interaction_votes (
  tenant_id uuid NOT NULL,
  activity_id uuid NOT NULL,
  operator_subject text NOT NULL,
  choice smallint NOT NULL CHECK (choice BETWEEN 0 AND 9),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, activity_id, operator_subject),
  FOREIGN KEY (tenant_id, activity_id)
    REFERENCES housemix_interaction_activities (tenant_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (tenant_id, operator_subject)
    REFERENCES local_operator_accounts (tenant_id, user_subject) ON DELETE RESTRICT
);

CREATE TABLE housemix_interaction_chat (
  tenant_id uuid NOT NULL,
  id uuid NOT NULL,
  sequence bigint NOT NULL,
  operator_subject text NOT NULL,
  display_name text NOT NULL CHECK (length(display_name) BETWEEN 1 AND 80),
  message text NOT NULL CHECK (length(message) BETWEEN 1 AND 500),
  reply_to_id uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, id),
  UNIQUE (tenant_id, sequence),
  FOREIGN KEY (tenant_id, sequence)
    REFERENCES housemix_interaction_changes (tenant_id, sequence) ON DELETE RESTRICT,
  FOREIGN KEY (tenant_id, reply_to_id)
    REFERENCES housemix_interaction_chat (tenant_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (tenant_id, operator_subject)
    REFERENCES local_operator_accounts (tenant_id, user_subject) ON DELETE RESTRICT
);

DO $$
DECLARE name text;
BEGIN
  FOREACH name IN ARRAY ARRAY[
    'housemix_interaction_activities', 'housemix_interaction_changes',
    'housemix_interaction_votes', 'housemix_interaction_chat'
  ] LOOP
    EXECUTE format('CREATE TRIGGER housemix_authority_fence BEFORE INSERT OR UPDATE OR DELETE ON %I FOR EACH ROW EXECUTE FUNCTION housemix_fence_business_write()', name);
  END LOOP;
END $$;
COMMIT;
