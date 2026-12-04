-- House Mix: central music history, shared curiosity catalog, non-destructive migration.
-- Validate in a test database first. The local BAT only copies this migration; it does not run it.
BEGIN;
CREATE OR REPLACE FUNCTION public.housemix_music_label(v text) RETURNS text LANGUAGE sql IMMUTABLE SET search_path='' AS $$
 SELECT lower(btrim(regexp_replace(coalesce(v,''),'[[:space:]]+',' ','g')))
$$;
CREATE OR REPLACE FUNCTION public.housemix_track_key(a text,m text) RETURNS text LANGUAGE sql IMMUTABLE SET search_path='' AS $$
 SELECT public.housemix_music_label(a)||'::'||public.housemix_music_label(m)
$$;
CREATE OR REPLACE FUNCTION public.housemix_is_real_break(t text,a text) RETURNS boolean LANGUAGE sql IMMUTABLE SET search_path='' AS $$
 SELECT public.housemix_music_label(t) IN ('break','intervalo','commercial break','intervalo comercial') OR public.housemix_music_label(a) IN ('break','intervalo','commercial break','intervalo comercial')
$$;
CREATE OR REPLACE FUNCTION public.housemix_music_start(v text) RETURNS bigint LANGUAGE sql IMMUTABLE SET search_path='' AS $$
 SELECT CASE WHEN v ~ '^[0-9]{13}$' THEN v::bigint ELSE NULL END
$$;
CREATE OR REPLACE FUNCTION public.housemix_music_blocked(p_owner uuid,t text,a text) RETURNS boolean LANGUAGE sql STABLE SECURITY INVOKER SET search_path='' AS $$
 SELECT EXISTS(SELECT 1 FROM public.infomusic_excecoes e WHERE e.user_id=p_owner AND public.housemix_music_label(e.termo)<>'' AND
 (strpos(public.housemix_music_label(t),public.housemix_music_label(e.termo))>0 OR strpos(public.housemix_music_label(a),public.housemix_music_label(e.termo))>0))
 OR EXISTS(SELECT 1 FROM public.user_settings s CROSS JOIN LATERAL regexp_split_to_table(coalesce(s.infomusic_excecoes,''),',') e(term) WHERE s.user_id=p_owner AND public.housemix_music_label(e.term)<>'' AND (strpos(public.housemix_music_label(t),public.housemix_music_label(e.term))>0 OR strpos(public.housemix_music_label(a),public.housemix_music_label(e.term))>0))
$$;
CREATE OR REPLACE FUNCTION public.housemix_music_valid(p_owner uuid,t text,a text) RETURNS boolean LANGUAGE sql STABLE SECURITY INVOKER SET search_path='' AS $$
 SELECT public.housemix_music_label(t) NOT IN ('','sem título','sem titulo','aguardando leitura...','sem reprodução','sem reproducao','standby musical','stopped') AND public.housemix_music_label(a) NOT IN ('','desconhecido','standby musical','stopped') AND NOT public.housemix_is_real_break(t,a) AND NOT public.housemix_music_blocked(p_owner,t,a)
$$;
-- Old rows keep their original identifiers/timestamps. New rows get a canonical play identifier.
ALTER TABLE public.musicas_tocadas ADD COLUMN IF NOT EXISTS playback_start_ms bigint;
CREATE UNIQUE INDEX IF NOT EXISTS housemix_playback_start_unique ON public.musicas_tocadas(user_id,playback_start_ms) WHERE playback_start_ms IS NOT NULL;
CREATE INDEX IF NOT EXISTS housemix_infomusic_station_track_idx ON public.infomusic(user_id,public.housemix_track_key(artista,musica));
-- Shared catalog is separate from the station-specific pending queue. Original infomusic remains intact.
CREATE TABLE IF NOT EXISTS public.music_curiosity_catalog (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), artista text NOT NULL, musica text NOT NULL,
 track_key text NOT NULL UNIQUE, curiosidade text NOT NULL CHECK(length(btrim(curiosidade))>0),
 deezer_artist_img text, created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.music_curiosity_catalog ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.music_curiosity_catalog FROM PUBLIC,anon,authenticated;
GRANT SELECT ON public.music_curiosity_catalog TO authenticated;
GRANT SELECT,INSERT,UPDATE ON public.music_curiosity_catalog TO service_role;
DROP POLICY IF EXISTS housemix_station_catalog_read ON public.music_curiosity_catalog;
CREATE POLICY housemix_station_catalog_read ON public.music_curiosity_catalog FOR SELECT TO authenticated USING (auth.uid() IS NOT NULL AND EXISTS(SELECT 1 FROM public.user_settings s WHERE s.user_id=public.current_tenant_user_id()));
-- Existing clients write their own pending/manual curiosity records. Never grant cross-tenant writes.
GRANT INSERT,UPDATE ON public.infomusic TO authenticated;
DROP POLICY IF EXISTS housemix_station_infomusic_insert ON public.infomusic;
CREATE POLICY housemix_station_infomusic_insert ON public.infomusic FOR INSERT TO authenticated WITH CHECK (user_id=(select public.current_tenant_user_id()) AND EXISTS(SELECT 1 FROM public.user_settings s WHERE s.user_id=infomusic.user_id));
DROP POLICY IF EXISTS housemix_station_infomusic_update ON public.infomusic;
CREATE POLICY housemix_station_infomusic_update ON public.infomusic FOR UPDATE TO authenticated USING (user_id=(select public.current_tenant_user_id()) AND EXISTS(SELECT 1 FROM public.user_settings s WHERE s.user_id=infomusic.user_id)) WITH CHECK (user_id=(select public.current_tenant_user_id()) AND EXISTS(SELECT 1 FROM public.user_settings s WHERE s.user_id=infomusic.user_id));
INSERT INTO public.music_curiosity_catalog(artista,musica,track_key,curiosidade,deezer_artist_img,created_at)
SELECT DISTINCT ON(public.housemix_track_key(artista,musica)) artista,musica,public.housemix_track_key(artista,musica),curiosidade,deezer_artist_img,created_at FROM public.infomusic
WHERE nullif(btrim(curiosidade),'') IS NOT NULL AND nullif(btrim(artista),'') IS NOT NULL AND nullif(btrim(musica),'') IS NOT NULL
ORDER BY public.housemix_track_key(artista,musica),created_at DESC,id DESC ON CONFLICT(track_key) DO NOTHING;
CREATE OR REPLACE FUNCTION public.housemix_sync_curiosity_catalog() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 IF nullif(btrim(NEW.curiosidade),'') IS NOT NULL AND nullif(btrim(NEW.artista),'') IS NOT NULL AND nullif(btrim(NEW.musica),'') IS NOT NULL THEN
  INSERT INTO public.music_curiosity_catalog(artista,musica,track_key,curiosidade,deezer_artist_img)
  VALUES(NEW.artista,NEW.musica,public.housemix_track_key(NEW.artista,NEW.musica),NEW.curiosidade,NEW.deezer_artist_img)
  ON CONFLICT(track_key) DO UPDATE SET curiosidade=excluded.curiosidade,deezer_artist_img=coalesce(excluded.deezer_artist_img,public.music_curiosity_catalog.deezer_artist_img);
 END IF; RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.housemix_sync_curiosity_catalog() FROM PUBLIC,anon,authenticated;
DROP TRIGGER IF EXISTS housemix_shared_curiosity_write ON public.infomusic;
CREATE TRIGGER housemix_shared_curiosity_write AFTER INSERT OR UPDATE OF curiosidade ON public.infomusic FOR EACH ROW EXECUTE FUNCTION public.housemix_sync_curiosity_catalog();
-- Serialize same-station writes and reject stale labels from cached readers/enrichment.
CREATE OR REPLACE FUNCTION public.housemix_guard_music_snapshot() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE d jsonb:=coalesce(NEW.dashboard_items,'{}'); o jsonb:='{}'; t text; a text; ns bigint; os bigint; old_key text; new_key text; k text; same_track boolean; old_duration numeric:=180; ex jsonb;
BEGIN
 IF TG_OP='UPDATE' THEN o:=coalesce(OLD.dashboard_items,'{}'); IF d IS NOT DISTINCT FROM o THEN RETURN NEW; END IF; END IF;
 IF jsonb_typeof(d)<>'object' THEN RETURN NEW; END IF;
 IF NOT (d?'music_current_title' OR d?'music_current_artist' OR d?'music_start_time') THEN RETURN NEW; END IF;
 t:=coalesce(d->>'music_current_title',''); a:=coalesce(d->>'music_current_artist','');
 ns:=public.housemix_music_start(d->>'music_start_time'); os:=public.housemix_music_start(o->>'music_start_time');
 old_key:=public.housemix_track_key(o->>'music_current_artist',o->>'music_current_title'); new_key:=public.housemix_track_key(a,t); same_track:=old_key=new_key;
 IF (ns IS NOT NULL AND os IS NOT NULL AND ns<os) OR (ns=os AND NOT same_track AND new_key<>'::' AND old_key<>'::') THEN
  -- Preserve non-music settings from this write; reject only stale music fields.
  FOR k IN SELECT key FROM jsonb_object_keys(d||o) key WHERE key LIKE 'music_current_%' OR key IN ('music_start_time','music_deezer_artist_img','music_source') LOOP
   IF o?k THEN d:=jsonb_set(d,ARRAY[k],o->k,true); ELSE d:=d-k; END IF;
  END LOOP; NEW.dashboard_items:=d; RETURN NEW;
 END IF;
 IF (o->>'music_current_duration') ~ '^[0-9]+(\.[0-9]+)?$' THEN old_duration:=greatest(1,least(7200,(o->>'music_current_duration')::numeric)); END IF;
 -- Redundant readers frequently assign a slightly different wall-clock time to the same execution.
 -- Keep the original start while the execution is still active. A genuinely later start is allowed.
 IF same_track AND new_key<>'::' AND ns IS NOT NULL AND os IS NOT NULL AND ns>=os AND ns-os<least(30000,old_duration*1000) THEN
  d:=jsonb_set(d,'{music_start_time}',to_jsonb(os)); ns:=os;
 END IF;
 IF new_key<>'::' AND NOT public.housemix_is_real_break(t,a) AND public.housemix_music_blocked(NEW.user_id,t,a) THEN
  SELECT jsonb_build_object('id',e.id,'termo',e.termo,'capa_url',e.capa_url,'artista_url',e.artista_url,'background_url',e.background_url) INTO ex FROM public.infomusic_excecoes e WHERE e.user_id=NEW.user_id AND public.housemix_music_label(e.termo)<>'' AND (strpos(public.housemix_music_label(t),public.housemix_music_label(e.termo))>0 OR strpos(public.housemix_music_label(a),public.housemix_music_label(e.termo))>0) ORDER BY length(e.termo) DESC LIMIT 1;
  d:=d||jsonb_build_object('music_current_title','','music_current_artist','','music_current_duration',0,'music_current_duracao',0,'music_current_cover',coalesce(ex->>'capa_url',''),'music_deezer_artist_img',coalesce(ex->>'background_url',ex->>'artista_url',''),'music_current_curiosity','','music_current_curiosity_track','','music_current_curiosity_expires_at',NULL,'music_current_excecao',coalesce(ex,jsonb_build_object('termo','bloqueado')));
 ELSIF new_key<>'::' AND NOT same_track THEN d:=d||jsonb_build_object('music_current_excecao',NULL); END IF;
 NEW.dashboard_items:=d; RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.housemix_guard_music_snapshot() FROM PUBLIC,anon,authenticated;
DROP TRIGGER IF EXISTS housemix_music_snapshot_before ON public.user_settings;
CREATE TRIGGER housemix_music_snapshot_before BEFORE INSERT OR UPDATE OF dashboard_items ON public.user_settings FOR EACH ROW EXECUTE FUNCTION public.housemix_guard_music_snapshot();
-- All legacy history writers must agree with the current database snapshot. Logs never set the on-air song.
CREATE OR REPLACE FUNCTION public.housemix_history_guard() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE d jsonb; s bigint; at_time timestamptz;
BEGIN
 IF NOT public.housemix_music_valid(NEW.user_id,NEW.musica,NEW.artista) THEN RETURN NULL; END IF;
 SELECT dashboard_items INTO d FROM public.user_settings WHERE user_id=NEW.user_id;
 s:=public.housemix_music_start(d->>'music_start_time');
 IF s IS NULL OR public.housemix_track_key(NEW.artista,NEW.musica)<>public.housemix_track_key(d->>'music_current_artist',d->>'music_current_title') THEN RETURN NULL; END IF;
 IF NOT public.housemix_music_valid(NEW.user_id,d->>'music_current_title',d->>'music_current_artist') THEN RETURN NULL; END IF;
 IF NEW.playback_start_ms IS NOT NULL AND NEW.playback_start_ms<>s THEN RETURN NULL; END IF;
 PERFORM pg_advisory_xact_lock(hashtext(NEW.user_id::text),74521);
 at_time:=to_timestamp(s/1000.0);
 IF EXISTS(SELECT 1 FROM public.musicas_tocadas h WHERE h.user_id=NEW.user_id AND (h.playback_start_ms=s OR (h.playback_start_ms IS NULL AND h.created_at BETWEEN at_time-interval '15 seconds' AND at_time+interval '15 seconds' AND public.housemix_track_key(h.artista,h.musica)=public.housemix_track_key(NEW.artista,NEW.musica)))) THEN RETURN NULL; END IF;
 NEW.playback_start_ms:=s; NEW.created_at:=at_time; NEW.dia:=(at_time AT TIME ZONE 'America/Sao_Paulo')::date; NEW.horario:=(at_time AT TIME ZONE 'America/Sao_Paulo')::time;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.housemix_history_guard() FROM PUBLIC,anon,authenticated;
DROP TRIGGER IF EXISTS housemix_history_guard_before ON public.musicas_tocadas;
CREATE TRIGGER housemix_history_guard_before BEFORE INSERT ON public.musicas_tocadas FOR EACH ROW EXECUTE FUNCTION public.housemix_history_guard();
CREATE OR REPLACE FUNCTION public.record_music_history_backend(p_user_id uuid,p_title text,p_artist text,p_at timestamptz DEFAULT now(),p_programa text DEFAULT NULL,p_capa_url text DEFAULT NULL) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 IF p_user_id IS NULL OR NOT public.housemix_music_valid(p_user_id,p_title,p_artist) THEN RETURN; END IF;
 INSERT INTO public.musicas_tocadas(user_id,dia,horario,programa,artista,musica,created_at,capa_url) VALUES(p_user_id,(p_at AT TIME ZONE 'America/Sao_Paulo')::date,(p_at AT TIME ZONE 'America/Sao_Paulo')::time,coalesce(p_programa,''),btrim(p_artist),btrim(p_title),p_at,p_capa_url) ON CONFLICT(user_id,playback_start_ms) WHERE playback_start_ms IS NOT NULL DO NOTHING;
END $$;
REVOKE ALL ON FUNCTION public.record_music_history_backend(uuid,text,text,timestamptz,text,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.record_music_history_backend(uuid,text,text,timestamptz,text,text) TO service_role;
CREATE OR REPLACE FUNCTION public.capture_music_from_dashboard() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE d jsonb:=coalesce(NEW.dashboard_items,'{}'); s bigint; o jsonb:='{}';
BEGIN
 IF TG_OP='UPDATE' THEN o:=coalesce(OLD.dashboard_items,'{}'); END IF;
 s:=public.housemix_music_start(d->>'music_start_time');
 IF s IS NULL OR NOT public.housemix_music_valid(NEW.user_id,d->>'music_current_title',d->>'music_current_artist') THEN RETURN NEW; END IF;
 IF public.housemix_track_key(d->>'music_current_artist',d->>'music_current_title')=public.housemix_track_key(o->>'music_current_artist',o->>'music_current_title') AND d->>'music_start_time' IS NOT DISTINCT FROM o->>'music_start_time' THEN RETURN NEW; END IF;
 PERFORM public.record_music_history_backend(NEW.user_id,d->>'music_current_title',d->>'music_current_artist',to_timestamp(s/1000.0),coalesce(d->>'music_current_program',''),nullif(d->>'music_current_cover',''));
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.capture_music_from_dashboard() FROM PUBLIC,anon,authenticated;
DROP TRIGGER IF EXISTS capture_music_from_dashboard ON public.user_settings;
CREATE TRIGGER capture_music_from_dashboard AFTER INSERT OR UPDATE OF dashboard_items ON public.user_settings FOR EACH ROW EXECUTE FUNCTION public.capture_music_from_dashboard();
-- XML upload history is diagnostic telemetry, never a second music writer.
CREATE OR REPLACE FUNCTION public.capture_music_from_xml_upload() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$ BEGIN RETURN NEW; END $$;
REVOKE ALL ON FUNCTION public.capture_music_from_xml_upload() FROM PUBLIC,anon,authenticated;
-- Queue is written in the same transaction as an accepted play, independent of open pages.
CREATE OR REPLACE FUNCTION public.housemix_queue_missing_curiosity() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE k text:=public.housemix_track_key(NEW.artista,NEW.musica);
BEGIN
 IF NOT EXISTS(SELECT 1 FROM auth.users WHERE id=NEW.user_id) THEN RETURN NEW; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.music_curiosity_catalog c WHERE c.track_key=k) AND NOT EXISTS(SELECT 1 FROM public.infomusic i WHERE i.user_id=NEW.user_id AND public.housemix_track_key(i.artista,i.musica)=k) THEN
  INSERT INTO public.infomusic(user_id,artista,musica,curiosidade) VALUES(NEW.user_id,NEW.artista,NEW.musica,'');
 END IF; RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.housemix_queue_missing_curiosity() FROM PUBLIC,anon,authenticated;
DROP TRIGGER IF EXISTS housemix_history_queue_missing ON public.musicas_tocadas;
CREATE TRIGGER housemix_history_queue_missing AFTER INSERT ON public.musicas_tocadas FOR EACH ROW EXECUTE FUNCTION public.housemix_queue_missing_curiosity();
-- Fill missing queue from existing history, not just the last 50. No old history is deleted.
INSERT INTO public.infomusic(user_id,artista,musica,curiosidade,created_at)
SELECT h.user_id,h.artista,h.musica,'',h.created_at FROM (
 SELECT DISTINCT ON (m.user_id,public.housemix_track_key(m.artista,m.musica)) m.user_id,m.artista,m.musica,m.created_at
 FROM public.musicas_tocadas m JOIN auth.users u ON u.id=m.user_id
 WHERE public.housemix_music_valid(m.user_id,m.musica,m.artista)
 ORDER BY m.user_id,public.housemix_track_key(m.artista,m.musica),m.created_at DESC,m.id DESC
) h WHERE NOT EXISTS(SELECT 1 FROM public.music_curiosity_catalog c WHERE c.track_key=public.housemix_track_key(h.artista,h.musica))
 AND NOT EXISTS(SELECT 1 FROM public.infomusic i WHERE i.user_id=h.user_id AND public.housemix_track_key(i.artista,i.musica)=public.housemix_track_key(h.artista,h.musica));
COMMIT;
