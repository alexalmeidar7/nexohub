-- Read-only verification of the deployed objects. Raises on partial deployment.
DO $$
DECLARE relation_name text;
BEGIN
 IF to_regclass('public.housemix_sync_revisions') IS NULL THEN RAISE EXCEPTION 'revision table missing'; END IF;
 IF NOT EXISTS (SELECT 1 FROM pg_class WHERE oid='public.housemix_sync_revisions'::regclass AND relrowsecurity) THEN RAISE EXCEPTION 'revision RLS missing'; END IF;
 IF to_regprocedure('housemix_sync_internal.touch(uuid,text)') IS NULL OR to_regprocedure('housemix_sync_internal.changed()') IS NULL THEN RAISE EXCEPTION 'trigger functions missing'; END IF;
 FOREACH relation_name IN ARRAY ARRAY['user_settings','roteiros','cenario_estudio_grupos','cenario_estudio_tvs','programas','logos_patrocinadores','promocoes','agenda_eventos','empresa_config','apresentadores','enquetes_agendadas','quiz_agendados','batalhas_agendadas'] LOOP
   IF NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgrelid=to_regclass('public.'||relation_name) AND tgname='housemix_sync_revision' AND tgenabled IN ('O','A') AND tgfoid=to_regprocedure('housemix_sync_internal.changed()') AND NOT tgisinternal) THEN RAISE EXCEPTION 'missing enabled trigger: %',relation_name; END IF;
 END LOOP;
 IF (SELECT count(*) FROM pg_policies WHERE schemaname='realtime' AND tablename='messages' AND policyname IN ('housemix_sync_receive','housemix_sync_receive_guard','housemix_sync_send_guard')) <> 3 THEN RAISE EXCEPTION 'channel authorization incomplete'; END IF;
 IF NOT EXISTS(SELECT 1 FROM pg_policies WHERE schemaname='public' AND tablename='housemix_sync_revisions' AND policyname='housemix_sync_read_own') THEN RAISE EXCEPTION 'tenant policy missing'; END IF;
END $$;
SELECT '13 triggers and revision policies present' AS deployment_verification;
