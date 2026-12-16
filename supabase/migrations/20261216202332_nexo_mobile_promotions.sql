-- The existing ledger PK (user_id, radio_user_id, event_key) is the enrollment.
create function public.nexo_mobile_promotion_enroll(p_radio uuid,p_promotion uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  today date := (now() at time zone 'America/Sao_Paulo')::date;
  awarded boolean;
begin
  if auth.uid() is null or coalesce(auth.jwt()->>'is_anonymous','true') <> 'false' then
    raise exception 'Login required' using errcode='42501';
  end if;
  perform 1 from public.promocoes where id=p_promotion and user_id=p_radio
    and (data_inicio is null or data_inicio<=today)
    and (data_fim is null or data_fim>=today) for share;
  if not found then raise exception 'Unavailable promotion'; end if;
  insert into public.nexo_listener_point_events(user_id,radio_user_id,event_key,points)
  values(auth.uid(),p_radio,'promotion:'||p_promotion,2.5)
  on conflict(user_id,radio_user_id,event_key) do nothing;
  awarded := found;
  return jsonb_build_object('awarded',awarded,'total',public.nexo_profile_points_total(p_radio,''));
end $$;

create function public.nexo_mobile_promotion_status(p_radio uuid)
returns jsonb language sql stable security definer set search_path='' as $$
  select coalesce(jsonb_agg(substr(event_key,11)),'[]'::jsonb)
  from public.nexo_listener_point_events
  where user_id=auth.uid() and radio_user_id=p_radio and event_key like 'promotion:%'
    and auth.jwt()->>'is_anonymous'='false'
$$;

create function public.nexo_mobile_promotions_page(p_radio uuid,p_offset integer)
returns table(id uuid,nome text,texto text,imagem_url text,banner_l_url text,data_inicio date,data_fim date)
language sql stable security definer set search_path='' as $$
  select id,nome,texto,imagem_url,banner_l_url,data_inicio,data_fim from public.promocoes
  where user_id=p_radio and auth.uid() is not null and auth.jwt()->>'is_anonymous'='false'
    and coalesce(data_inicio,'-infinity') <= (now() at time zone 'America/Sao_Paulo')::date
    and coalesce(data_fim,'infinity') >= (now() at time zone 'America/Sao_Paulo')::date
  order by created_at desc,id limit 100 offset greatest(0,p_offset)
$$;

create function public.nexo_mobile_promotion_list(p_radio uuid,p_promotion uuid,p_offset integer)
returns jsonb language sql stable security definer set search_path='' as $$
  with entries as (
    select e.user_id,e.created_at from public.nexo_listener_point_events e
    where e.radio_user_id=p_radio and p_radio=public.current_tenant_user_id()
      and auth.uid() is not null and auth.jwt()->>'is_anonymous'='false'
      and e.event_key='promotion:'||p_promotion
      and exists(select from public.promocoes where id=p_promotion and user_id=p_radio)
  ), page as (select * from entries order by created_at,user_id limit 100 offset greatest(0,p_offset))
  select jsonb_build_object('count',(select count(*) from entries),'listeners',
    coalesce(jsonb_agg(jsonb_build_object('id',e.user_id,'name',coalesce(nullif(p.nome,''),'Ouvinte'),
      'at',e.created_at) order by e.created_at,e.user_id),'[]'::jsonb))
  from page e left join public.player_listener_profiles p on p.auth_user_id=e.user_id and p.radio_user_id=p_radio
$$;

revoke all on function public.nexo_mobile_promotion_enroll(uuid,uuid),public.nexo_mobile_promotion_status(uuid),
 public.nexo_mobile_promotions_page(uuid,integer),public.nexo_mobile_promotion_list(uuid,uuid,integer) from public,anon;
grant execute on function public.nexo_mobile_promotion_enroll(uuid,uuid),public.nexo_mobile_promotion_status(uuid),
 public.nexo_mobile_promotions_page(uuid,integer),public.nexo_mobile_promotion_list(uuid,uuid,integer) to authenticated;
