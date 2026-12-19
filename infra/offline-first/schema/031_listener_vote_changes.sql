BEGIN;

ALTER TABLE housemix_interaction_changes
  ALTER COLUMN operator_subject DROP NOT NULL,
  ADD CONSTRAINT housemix_interaction_changes_listener_vote
    CHECK (operator_subject IS NOT NULL OR (operation_kind = 'vote' AND request = '{}'::jsonb));

COMMIT;
