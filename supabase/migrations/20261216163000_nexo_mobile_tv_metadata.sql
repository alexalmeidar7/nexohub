begin;
alter table public.nexo_tv_devices add column if not exists display_name text;
create or replace function public.nexo_mobile_tv_manage(p_radio uuid,p_action text,p_device uuid default null,p_code text default null,p_name text default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare uid uuid := auth.uid(); target uuid; result jsonb;
begin
 if uid is null or coalesce((auth.jwt()->>'is_anonymous')::boolean,false) or p_radio is null then raise exception 'not_authenticated'; end if;
 if p_action='list' then
 select coalesce(jsonb_agg(jsonb_build_object('id',d.id,'code',c.display_code,'paired_at',c.claimed_at,'name',coalesce(d.display_name,'TV'),'linked',d.auth_session_id is not null) order by d.created_at desc),'[]'::jsonb) into result
 from public.nexo_tv_devices d join public.tv_pairing_codes c on c.code=d.code
 where d.radio_user_id=p_radio and c.slug_user_id=p_radio and c.paired_user_id=uid and c.status='claimed' and (d.user_id is null or d.user_id=uid) and d.revoked_at is null;
 return result;
 end if;
 select d.id into target from public.nexo_tv_devices d join public.tv_pairing_codes c on c.code=d.code
 where d.radio_user_id=p_radio and c.slug_user_id=p_radio and c.paired_user_id=uid and c.status='claimed' and (d.user_id is null or d.user_id=uid) and d.revoked_at is null and ((p_device is not null and d.id=p_device) or (p_device is null and p_action='rename' and c.display_code=p_code)) order by c.claimed_at desc nulls last limit 1 for update of d;
 if target is null then raise exception 'device_not_found'; end if;
 if p_action='rename' then
 if p_name is null or length(btrim(p_name)) not between 1 and 60 then raise exception 'invalid_name'; end if;
 update public.nexo_tv_devices set display_name=btrim(p_name) where id=target;
 elsif p_action='revoke' then
 if not public.nexo_revoke_tv_session(target,uid) then raise exception 'device_not_found'; end if;
 else raise exception 'invalid_action'; end if;
 return jsonb_build_object('ok',true);
end; $$;
revoke all on function public.nexo_mobile_tv_manage(uuid,text,uuid,text,text) from public,anon,authenticated;
grant execute on function public.nexo_mobile_tv_manage(uuid,text,uuid,text,text) to authenticated;
commit;
