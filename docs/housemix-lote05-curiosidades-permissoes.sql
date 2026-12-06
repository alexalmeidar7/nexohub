-- MINUTA ADITIVA. NAO EXECUTAR AUTOMATICAMENTE.
-- Problema confirmado: infomusic possui apenas política SELECT, apesar dos grants de escrita.
-- Aplicar mediante autorização de publicação e migration versionada; a migration existente
-- 20261203203500_housemix_music_authority.sql também prevê essas policies. Não aplicar ambas sem reconciliar.
BEGIN;
-- O projeto já tem RLS ativo. Reforçar sem desabilitar a proteção.
ALTER TABLE public.infomusic ENABLE ROW LEVEL SECURITY;
GRANT INSERT, UPDATE ON public.infomusic TO authenticated;
DO $$ BEGIN
 IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname='public' AND tablename='infomusic' AND policyname='housemix_station_infomusic_insert') THEN
  CREATE POLICY housemix_station_infomusic_insert ON public.infomusic FOR INSERT TO authenticated WITH CHECK (user_id=(SELECT public.current_tenant_user_id()) AND EXISTS (SELECT 1 FROM public.user_settings s WHERE s.user_id=infomusic.user_id));
 END IF;
 IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname='public' AND tablename='infomusic' AND policyname='housemix_station_infomusic_update') THEN
  CREATE POLICY housemix_station_infomusic_update ON public.infomusic FOR UPDATE TO authenticated USING (user_id=(SELECT public.current_tenant_user_id()) AND EXISTS (SELECT 1 FROM public.user_settings s WHERE s.user_id=infomusic.user_id)) WITH CHECK (user_id=(SELECT public.current_tenant_user_id()) AND EXISTS (SELECT 1 FROM public.user_settings s WHERE s.user_id=infomusic.user_id));
 END IF;
END $$;
COMMIT;
-- Verificação somente leitura após publicação:
SELECT policyname,cmd FROM pg_policies WHERE schemaname='public' AND tablename='infomusic';
