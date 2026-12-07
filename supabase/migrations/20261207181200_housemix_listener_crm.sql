-- Synchronize verified player profiles into the station CRM without trusting client email.
-- Existing CRM fields and scores are retained. No deletes or schema replacement.
BEGIN;
SET LOCAL lock_timeout = '5s';
ALTER TABLE public.player_listener_profiles ADD COLUMN IF NOT EXISTS crm_origin text CHECK (crm_origin IN ('player_site','app'));
CREATE SCHEMA IF NOT EXISTS housemix_listener_internal;
REVOKE ALL ON SCHEMA housemix_listener_internal FROM PUBLIC,anon,authenticated;
CREATE FUNCTION housemix_listener_internal.sync_profile(p public.player_listener_profiles)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE verified_email text; existing_id uuid; matches integer; city text; rules jsonb; points numeric;
BEGIN
 SELECT lower(trim(u.email)) INTO verified_email FROM auth.users u
 WHERE u.id=p.auth_user_id AND NOT coalesce(u.is_anonymous,false) AND u.email_confirmed_at IS NOT NULL;
 IF nullif(verified_email,'') IS NULL OR NOT EXISTS(SELECT 1 FROM public.empresa_config e WHERE e.user_id=p.radio_user_id) THEN RETURN; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended(p.radio_user_id::text,0));
 city:=nullif(concat_ws('/',nullif(trim(p.cidade),''),nullif(trim(p.estado),'')),'');
 SELECT count(*),(array_agg(o.id ORDER BY o.created_at,o.id))[1] INTO matches,existing_id FROM public.ouvintes o
 WHERE o.user_id=p.radio_user_id AND lower(trim(o.email))=verified_email;
 IF matches>1 THEN RETURN; END IF;
 IF matches=0 THEN
  -- Only link an email-less legacy record by a unique matching CPF or phone.
  SELECT count(*),(array_agg(o.id ORDER BY o.created_at,o.id))[1] INTO matches,existing_id FROM public.ouvintes o
  WHERE o.user_id=p.radio_user_id AND nullif(trim(o.email),'') IS NULL AND (
   (nullif(regexp_replace(coalesce(p.cpf,''),'[^0-9]','','g'),'') IS NOT NULL AND regexp_replace(coalesce(o.cpf,''),'[^0-9]','','g')=regexp_replace(p.cpf,'[^0-9]','','g')) OR
   (nullif(regexp_replace(coalesce(p.whatsapp,''),'[^0-9]','','g'),'') IS NOT NULL AND regexp_replace(coalesce(o.telefone,''),'[^0-9]','','g')=regexp_replace(p.whatsapp,'[^0-9]','','g')));
  IF matches>1 THEN RETURN; END IF;
 END IF;
 IF existing_id IS NOT NULL THEN
  UPDATE public.ouvintes o SET nome=coalesce(nullif(trim(o.nome),''),nullif(trim(p.nome),''),split_part(verified_email,'@',1)),
   email=coalesce(nullif(trim(o.email),''),verified_email),cpf=coalesce(nullif(trim(o.cpf),''),nullif(trim(p.cpf),'')),telefone=coalesce(nullif(trim(o.telefone),''),nullif(trim(p.whatsapp),'')),
   sexo=coalesce(nullif(trim(o.sexo),''),nullif(trim(p.sexo),'')),data_nascimento=coalesce(o.data_nascimento,p.data_nascimento),
   cidade=coalesce(nullif(trim(o.cidade),''),city),setor=coalesce(nullif(trim(o.setor),''),nullif(trim(p.setor),''))
  WHERE o.id=existing_id AND o.user_id=p.radio_user_id AND NOT o.banido;
 ELSE
  SELECT dashboard_items->'pontuacao_rules_cadastro' INTO rules FROM public.user_settings WHERE user_id=p.radio_user_id LIMIT 1;
  SELECT coalesce(sum(CASE WHEN coalesce(rules->>k,'') ~ '^[0-9]+(\.[0-9]+)?$' THEN (rules->>k)::numeric ELSE d END),0) INTO points
   FROM (VALUES ('nome',10,nullif(trim(p.nome),'')),('cpf',15,nullif(trim(p.cpf),'')),('telefone',15,nullif(trim(p.whatsapp),'')),('email',10,verified_email),('sexo',5,nullif(trim(p.sexo),'')),('data_nascimento',10,p.data_nascimento::text),('cidade',5,nullif(trim(p.cidade),'')),('uf',5,nullif(trim(p.estado),'')),('setor',5,nullif(trim(p.setor),''))) v(k,d,val) WHERE val IS NOT NULL;
  INSERT INTO public.ouvintes(user_id,nome,email,cpf,telefone,sexo,data_nascimento,cidade,setor,pontuacao,origem_cadastro)
  VALUES(p.radio_user_id,coalesce(nullif(trim(p.nome),''),split_part(verified_email,'@',1)),verified_email,nullif(trim(p.cpf),''),nullif(trim(p.whatsapp),''),nullif(trim(p.sexo),''),p.data_nascimento,city,nullif(trim(p.setor),''),points,coalesce(p.crm_origin,'player_site'));
 END IF;
END $$;
REVOKE ALL ON FUNCTION housemix_listener_internal.sync_profile(public.player_listener_profiles) FROM PUBLIC,anon,authenticated;
CREATE FUNCTION housemix_listener_internal.on_profile() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN PERFORM housemix_listener_internal.sync_profile(NEW); RETURN NEW; END $$;
REVOKE ALL ON FUNCTION housemix_listener_internal.on_profile() FROM PUBLIC,anon,authenticated;
CREATE TRIGGER housemix_sync_listener_crm AFTER INSERT OR UPDATE OF nome,email,cpf,whatsapp,sexo,data_nascimento,cidade,estado,setor,crm_origin ON public.player_listener_profiles FOR EACH ROW EXECUTE FUNCTION housemix_listener_internal.on_profile();
-- Backfill actual authenticated, verified profiles, preserving original records.
DO $$ DECLARE p public.player_listener_profiles; BEGIN FOR p IN SELECT * FROM public.player_listener_profiles ORDER BY radio_user_id,id LOOP PERFORM housemix_listener_internal.sync_profile(p); END LOOP; END $$;
DO $$ BEGIN IF NOT EXISTS(SELECT 1 FROM pg_publication_tables WHERE pubname='supabase_realtime' AND schemaname='public' AND tablename='ouvintes') THEN ALTER PUBLICATION supabase_realtime ADD TABLE public.ouvintes; END IF; END $$;
COMMIT;
