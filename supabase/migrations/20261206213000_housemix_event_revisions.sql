-- Versioned candidate: validate in isolated Postgres before deploying to production.
-- Durable per-module high-water marks, not a log of every intermediate event.
BEGIN;
CREATE SCHEMA IF NOT EXISTS housemix_sync_internal;
REVOKE ALL ON SCHEMA housemix_sync_internal FROM PUBLIC, anon, authenticated;

CREATE TABLE public.housemix_sync_revisions (
  user_id uuid NOT NULL,
  module text NOT NULL CHECK (module IN ('music','script','scenes','programs','logos','promotions','agenda','settings','interactions','citations')),
  revision bigint NOT NULL CHECK (revision > 0),
  changed_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (user_id,module)
);
ALTER TABLE public.housemix_sync_revisions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.housemix_sync_revisions FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.housemix_sync_revisions TO authenticated;
CREATE POLICY housemix_sync_read_own ON public.housemix_sync_revisions
  FOR SELECT TO authenticated
  USING (auth.uid() IS NOT NULL AND user_id = (SELECT public.current_tenant_user_id()));

-- Constrain this namespace even if an older permissive Realtime policy exists.
-- Do not grant any client permission to send pilot messages.
CREATE POLICY housemix_sync_receive ON realtime.messages FOR SELECT TO authenticated
  USING (auth.uid() IS NOT NULL AND (SELECT realtime.topic()) =
    'housemix-sync:' || (SELECT public.current_tenant_user_id())::text);
CREATE POLICY housemix_sync_receive_guard ON realtime.messages AS RESTRICTIVE FOR SELECT TO PUBLIC
  USING (COALESCE((SELECT realtime.topic()), '') NOT LIKE 'housemix-sync:%'
    OR (auth.uid() IS NOT NULL AND (SELECT realtime.topic()) =
        'housemix-sync:' || (SELECT public.current_tenant_user_id())::text));
CREATE POLICY housemix_sync_send_guard ON realtime.messages AS RESTRICTIVE FOR INSERT TO PUBLIC
  WITH CHECK (COALESCE((SELECT realtime.topic()), '') NOT LIKE 'housemix-sync:%'
    AND COALESCE(topic, '') NOT LIKE 'housemix-sync:%');

-- Internal trigger helper. Row-level transaction lock serializes revisions per
-- station/module; no sequence allocation can become visible out of commit order.
CREATE FUNCTION housemix_sync_internal.touch(p_owner uuid, p_module text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE v_revision bigint;
BEGIN
  IF p_owner IS NULL THEN RETURN; END IF;
  INSERT INTO public.housemix_sync_revisions AS r (user_id,module,revision)
    VALUES (p_owner,p_module,1)
    ON CONFLICT (user_id,module) DO UPDATE
      SET revision = r.revision + 1, changed_at = clock_timestamp()
    RETURNING revision INTO v_revision;
  -- Wake-up only. No business data in the broadcast. An unavailable Realtime
  -- transport must not invalidate a legitimate operational write.
  BEGIN
    PERFORM realtime.send(jsonb_build_object('module',p_module,'revision',v_revision::text),
      'changed','housemix-sync:' || p_owner::text,true);
  EXCEPTION WHEN OTHERS THEN
    RAISE WARNING 'House Mix revision % broadcast unavailable (SQLSTATE %)', v_revision, SQLSTATE;
  END;
END;
$$;
REVOKE ALL ON FUNCTION housemix_sync_internal.touch(uuid,text) FROM PUBLIC, anon, authenticated;

CREATE FUNCTION housemix_sync_internal.changed()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE old_row jsonb; new_row jsonb; old_owner uuid; new_owner uuid; module_name text := TG_ARGV[0];
  music_fields text[] := ARRAY['music_current_title','music_current_artist','music_current_cover','music_current_duration','music_current_duracao','music_start_time','music_current_excecao','music_current_curiosity','music_current_curiosity_track','music_current_curiosity_expires_at','music_deezer_artist_img','music_source','musicData','music_curiosity_manual','music_curiosity_manual_until','music_curiosity_manual_img'];
  field_name text;
BEGIN
  IF TG_OP <> 'INSERT' THEN old_row := to_jsonb(OLD); old_owner := (old_row->>'user_id')::uuid; END IF;
  IF TG_OP <> 'DELETE' THEN new_row := to_jsonb(NEW); new_owner := (new_row->>'user_id')::uuid; END IF;
  IF TG_OP = 'UPDATE' AND old_owner IS NOT DISTINCT FROM new_owner THEN
    IF TG_TABLE_NAME = 'user_settings' THEN
      -- No revisions from unrelated heartbeat or dashboard layout changes.
      FOREACH field_name IN ARRAY music_fields LOOP
        IF old_row->'dashboard_items'->field_name IS DISTINCT FROM new_row->'dashboard_items'->field_name THEN
          PERFORM housemix_sync_internal.touch(new_owner,'music');
          RETURN NULL;
        END IF;
      END LOOP;
      RETURN NULL;
    END IF;
    IF old_row - ARRAY['updated_at','created_at'] IS NOT DISTINCT FROM new_row - ARRAY['updated_at','created_at'] THEN RETURN NULL; END IF;
  END IF;
  IF old_owner IS NOT NULL AND old_owner IS DISTINCT FROM new_owner THEN
    PERFORM housemix_sync_internal.touch(old_owner,module_name);
  END IF;
  IF new_owner IS NOT NULL THEN PERFORM housemix_sync_internal.touch(new_owner,module_name); END IF;
  RETURN NULL;
END;
$$;
REVOKE ALL ON FUNCTION housemix_sync_internal.changed() FROM PUBLIC, anon, authenticated;

-- Initial pilot scope: only relations confirmed in the repository.
CREATE TRIGGER housemix_sync_revision AFTER INSERT OR UPDATE OR DELETE ON public.user_settings
  FOR EACH ROW EXECUTE FUNCTION housemix_sync_internal.changed('music');
CREATE TRIGGER housemix_sync_revision AFTER INSERT OR UPDATE OR DELETE ON public.roteiros
  FOR EACH ROW EXECUTE FUNCTION housemix_sync_internal.changed('script');
CREATE TRIGGER housemix_sync_revision AFTER INSERT OR UPDATE OR DELETE ON public.cenario_estudio_grupos
  FOR EACH ROW EXECUTE FUNCTION housemix_sync_internal.changed('scenes');
CREATE TRIGGER housemix_sync_revision AFTER INSERT OR UPDATE OR DELETE ON public.cenario_estudio_tvs
  FOR EACH ROW EXECUTE FUNCTION housemix_sync_internal.changed('scenes');
CREATE TRIGGER housemix_sync_revision AFTER INSERT OR UPDATE OR DELETE ON public.programas
  FOR EACH ROW EXECUTE FUNCTION housemix_sync_internal.changed('programs');
CREATE TRIGGER housemix_sync_revision AFTER INSERT OR UPDATE OR DELETE ON public.logos_patrocinadores
  FOR EACH ROW EXECUTE FUNCTION housemix_sync_internal.changed('logos');
CREATE TRIGGER housemix_sync_revision AFTER INSERT OR UPDATE OR DELETE ON public.promocoes
  FOR EACH ROW EXECUTE FUNCTION housemix_sync_internal.changed('promotions');
CREATE TRIGGER housemix_sync_revision AFTER INSERT OR UPDATE OR DELETE ON public.agenda_eventos
  FOR EACH ROW EXECUTE FUNCTION housemix_sync_internal.changed('agenda');
CREATE TRIGGER housemix_sync_revision AFTER INSERT OR UPDATE OR DELETE ON public.empresa_config
  FOR EACH ROW EXECUTE FUNCTION housemix_sync_internal.changed('settings');
CREATE TRIGGER housemix_sync_revision AFTER INSERT OR UPDATE OR DELETE ON public.apresentadores
  FOR EACH ROW EXECUTE FUNCTION housemix_sync_internal.changed('programs');
CREATE TRIGGER housemix_sync_revision AFTER INSERT OR UPDATE OR DELETE ON public.enquetes_agendadas
  FOR EACH ROW EXECUTE FUNCTION housemix_sync_internal.changed('interactions');
CREATE TRIGGER housemix_sync_revision AFTER INSERT OR UPDATE OR DELETE ON public.quiz_agendados
  FOR EACH ROW EXECUTE FUNCTION housemix_sync_internal.changed('interactions');
CREATE TRIGGER housemix_sync_revision AFTER INSERT OR UPDATE OR DELETE ON public.batalhas_agendadas
  FOR EACH ROW EXECUTE FUNCTION housemix_sync_internal.changed('interactions');
COMMIT;
