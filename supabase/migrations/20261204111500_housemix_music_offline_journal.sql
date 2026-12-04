-- Offline journal replay. Requires 20261203203500_housemix_music_authority.sql.
-- Review and test in isolated DB before production. No rows deleted or replaced.
BEGIN;
CREATE SCHEMA IF NOT EXISTS housemix_music_private;
REVOKE ALL ON SCHEMA housemix_music_private FROM PUBLIC,anon,authenticated;
CREATE TABLE IF NOT EXISTS housemix_music_private.replay_receipts (
 owner_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE RESTRICT,
 start_ms bigint NOT NULL, track_key text NOT NULL, tx bigint NOT NULL,
 status text NOT NULL CHECK(status IN ('processing','accepted','already_recorded','blocked')),
 created_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY(owner_id,start_ms)
);
ALTER TABLE housemix_music_private.replay_receipts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON housemix_music_private.replay_receipts FROM PUBLIC,anon,authenticated;
CREATE OR REPLACE FUNCTION public.housemix_history_guard() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE d jsonb; s bigint; at_time timestamptz;
BEGIN
 IF NOT public.housemix_music_valid(NEW.user_id,NEW.musica,NEW.artista) THEN RETURN NULL; END IF;
 SELECT dashboard_items INTO d FROM public.user_settings WHERE user_id=NEW.user_id;
 s:=public.housemix_music_start(d->>'music_start_time');
 -- Only the private replay RPC can create a current-transaction receipt.
 IF NEW.playback_start_ms IS NOT NULL AND EXISTS(SELECT 1 FROM housemix_music_private.replay_receipts r WHERE r.owner_id=NEW.user_id AND r.start_ms=NEW.playback_start_ms AND r.tx=txid_current() AND r.track_key=public.housemix_track_key(NEW.artista,NEW.musica) AND r.status='processing') THEN
  s:=NEW.playback_start_ms;
 ELSE
 IF s IS NULL OR public.housemix_track_key(NEW.artista,NEW.musica)<>public.housemix_track_key(d->>'music_current_artist',d->>'music_current_title') THEN RETURN NULL; END IF;
 IF NOT public.housemix_music_valid(NEW.user_id,d->>'music_current_title',d->>'music_current_artist') THEN RETURN NULL; END IF;
 IF NEW.playback_start_ms IS NOT NULL AND NEW.playback_start_ms<>s THEN RETURN NULL; END IF;
 END IF;
 PERFORM pg_advisory_xact_lock(hashtext(NEW.user_id::text),74521);
 at_time:=to_timestamp(s/1000.0);
 IF EXISTS(SELECT 1 FROM public.musicas_tocadas h WHERE h.user_id=NEW.user_id AND (h.playback_start_ms=s OR (h.created_at BETWEEN at_time-interval '15 seconds' AND at_time+interval '15 seconds' AND public.housemix_track_key(h.artista,h.musica)=public.housemix_track_key(NEW.artista,NEW.musica)))) THEN RETURN NULL; END IF;
 NEW.playback_start_ms:=s; NEW.created_at:=at_time; NEW.dia:=(at_time AT TIME ZONE 'America/Sao_Paulo')::date; NEW.horario:=(at_time AT TIME ZONE 'America/Sao_Paulo')::time;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.housemix_history_guard() FROM PUBLIC,anon,authenticated;

CREATE OR REPLACE FUNCTION housemix_music_private.replay(p_owner uuid,p_rows jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE j jsonb; ms bigint; t text; a text; c text; k text; at_time timestamptz; receipt record; ack jsonb:='[]'::jsonb; inserted integer;
BEGIN
 IF auth.uid() IS NULL OR auth.uid()<>p_owner OR NOT EXISTS(SELECT 1 FROM public.user_settings WHERE user_id=p_owner) THEN RAISE EXCEPTION 'not_authorized' USING ERRCODE='42501'; END IF;
 IF jsonb_typeof(p_rows) IS DISTINCT FROM 'array' OR jsonb_array_length(p_rows)>100 OR octet_length(p_rows::text)>500000 THEN RAISE EXCEPTION 'invalid_batch'; END IF;
 PERFORM pg_advisory_xact_lock(hashtext(p_owner::text),74521);
 FOR j IN SELECT value FROM jsonb_array_elements(p_rows) LOOP
  IF coalesce(j->>'start_ms','') !~ '^[0-9]{13}$' THEN CONTINUE; END IF;
  ms:=(j->>'start_ms')::bigint; at_time:=to_timestamp(ms/1000.0);
  IF at_time<now()-interval '30 days' OR at_time>now()+interval '1 minute' THEN CONTINUE; END IF;
  t:=btrim(coalesce(j->>'titulo','')); a:=btrim(coalesce(j->>'artista','')); c:=coalesce(j->>'capa','');
  IF length(t)>500 OR length(a)>500 OR length(c)>2048 THEN CONTINUE; END IF;
  k:=public.housemix_track_key(a,t);
  SELECT r.track_key,r.status INTO receipt FROM housemix_music_private.replay_receipts r WHERE r.owner_id=p_owner AND r.start_ms=ms;
  IF FOUND THEN
    IF receipt.track_key=k AND receipt.status<>'processing' THEN ack:=ack||to_jsonb(ms); END IF;
    CONTINUE;
  END IF;
  IF NOT public.housemix_music_valid(p_owner,t,a) THEN
    INSERT INTO housemix_music_private.replay_receipts(owner_id,start_ms,track_key,tx,status) VALUES(p_owner,ms,k,txid_current(),'blocked');
  ELSIF EXISTS(SELECT 1 FROM public.musicas_tocadas h WHERE h.user_id=p_owner AND public.housemix_track_key(h.artista,h.musica)=k AND (h.playback_start_ms=ms OR h.created_at BETWEEN at_time-interval '15 seconds' AND at_time+interval '15 seconds')) THEN
    INSERT INTO housemix_music_private.replay_receipts(owner_id,start_ms,track_key,tx,status) VALUES(p_owner,ms,k,txid_current(),'already_recorded');
  ELSIF EXISTS(SELECT 1 FROM public.musicas_tocadas h WHERE h.user_id=p_owner AND h.playback_start_ms=ms) THEN
    CONTINUE; -- conflicting metadata: retain local entry, never overwrite
  ELSE
    INSERT INTO housemix_music_private.replay_receipts(owner_id,start_ms,track_key,tx,status) VALUES(p_owner,ms,k,txid_current(),'processing');
    INSERT INTO public.musicas_tocadas(user_id,dia,horario,programa,artista,musica,created_at,capa_url,playback_start_ms)
    VALUES(p_owner,(at_time AT TIME ZONE 'America/Sao_Paulo')::date,(at_time AT TIME ZONE 'America/Sao_Paulo')::time,'',a,t,at_time,nullif(c,''),ms)
    ON CONFLICT(user_id,playback_start_ms) WHERE playback_start_ms IS NOT NULL DO NOTHING;
    GET DIAGNOSTICS inserted=ROW_COUNT;
    IF inserted<>1 THEN RAISE EXCEPTION 'journal_insert_not_confirmed'; END IF;
    UPDATE housemix_music_private.replay_receipts SET status='accepted' WHERE owner_id=p_owner AND start_ms=ms;
  END IF;
  ack:=ack||to_jsonb(ms);
 END LOOP;
 RETURN ack;
END $$;
REVOKE ALL ON FUNCTION housemix_music_private.replay(uuid,jsonb) FROM PUBLIC,anon,authenticated;
GRANT USAGE ON SCHEMA housemix_music_private TO authenticated;
GRANT EXECUTE ON FUNCTION housemix_music_private.replay(uuid,jsonb) TO authenticated;
CREATE OR REPLACE FUNCTION public.housemix_replay_music_journal(p_owner uuid,p_rows jsonb)
RETURNS jsonb LANGUAGE sql SECURITY INVOKER SET search_path='' AS $$ SELECT housemix_music_private.replay(p_owner,p_rows) $$;
REVOKE ALL ON FUNCTION public.housemix_replay_music_journal(uuid,jsonb) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.housemix_replay_music_journal(uuid,jsonb) TO authenticated;
COMMIT;
