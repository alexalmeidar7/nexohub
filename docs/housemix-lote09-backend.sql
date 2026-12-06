-- Historical draft. Do not apply: its public likes trigger conflicts with the
-- private channel already deployed as 20261206175226_housemix_lote09_liked_songs_realtime.
-- Locutor-only invalidation is versioned separately as 20261206182429_housemix_lote09_locutor_realtime.
-- Review and apply in the production project separately from the local BAT.
-- No listener identifiers are returned. The reporting RPC only aggregates the authorized station.
BEGIN;
CREATE SCHEMA IF NOT EXISTS housemix_lote09_private;
REVOKE ALL ON SCHEMA housemix_lote09_private FROM PUBLIC,anon;
GRANT USAGE ON SCHEMA housemix_lote09_private TO authenticated;
CREATE OR REPLACE FUNCTION housemix_lote09_private.liked_songs(p_radio_id uuid)
RETURNS TABLE(titulo text,artista text,curtidas bigint)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
BEGIN
 IF auth.uid() IS NULL OR p_radio_id IS DISTINCT FROM public.current_tenant_user_id() THEN RAISE EXCEPTION 'forbidden' USING ERRCODE='42501'; END IF;
 RETURN QUERY WITH cleaned AS (
   SELECT m.user_id, trim(coalesce(nullif(trim(m.titulo),''),m.musica)) AS title,trim(m.artista) AS artist
   FROM public.music_likes m WHERE m.radio_user_id=p_radio_id AND m.user_id IS NOT NULL
 ) SELECT min(c.title),min(c.artist),count(DISTINCT c.user_id)
 FROM cleaned c WHERE coalesce(c.title,'')<>'' AND coalesce(c.artist,'')<>''
 GROUP BY lower(c.title),lower(c.artist) ORDER BY count(DISTINCT c.user_id) DESC,min(c.title),min(c.artist);
END $$;
REVOKE ALL ON FUNCTION housemix_lote09_private.liked_songs(uuid) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION housemix_lote09_private.liked_songs(uuid) TO authenticated;
CREATE OR REPLACE FUNCTION public.housemix_liked_songs_report(p_radio_id uuid)
RETURNS TABLE(titulo text,artista text,curtidas bigint) LANGUAGE sql STABLE SECURITY INVOKER SET search_path='' AS $$ SELECT * FROM housemix_lote09_private.liked_songs(p_radio_id) $$;
REVOKE ALL ON FUNCTION public.housemix_liked_songs_report(uuid) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.housemix_liked_songs_report(uuid) TO authenticated;
-- Broadcast invalidation ONLY (no row data, texts, names, votes, or listener IDs).
-- Send after row changes; database transactions also govern the notification.
CREATE OR REPLACE FUNCTION housemix_lote09_private.notify_change() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE old_owner uuid;new_owner uuid;prefix text;
BEGIN
 prefix:=CASE WHEN TG_TABLE_NAME='music_likes' THEN 'housemix-likes-' ELSE 'housemix-locutor-' END;
 IF TG_OP <> 'INSERT' THEN old_owner:=CASE WHEN TG_TABLE_NAME='music_likes' THEN (to_jsonb(OLD)->>'radio_user_id')::uuid ELSE (to_jsonb(OLD)->>'user_id')::uuid END; END IF;
 IF TG_OP <> 'DELETE' THEN new_owner:=CASE WHEN TG_TABLE_NAME='music_likes' THEN (to_jsonb(NEW)->>'radio_user_id')::uuid ELSE (to_jsonb(NEW)->>'user_id')::uuid END; END IF;
 IF old_owner IS NOT NULL THEN PERFORM realtime.send('{}'::jsonb,'changed',prefix||old_owner::text,false); END IF;
 IF new_owner IS NOT NULL AND new_owner IS DISTINCT FROM old_owner THEN PERFORM realtime.send('{}'::jsonb,'changed',prefix||new_owner::text,false); END IF;
 RETURN NULL;
EXCEPTION WHEN OTHERS THEN
 RAISE WARNING 'House Mix: notificação realtime indisponível'; RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION housemix_lote09_private.notify_change() FROM PUBLIC,anon,authenticated;
DO $$ DECLARE t text;BEGIN FOREACH t IN ARRAY ARRAY['testemunhais','promocoes','logos_patrocinadores','music_likes'] LOOP
 EXECUTE format('DROP TRIGGER IF EXISTS housemix_lote09_notify ON public.%I',t);
 EXECUTE format('CREATE TRIGGER housemix_lote09_notify AFTER INSERT OR UPDATE OR DELETE ON public.%I FOR EACH ROW EXECUTE FUNCTION housemix_lote09_private.notify_change()',t);
END LOOP;END $$;
COMMIT;
