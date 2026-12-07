-- Run only on the disposable CI database with the fixture installed.
INSERT INTO public.user_settings(id,user_id,value,dashboard_items) VALUES (1,'11111111-1111-4111-8111-111111111111','before','{}');
INSERT INTO public.roteiros(id,user_id,value,dashboard_items) VALUES (1,'11111111-1111-4111-8111-111111111111','before','{}');
INSERT INTO public.cenario_estudio_grupos(id,user_id,value,dashboard_items) VALUES (1,'11111111-1111-4111-8111-111111111111','before','{}');
INSERT INTO public.cenario_estudio_tvs(id,user_id,value,dashboard_items) VALUES (1,'11111111-1111-4111-8111-111111111111','before','{}');
INSERT INTO public.programas(id,user_id,value,dashboard_items) VALUES (1,'11111111-1111-4111-8111-111111111111','before','{}');
INSERT INTO public.logos_patrocinadores(id,user_id,value,dashboard_items) VALUES (1,'11111111-1111-4111-8111-111111111111','before','{}');
INSERT INTO public.promocoes(id,user_id,value,dashboard_items) VALUES (1,'11111111-1111-4111-8111-111111111111','before','{}');
INSERT INTO public.agenda_eventos(id,user_id,value,dashboard_items) VALUES (1,'11111111-1111-4111-8111-111111111111','before','{}');
INSERT INTO public.empresa_config(id,user_id,value,dashboard_items) VALUES (1,'11111111-1111-4111-8111-111111111111','before','{}');
INSERT INTO public.apresentadores(id,user_id,value,dashboard_items) VALUES (1,'11111111-1111-4111-8111-111111111111','before','{}');
INSERT INTO public.enquetes_agendadas(id,user_id,value,dashboard_items) VALUES (1,'11111111-1111-4111-8111-111111111111','before','{}');
INSERT INTO public.quiz_agendados(id,user_id,value,dashboard_items) VALUES (1,'11111111-1111-4111-8111-111111111111','before','{}');
INSERT INTO public.batalhas_agendadas(id,user_id,value,dashboard_items) VALUES (1,'11111111-1111-4111-8111-111111111111','before','{}');
DO $$ BEGIN
 IF (SELECT count(*) FROM public.housemix_sync_revisions) <> 9 THEN RAISE EXCEPTION 'expected nine wired domains'; END IF;
 IF (SELECT revision FROM public.housemix_sync_revisions WHERE module='programs') <> 2 THEN RAISE EXCEPTION 'program revision missing'; END IF;
 IF (SELECT count(*) FROM realtime.messages) <> 13 THEN RAISE EXCEPTION 'broadcast missing'; END IF;
 IF EXISTS (SELECT 1 FROM realtime.messages WHERE topic <> 'housemix-sync:11111111-1111-4111-8111-111111111111' OR NOT private OR event <> 'changed' OR payload ? 'user_id') THEN RAISE EXCEPTION 'invalid broadcast'; END IF;
END $$;
UPDATE public.programas SET value='new seal' WHERE id=1;
UPDATE public.programas SET updated_at=now() WHERE id=1;
UPDATE public.user_settings SET dashboard_items='{"heartbeat":1}' WHERE id=1;
UPDATE public.user_settings SET dashboard_items='{"music_current_title":"new track"}' WHERE id=1;
DO $$ BEGIN
 IF (SELECT revision FROM public.housemix_sync_revisions WHERE module='programs') <> 3 THEN RAISE EXCEPTION 'program update or no-op incorrect'; END IF;
 IF (SELECT revision FROM public.housemix_sync_revisions WHERE module='music') <> 2 THEN RAISE EXCEPTION 'music filtering incorrect'; END IF;
END $$;
INSERT INTO public.programas(id,user_id,value) VALUES(2,'22222222-2222-4222-8222-222222222222','other tenant');
SET ROLE authenticated;
SELECT set_config('test.user_id','11111111-1111-4111-8111-111111111111',false);
DO $$ BEGIN
 IF (SELECT count(*) FROM public.housemix_sync_revisions) <> 9 THEN RAISE EXCEPTION 'tenant isolation failed'; END IF;
 IF EXISTS (SELECT 1 FROM public.housemix_sync_revisions WHERE user_id='22222222-2222-4222-8222-222222222222') THEN RAISE EXCEPTION 'cross-tenant revisions'; END IF;
 IF has_table_privilege(current_user,'public.housemix_sync_revisions','INSERT') THEN RAISE EXCEPTION 'client can insert revisions'; END IF;
END $$;
SELECT set_config('test.topic','housemix-sync:22222222-2222-4222-8222-222222222222',false);
DO $$ BEGIN
 IF EXISTS(SELECT 1 FROM realtime.messages) THEN RAISE EXCEPTION 'cross-tenant broadcast access'; END IF;
END $$;
SELECT set_config('test.topic','housemix-sync:11111111-1111-4111-8111-111111111111',false);
DO $$ BEGIN
 IF NOT EXISTS(SELECT 1 FROM realtime.messages) THEN RAISE EXCEPTION 'own channel inaccessible'; END IF;
 BEGIN
   INSERT INTO realtime.messages VALUES('housemix-sync:11111111-1111-4111-8111-111111111111','changed','{}',true);
   RAISE EXCEPTION 'client can forge broadcast';
 EXCEPTION WHEN insufficient_privilege THEN NULL;
 END;
END $$;
RESET ROLE;
