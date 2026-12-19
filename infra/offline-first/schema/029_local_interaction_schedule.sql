BEGIN;
ALTER TABLE housemix_interaction_activities
  ADD COLUMN scheduled_from timestamptz,
  ADD COLUMN scheduled_until timestamptz,
  ADD CONSTRAINT housemix_interaction_schedule_valid CHECK (
    (scheduled_from IS NULL AND scheduled_until IS NULL)
    OR (scheduled_from IS NOT NULL AND scheduled_until IS NOT NULL AND scheduled_from < scheduled_until)
  );
COMMIT;
