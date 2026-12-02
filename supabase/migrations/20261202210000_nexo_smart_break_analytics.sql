-- Smart Break V20: client telemetry, not independent proof of human views or sales.
create schema if not exists nexo_smart_private;
revoke all on schema nexo_smart_private from public;
create table public.nexo_smart_events (
 event_id uuid primary key, radio_user_id uuid not null, account_id uuid, device_id uuid not null,
 profile_id text not null default '', campaign_id uuid, creative text not null default '', product_link text not null default '',
 break_start bigint not null default 0, view_id uuid not null,
 kind text not null check(kind in ('impression','exposure','complete','product_click','cart_add','store_click')),
 watched_ms integer not null default 0 check(watched_ms between 0 and 3600000),
 duration_ms integer not null default 0 check(duration_ms between 0 and 3600000),
 occurred_at timestamptz not null, received_at timestamptz not null default now(),
 platform text not null check(platform in ('tv','mobile','web'))
);
create index nexo_smart_report_ix on public.nexo_smart_events(radio_user_id,occurred_at,campaign_id);
create index nexo_smart_attribution_ix on public.nexo_smart_events(radio_user_id,account_id,product_link,occurred_at desc) where kind='cart_add';
create index nexo_smart_ingest_ix on public.nexo_smart_events(device_id,received_at);
create unique index nexo_smart_one_view_event on public.nexo_smart_events(radio_user_id,device_id,view_id,kind) where kind in ('impression','exposure','complete');
alter table public.nexo_smart_events enable row level security;
revoke all on public.nexo_smart_events from public,anon,authenticated;
-- The private function validates every event; there is no raw SELECT or INSERT for clients.
create function nexo_smart_private.ingest(p_events jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare e jsonb; uid uuid:=auth.uid(); accepted jsonb:='[]'; rejected jsonb:='[]'; eid uuid; radio uuid; campaign uuid; device uuid; v uuid; typ text; url text; link text; ts timestamptz; start_ms bigint; w int; d int; plat text;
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
   if typ='store_click' then
    if uid is null or plat not in ('mobile','web') or not exists(select 1 from public.nexo_tv_saved_products p where p.user_id=uid and p.radio_user_id=radio and p.link=link) then rejected:=rejected||jsonb_build_array(eid);continue; end if;
    campaign:=null;url:='';start_ms:=0;w:=0;d:=0;
   else
    campaign:=(e->>'campaign')::uuid;
    if plat<>'tv' or typ not in ('impression','exposure','complete','product_click','cart_add') or start_ms<=0 then rejected:=rejected||jsonb_build_array(eid);continue; end if;
    if not exists(select 1 from public.player_ads_campaigns c cross join lateral jsonb_array_elements(coalesce(c.media,'[]'::jsonb)) m where c.id=campaign and c.user_id=radio and m->>'placement'='smart_break_video' and m->>'url'=url and (typ not in ('product_click','cart_add') or m->>'link'=link)) then rejected:=rejected||jsonb_build_array(eid);continue; end if;
    if typ='cart_add' and (uid is null or not exists(select 1 from public.nexo_tv_saved_products p where p.user_id=uid and p.radio_user_id=radio and p.link=link)) then rejected:=rejected||jsonb_build_array(eid);continue;end if;
   end if;
   perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(device::text,0));
   if (select count(*) from public.nexo_smart_events where device_id=device and received_at>now()-interval '1 hour')>=1500 then continue;end if;
   insert into public.nexo_smart_events(event_id,radio_user_id,account_id,device_id,profile_id,campaign_id,creative,product_link,break_start,view_id,kind,watched_ms,duration_ms,occurred_at,platform)
   values(eid,radio,uid,device,left(coalesce(e->>'profile',''),100),campaign,url,link,start_ms,v,typ,w,d,ts,plat) on conflict do nothing;
   accepted:=accepted||jsonb_build_array(eid::text);
  exception when invalid_text_representation or numeric_value_out_of_range or datetime_field_overflow or invalid_datetime_format or not_null_violation or check_violation then
   if eid is not null then rejected:=rejected||jsonb_build_array(eid); end if;
  end;
 end loop;
 return jsonb_build_object('ok',true,'accepted',accepted,'rejected',rejected);
end;$$;
revoke all on function nexo_smart_private.ingest(jsonb) from public;
grant usage on schema nexo_smart_private to anon,authenticated;
grant execute on function nexo_smart_private.ingest(jsonb) to anon,authenticated;
create function public.nexo_smart_analytics_batch(p_events jsonb) returns jsonb language sql security invoker set search_path='' as $$select nexo_smart_private.ingest(p_events)$$;
revoke all on function public.nexo_smart_analytics_batch(jsonb) from public;
grant execute on function public.nexo_smart_analytics_batch(jsonb) to anon,authenticated;
-- Attribute each shop click to the last confirmed saved-product campaign before that click.
-- Separate campaign and creative totals: distinct accounts/devices must not be summed.
create function nexo_smart_private.report(p_radio uuid,p_from timestamptz,p_to timestamptz) returns jsonb language plpgsql security definer set search_path='' as $$
declare result jsonb;
begin
 if auth.uid() is null or auth.uid()<>p_radio then raise exception 'not_authorized';end if;
 if p_from is null or p_to is null or p_to<=p_from or p_to-p_from>interval '46 days' then raise exception 'invalid_period';end if;
 with base as (
 select e.*,coalesce(e.campaign_id,a.campaign_id) as origin_campaign,case when e.kind='store_click' then coalesce(a.creative,'') else e.creative end as origin_creative
 from public.nexo_smart_events e left join lateral (select x.campaign_id,x.creative from public.nexo_smart_events x where e.kind='store_click' and x.kind='cart_add' and x.radio_user_id=e.radio_user_id and x.account_id=e.account_id and x.product_link=e.product_link and x.occurred_at<=e.occurred_at order by x.occurred_at desc,x.event_id desc limit 1) a on true
 where e.radio_user_id=p_radio and e.occurred_at>=p_from and e.occurred_at<p_to
 ), agg as (
 select origin_campaign as campaign_id,origin_creative as creative,
 case when grouping(origin_creative)=1 then 'campaign' else 'creative' end as scope,
 count(distinct break_start) filter(where kind='impression') as observed_breaks,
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
 from base group by grouping sets ((origin_campaign),(origin_campaign,origin_creative))
 ), named as (
 select agg.*,coalesce(c.name,'Sem campanha identificada') as campaign_name
 from agg left join public.player_ads_campaigns c on c.id=agg.campaign_id and c.user_id=p_radio
 ) select coalesce(jsonb_agg(to_jsonb(named) order by campaign_name,scope,impressions desc),'[]'::jsonb) into result from named;
 return result;
end;$$;
revoke all on function nexo_smart_private.report(uuid,timestamptz,timestamptz) from public;
grant execute on function nexo_smart_private.report(uuid,timestamptz,timestamptz) to authenticated;
create function public.nexo_smart_analytics_report(p_radio uuid,p_from timestamptz,p_to timestamptz) returns jsonb language sql security invoker set search_path='' as $$select nexo_smart_private.report(p_radio,p_from,p_to)$$;
revoke all on function public.nexo_smart_analytics_report(uuid,timestamptz,timestamptz) from public;
grant execute on function public.nexo_smart_analytics_report(uuid,timestamptz,timestamptz) to authenticated;
