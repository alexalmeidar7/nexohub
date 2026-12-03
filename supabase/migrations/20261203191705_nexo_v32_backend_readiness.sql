-- Nexo V32: additive analytics and verified chat avatar; no historical data rewrites.
ALTER TABLE public.nexo_smart_events ADD COLUMN IF NOT EXISTS placement text;
CREATE INDEX IF NOT EXISTS player_chat_messages_channel_recent_idx ON public.player_chat_messages(channel_id,created_at DESC,id DESC);
CREATE OR REPLACE FUNCTION nexo_smart_private.ingest(p_events jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare e jsonb; uid uuid:=auth.uid(); accepted jsonb:='[]'; rejected jsonb:='[]'; eid uuid; radio uuid; campaign uuid; device uuid; v uuid; typ text; url text; link text; ts timestamptz; start_ms bigint; w int; d int; plat text; placement_key text;
begin
 if jsonb_typeof(p_events) is distinct from 'array' or jsonb_array_length(p_events)>100 then raise exception 'invalid_batch'; end if;
 for e in select value from jsonb_array_elements(p_events) loop
  eid:=null;
  begin
   eid:=(e->>'event_id')::uuid; radio:=(e->>'owner')::uuid; device:=(e->>'device_id')::uuid; v:=(e->>'view_id')::uuid; typ:=e->>'kind'; ts:=(e->>'occurred_at')::timestamptz;
   url:=coalesce(e->>'creative',''); link:=coalesce(e->>'product_link',''); plat:=e->>'platform'; start_ms:=coalesce((e->>'break_start')::bigint,0); w:=coalesce((e->>'watched_ms')::int,0);d:=coalesce((e->>'duration_ms')::int,0);
   if eid is null or radio is null or device is null or v is null or ts is null or typ is null or plat is null or ts<now()-interval '45 days' or ts>now()+interval '5 minutes' or length(url)>2048 or length(link)>2048 or w not between 0 and 3600000 or d not between 0 and 3600000 then
    rejected:=rejected||jsonb_build_array(eid);continue;
   end if;
   if exists(select 1 from public.nexo_smart_events x where x.event_id=eid and x.device_id=device and x.radio_user_id=radio and x.account_id is not distinct from uid) then
    accepted:=accepted||jsonb_build_array(eid::text);continue;
   end if;
   placement_key:=coalesce(nullif(e->>'placement',''),'smart_break_video');
   if typ='store_click' then
    if uid is null or plat not in ('mobile','web') or not exists(select 1 from public.nexo_tv_saved_products p where p.user_id=uid and p.radio_user_id=radio and p.link=link) then rejected:=rejected||jsonb_build_array(eid);continue; end if;
    campaign:=null;url:='';start_ms:=0;w:=0;d:=0;placement_key:=null;
   else
    campaign:=(e->>'campaign')::uuid;
    if plat not in ('tv','web','mobile') or placement_key not in ('smart_break_video','smart_break_audio','preroll_video','preroll_audio') or typ not in ('impression','exposure','complete','product_click','cart_add') or (placement_key in ('smart_break_video','smart_break_audio') and start_ms<=0) or (placement_key in ('preroll_video','preroll_audio') and start_ms<0) then rejected:=rejected||jsonb_build_array(eid);continue; end if;
    if not exists(select 1 from public.player_ads_campaigns c cross join lateral jsonb_array_elements(coalesce(c.media,'[]'::jsonb)) m where c.id=campaign and c.user_id=radio and m->>'placement'=placement_key and m->>'url'=url and (typ not in ('product_click','cart_add') or m->>'link'=link)) then rejected:=rejected||jsonb_build_array(eid);continue; end if;
    if typ='cart_add' and (uid is null or not exists(select 1 from public.nexo_tv_saved_products p where p.user_id=uid and p.radio_user_id=radio and p.link=link)) then rejected:=rejected||jsonb_build_array(eid);continue;end if;
   end if;
   perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(device::text,0));
   if (select count(*) from public.nexo_smart_events where device_id=device and received_at>now()-interval '1 hour')>=1500 then continue;end if;
   insert into public.nexo_smart_events(event_id,radio_user_id,account_id,device_id,profile_id,campaign_id,creative,product_link,break_start,view_id,kind,watched_ms,duration_ms,occurred_at,platform,placement)
   values(eid,radio,uid,device,left(coalesce(e->>'profile',''),100),campaign,url,link,start_ms,v,typ,w,d,ts,plat,placement_key) on conflict do nothing;
   accepted:=accepted||jsonb_build_array(eid::text);
  exception when invalid_text_representation or numeric_value_out_of_range or datetime_field_overflow or invalid_datetime_format or not_null_violation or check_violation then
   if eid is not null then rejected:=rejected||jsonb_build_array(eid); end if;
  end;
 end loop;
 return jsonb_build_object('ok',true,'accepted',accepted,'rejected',rejected);
end;$function$;
CREATE OR REPLACE FUNCTION nexo_smart_private.report(p_radio uuid, p_from timestamp with time zone, p_to timestamp with time zone)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare result jsonb;
begin
 if auth.uid() is null or public.current_tenant_user_id() is distinct from p_radio then raise exception 'not_authorized';end if;
 if p_from is null or p_to is null or p_to<=p_from or p_to-p_from>interval '46 days' then raise exception 'invalid_period';end if;
 with base as (
 select e.*,coalesce(e.campaign_id,a.campaign_id) as origin_campaign,case when e.kind='store_click' then coalesce(a.creative,'') else e.creative end as origin_creative,
 case when e.kind='store_click' then case when a.campaign_id is not null then coalesce(a.placement,'smart_break_video') else null end else coalesce(e.placement,'smart_break_video') end as origin_placement
 from public.nexo_smart_events e left join lateral (select x.campaign_id,x.creative,x.placement from public.nexo_smart_events x where e.kind='store_click' and x.kind='cart_add' and x.radio_user_id=e.radio_user_id and x.account_id=e.account_id and x.product_link=e.product_link and x.occurred_at<=e.occurred_at order by x.occurred_at desc,x.event_id desc limit 1) a on true
 where e.radio_user_id=p_radio and e.occurred_at>=p_from and e.occurred_at<p_to
 ), agg as (
 select origin_campaign as campaign_id,origin_creative as creative,
 origin_placement as placement,
 case when grouping(origin_creative)=0 then 'creative' when grouping(origin_placement)=0 then 'placement' else 'campaign' end as scope,
 count(distinct break_start) filter(where kind='impression' and origin_placement in ('smart_break_audio','smart_break_video') and break_start>0) as observed_breaks,
 count(*) filter(where kind='impression') as impressions,
 count(distinct account_id) filter(where kind='impression') as accounts,
 count(distinct device_id) filter(where kind='impression') as devices,
 count(distinct device_id) filter(where kind='impression' and account_id is null) as guest_devices,
 count(*) filter(where kind='complete') as completions,
 coalesce(sum(watched_ms) filter(where kind='exposure'),0) as watched_ms,
 count(*) filter(where kind='exposure') as exposures,
 count(*) filter(where kind='product_click') as product_clicks,
 count(distinct account_id) filter(where kind='product_click') as product_accounts,
 count(*) filter(where kind='cart_add') as cart_adds,
 count(distinct account_id) filter(where kind='cart_add') as cart_accounts,
 count(*) filter(where kind='store_click') as store_clicks,
 count(distinct account_id) filter(where kind='store_click') as store_accounts
 from base group by grouping sets ((origin_campaign),(origin_campaign,origin_creative),(origin_campaign,origin_placement))
 ), named as (
 select agg.*,coalesce(c.name,'Sem campanha identificada') as campaign_name
 from agg left join public.player_ads_campaigns c on c.id=agg.campaign_id and c.user_id=p_radio
 ) select coalesce(jsonb_agg(to_jsonb(named) order by campaign_name,scope,impressions desc),'[]'::jsonb) into result from named;
 return result;
end;$function$;
CREATE OR REPLACE FUNCTION nexo_v25_private.assign_chat_author()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare p public.player_listener_profiles%rowtype;begin
if new.author_listener_id is null and auth.uid() is not null then
 select lp.* into p from public.player_listener_profiles lp join auth.users a on a.id=lp.auth_user_id where lp.auth_user_id=auth.uid() and not coalesce(a.is_anonymous,false) and new.channel_id='radio-'||lower(lp.radio_user_id::text) order by lp.id limit 1;
 if found then new.author_listener_id:=p.id;end if;
end if;
if new.author_listener_id is not null and auth.uid() is not null then
 select lp.* into p from public.player_listener_profiles lp where lp.id=new.author_listener_id and lp.auth_user_id=auth.uid() and new.channel_id='radio-'||lower(lp.radio_user_id::text);
 if found then new.avatar_url:=coalesce(nullif(p.avatar_url,''),new.avatar_url); end if;
end if;return new;end;$function$;
CREATE OR REPLACE FUNCTION public.nexo_profile_points_total(p_radio uuid,p_profile text)
RETURNS numeric LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT CASE WHEN coalesce(p_profile,'')='' THEN
   coalesce((select sum(e.points) from public.nexo_listener_point_events e where e.user_id=auth.uid() and e.radio_user_id=p_radio and e.event_key not like 'subprofile:%' and e.event_key not like 'like:%'),0)
   + (select count(distinct(lower(trim(coalesce(nullif(trim(l.titulo),''),l.musica))),lower(trim(l.artista)))) from public.music_likes l where l.user_id=auth.uid() and l.radio_user_id=p_radio and coalesce(nullif(trim(l.titulo),''),nullif(trim(l.musica),'')) is not null and nullif(trim(l.artista),'') is not null)
 ELSE coalesce((select sum(e.points) from public.nexo_listener_point_events e where e.user_id=auth.uid() and e.radio_user_id=p_radio and left(e.event_key,length('subprofile:'||p_profile||':'))='subprofile:'||p_profile||':'),0) END
$$;
REVOKE ALL ON FUNCTION public.nexo_profile_points_total(uuid,text) FROM public,anon;
GRANT EXECUTE ON FUNCTION public.nexo_profile_points_total(uuid,text) TO authenticated;
