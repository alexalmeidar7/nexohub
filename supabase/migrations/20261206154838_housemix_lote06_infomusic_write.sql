DO $migration$ BEGIN
IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname='public' AND tablename='infomusic' AND policyname='housemix_station_infomusic_insert') THEN
CREATE POLICY housemix_station_infomusic_insert ON public.infomusic FOR INSERT TO authenticated WITH CHECK ((SELECT auth.uid()) IS NOT NULL AND user_id=(SELECT public.current_tenant_user_id()) AND EXISTS (SELECT 1 FROM public.user_settings s WHERE s.user_id=infomusic.user_id));
END IF;
IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname='public' AND tablename='infomusic' AND policyname='housemix_station_infomusic_update') THEN
CREATE POLICY housemix_station_infomusic_update ON public.infomusic FOR UPDATE TO authenticated USING ((SELECT auth.uid()) IS NOT NULL AND user_id=(SELECT public.current_tenant_user_id()) AND EXISTS (SELECT 1 FROM public.user_settings s WHERE s.user_id=infomusic.user_id)) WITH CHECK ((SELECT auth.uid()) IS NOT NULL AND user_id=(SELECT public.current_tenant_user_id()) AND EXISTS (SELECT 1 FROM public.user_settings s WHERE s.user_id=infomusic.user_id));
END IF;
END $migration$;
