-- Empty invalidations serve authenticated Locutor clients and public kiosks.
-- Clients still fetch through their existing scoped data endpoints.
CREATE OR REPLACE FUNCTION housemix_lote09_private.notify_locutor()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  previous_owner uuid;
  current_owner uuid;
BEGIN
  IF TG_OP <> 'INSERT' THEN
    previous_owner := OLD.user_id;
  END IF;
  IF TG_OP <> 'DELETE' THEN
    current_owner := NEW.user_id;
  END IF;

  IF previous_owner IS NOT NULL THEN
    PERFORM realtime.send('{}'::jsonb, 'changed', 'housemix-locutor-' || previous_owner::text, false);
  END IF;
  IF current_owner IS NOT NULL AND current_owner IS DISTINCT FROM previous_owner THEN
    PERFORM realtime.send('{}'::jsonb, 'changed', 'housemix-locutor-' || current_owner::text, false);
  END IF;
  RETURN NULL;
EXCEPTION WHEN OTHERS THEN
  RAISE WARNING 'House Mix: notificação do Locutor indisponível (%).', SQLSTATE;
  RETURN NULL;
END;
$$;

REVOKE ALL ON FUNCTION housemix_lote09_private.notify_locutor() FROM PUBLIC, anon, authenticated;

DO $$
DECLARE
  source_table text;
BEGIN
  FOREACH source_table IN ARRAY ARRAY['testemunhais', 'promocoes', 'logos_patrocinadores', 'programas', 'user_settings'] LOOP
    EXECUTE format(
      'CREATE TRIGGER housemix_locutor_notify AFTER INSERT OR UPDATE OR DELETE ON public.%I FOR EACH ROW EXECUTE FUNCTION housemix_lote09_private.notify_locutor()',
      source_table
    );
  END LOOP;
END;
$$;
