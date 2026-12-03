-- V32: reuse current YouTube cache and align existing points/undo contracts.
-- No historical rows are changed by applying this migration.
CREATE OR REPLACE FUNCTION public.nexo_history_reward(p_radio uuid, p_items jsonb)
 RETURNS numeric
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare uid uuid:=auth.uid(); n int; key text; total int; awarded int;
begin
 if uid is null or coalesce((select is_anonymous from auth.users where id=uid),true) then raise exception 'login_required';end if;
 if jsonb_typeof(p_items)<>'array' or jsonb_array_length(p_items)<>8 then raise exception 'invalid_batch';end if;
 perform pg_advisory_xact_lock(hashtextextended(uid::text||p_radio::text,0));
 for key in select distinct value from jsonb_array_elements_text(p_items) loop
  if length(key)<=512 and exists(select 1 from public.musicas_tocadas m where m.user_id=p_radio and concat_ws('|',m.dia::text,left(m.horario::text,8),m.musica,m.artista)=key and m.created_at>now()-interval '7 days') then
   insert into nexo_rewards_private.history_seen values(uid,p_radio,key) on conflict do nothing;
  end if;
 end loop;
 select count(*) into total from nexo_rewards_private.history_seen where user_id=uid and radio_user_id=p_radio;
 select count(*) into awarded from public.nexo_listener_point_events where user_id=uid and radio_user_id=p_radio and event_key like 'history8:%';
 for n in awarded+1..least(total/8,awarded+1) loop
  insert into public.nexo_listener_point_events(user_id,radio_user_id,event_key,points) values(uid,p_radio,'history8:'||n,1) on conflict do nothing;
 end loop;
 return public.nexo_profile_points_total(p_radio,'');
end;$function$;
CREATE OR REPLACE FUNCTION public.nexo_listener_points_total(p_radio uuid)
RETURNS numeric LANGUAGE sql STABLE SECURITY INVOKER SET search_path='' AS $$
 SELECT public.nexo_profile_points_total(p_radio,'')
$$;
CREATE INDEX IF NOT EXISTS nexo_youtube_cache_query_idx
ON public.music_likes_youtube_cache(user_id, lower(btrim(artista)||' '||btrim(titulo)));
CREATE INDEX IF NOT EXISTS nexo_music_likes_query_idx
ON public.music_likes(user_id, lower(btrim(artista)||' '||btrim(coalesce(nullif(titulo,''),musica))));
CREATE OR REPLACE FUNCTION public.nexo_youtube_cache_lookup(p_queries text[])
RETURNS TABLE(query text, artista text, titulo text, video_id text, thumbnail text, created_at timestamptz)
LANGUAGE sql STABLE SECURITY INVOKER SET search_path='' AS $$
 SELECT q.query,coalesce(c.artista,l.artista),coalesce(c.titulo,l.titulo),c.video_id,c.thumbnail,c.created_at
 FROM (select distinct btrim(v) as query from unnest(p_queries[1:10]) v where length(btrim(v)) between 1 and 300) q
 LEFT JOIN LATERAL (select c.* from public.music_likes_youtube_cache c where c.user_id=auth.uid() and lower(btrim(c.artista)||' '||btrim(c.titulo))=lower(q.query) order by c.created_at desc limit 1) c on true
 LEFT JOIN LATERAL (select l.artista,coalesce(nullif(l.titulo,''),l.musica) as titulo from public.music_likes l where l.user_id=auth.uid() and lower(btrim(l.artista)||' '||btrim(coalesce(nullif(l.titulo,''),l.musica)))=lower(q.query) order by l.created_at desc limit 1) l on c.titulo is null
 WHERE auth.uid() is not null and coalesce(c.titulo,l.titulo) is not null
$$;
REVOKE ALL ON FUNCTION public.nexo_youtube_cache_lookup(text[]) FROM public,anon;
GRANT EXECUTE ON FUNCTION public.nexo_youtube_cache_lookup(text[]) TO authenticated;
CREATE OR REPLACE FUNCTION public.nexo_tv_undo_vote(p_kind text,p_id uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
declare uid uuid:=auth.uid(); b public.batalhas_agendadas%rowtype; p public.enquetes_agendadas%rowtype; n1 bigint; n2 bigint; p1 integer; p2 integer; n integer;
begin
 if uid is null or coalesce((select is_anonymous from auth.users where id=uid),true) then raise exception 'login_required';end if;
 if p_kind='poll' then
   select * into p from public.enquetes_agendadas where id=p_id;
   if not found or p.data_enquete<>(now() at time zone 'America/Sao_Paulo')::date
      or to_char(now() at time zone 'America/Sao_Paulo','HH24:MI')<left(p.horario_inicio,5)
      or to_char(now() at time zone 'America/Sao_Paulo','HH24:MI')>left(p.horario_fim,5)
   then return jsonb_build_object('ok',false,'reason','poll_closed');end if;
   -- The existing user-initiated undo operation only affects the caller's vote.
   delete from public.player_poll_votes where poll_id=p_id and voter_id=uid;
 elsif p_kind='battle' then
   select * into b from public.batalhas_agendadas where id=p_id for update;
   if not found or not nexo_tv_private.battle_is_active_v24(b.data_batalha,b.horario_inicio,b.horario_fim)
   then return jsonb_build_object('ok',false,'reason','battle_closed');end if;
   delete from nexo_tv_private.battle_votes_v24 where battle_id=p_id and voter_id=uid;
   get diagnostics n=row_count;
   if n=0 then return jsonb_build_object('ok',true,'p1',coalesce(b.artista1_porcentagem,0),'p2',coalesce(b.artista2_porcentagem,0));end if;
   select count(*) filter(where choice=1),count(*) filter(where choice=2) into n1,n2 from nexo_tv_private.battle_votes_v24 where battle_id=p_id;
   if n1+n2=0 then p1:=0;p2:=0;else p1:=round(100.0*n1/(n1+n2));p2:=100-p1;end if;
   update public.batalhas_agendadas set artista1_porcentagem=p1,artista2_porcentagem=p2 where id=p_id;
   return jsonb_build_object('ok',true,'p1',p1,'p2',p2);
 else raise exception 'invalid_kind';end if;
 return jsonb_build_object('ok',true);
end
$$;
-- Reject cross-station friendships on future inserts/identity changes; preserve all existing rows.
CREATE OR REPLACE FUNCTION nexo_v25_private.guard_friendship_station() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
begin
 if TG_OP='UPDATE' and (new.radio_user_id,new.requester_id,new.recipient_id) is distinct from (old.radio_user_id,old.requester_id,old.recipient_id) then raise exception 'friendship_identity_immutable';end if;
 if new.requester_id=new.recipient_id or not exists(select 1 from public.player_listener_profiles where id=new.requester_id and radio_user_id=new.radio_user_id) or not exists(select 1 from public.player_listener_profiles where id=new.recipient_id and radio_user_id=new.radio_user_id) then raise exception 'invalid_friendship_station';end if;
 return new;
end
$$;
REVOKE ALL ON FUNCTION nexo_v25_private.guard_friendship_station() FROM public,anon,authenticated;
DO $$ BEGIN IF NOT EXISTS(select 1 from pg_trigger where tgrelid='public.player_listener_friendships'::regclass and tgname='nexo_guard_friendship_station') THEN CREATE TRIGGER nexo_guard_friendship_station BEFORE INSERT OR UPDATE ON public.player_listener_friendships FOR EACH ROW EXECUTE FUNCTION nexo_v25_private.guard_friendship_station(); END IF; END $$;
