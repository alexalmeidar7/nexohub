DO $$ BEGIN
 IF (SELECT count(*) FROM public.ouvintes)<>2 THEN RAISE EXCEPTION 'backfill count mismatch'; END IF;
 IF NOT EXISTS (SELECT 1 FROM public.ouvintes WHERE user_id='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa' AND email='real@example.test' AND cidade='City/GO') THEN RAISE EXCEPTION 'verified listener not recovered'; END IF;
 IF NOT EXISTS (SELECT 1 FROM public.ouvintes WHERE user_id='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb' AND nome='Admin preserved' AND telefone='admin phone' AND pontuacao=80 AND origem_cadastro='manual') THEN RAISE EXCEPTION 'existing CRM overwritten'; END IF;
 IF EXISTS (SELECT 1 FROM public.ouvintes WHERE email IN ('spoof@example.test','pending@example.test')) THEN RAISE EXCEPTION 'unverified email accepted'; END IF;
 IF has_function_privilege('authenticated','housemix_listener_internal.sync_profile(public.player_listener_profiles)','EXECUTE') THEN RAISE EXCEPTION 'public function access'; END IF;
END $$;
UPDATE public.player_listener_profiles SET setor='Bairro' WHERE radio_user_id='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa' AND auth_user_id='11111111-1111-4111-8111-111111111111';
INSERT INTO public.player_listener_profiles(auth_user_id,radio_user_id,nome,email,crm_origin) VALUES('33333333-3333-4333-8333-333333333333','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','Other','real@example.test','app');
DO $$ BEGIN
 IF (SELECT count(*) FROM public.ouvintes)<>3 THEN RAISE EXCEPTION 'repeat save or new profile count mismatch'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.ouvintes WHERE user_id='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa' AND email='real@example.test' AND setor='Bairro') THEN RAISE EXCEPTION 'missing profile update'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.ouvintes WHERE email='other@example.test' AND origem_cadastro='app') THEN RAISE EXCEPTION 'origin or identity mismatch'; END IF;
END $$;
