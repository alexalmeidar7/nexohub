BEGIN;
-- MINUTA ADITIVA. NAO EXECUTAR AUTOMATICAMENTE.
-- Confirmado por consulta SOMENTE LEITURA: vmix_button_interactions ausente;
-- player_poll_votes(poll_id,voter_id,answer_index) e
-- nexo_tv_private.battle_votes_v24(battle_id,voter_id,choice) presentes.
-- Antes de aplicar: rever migrations existentes e historico, backup, grants/RLS,
-- gerar migration versionada via CLI, validar em banco local isolado, pedir autorizacao.
-- Nenhum dado anterior e alterado. Nenhum acesso a identidade dos votantes.

create table if not exists public.vmix_button_interactions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete restrict,
  locutor_nome text,
  user_email text,
  studio_name text,
  button_id text not null,
  button_name text not null,
  button_category text,
  points numeric(7,2) not null default 1,
  program_name text,
  created_at timestamptz not null default now()
);
alter table public.vmix_button_interactions add column if not exists button_category text;
alter table public.vmix_button_interactions add column if not exists points numeric(7,2) not null default 1;
create index if not exists vmix_button_interactions_user_created_idx on public.vmix_button_interactions(user_id,created_at desc);
create index if not exists vmix_button_interactions_user_locutor_idx on public.vmix_button_interactions(user_id,locutor_nome,created_at desc);
alter table public.vmix_button_interactions enable row level security;
grant select,insert on public.vmix_button_interactions to authenticated;
do $$ begin
  if not exists(select 1 from pg_policies where schemaname='public' and tablename='vmix_button_interactions' and policyname='housemix_vmix_owner_read') then
    create policy housemix_vmix_owner_read on public.vmix_button_interactions for select to authenticated using ((select auth.uid())=user_id or exists(select 1 from public.sub_users s where s.parent_user_id=(select auth.uid()) and s.auth_user_id=vmix_button_interactions.user_id));
  end if;
  if not exists(select 1 from pg_policies where schemaname='public' and tablename='vmix_button_interactions' and policyname='housemix_vmix_owner_insert') then
    create policy housemix_vmix_owner_insert on public.vmix_button_interactions for insert to authenticated with check ((select auth.uid())=user_id);
  end if;
end $$;

-- Read-only aggregates, one request per report. Strict station-owner access.
do $$ begin
  if exists(select 1 from pg_publication where pubname='supabase_realtime') and not exists(select 1 from pg_publication_tables where pubname='supabase_realtime' and schemaname='public' and tablename='vmix_button_interactions') then
    alter publication supabase_realtime add table public.vmix_button_interactions;
  end if;
end $$;
-- Subuser access must be reviewed against the actual authorization relationship.
create schema if not exists housemix_report_private;
revoke all on schema housemix_report_private from public;
grant usage on schema housemix_report_private to authenticated;
create function housemix_report_private.vote_report(p_radio_id uuid,p_kind text,p_start date,p_end date)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare result jsonb;
begin
  if auth.uid() is null or auth.uid()<>p_radio_id then raise exception 'not_authorized' using errcode='42501'; end if;
  if p_start is null or p_end is null or p_end<p_start or p_end-p_start>366 then raise exception 'invalid_period'; end if;
  if p_kind='poll' then
    select coalesce(jsonb_agg(q.row order by q.d desc,q.h desc,q.id),'[]'::jsonb) into result
    from (
      select p.id,p.data_enquete d,p.horario_inicio h,
        jsonb_build_object('id',p.id,'title',p.pergunta,'date',p.data_enquete,'start',p.horario_inicio,'end',p.horario_fim,'choices',
          coalesce((select jsonb_agg(jsonb_build_object('label',a.answer,'votes',coalesce(v.n,0)) order by a.idx)
            from (select answer,(row_number() over(order by ord)-1)::integer idx from unnest(array[p.resposta1,p.resposta2,p.resposta3,p.resposta4]) with ordinality as x(answer,ord) where nullif(btrim(answer),'') is not null) a
            left join (select answer_index,count(distinct voter_id) n from public.player_poll_votes where poll_id=p.id group by answer_index) v on v.answer_index=a.idx),'[]'::jsonb)) row
      from public.enquetes_agendadas p where p.user_id=p_radio_id and p.data_enquete between p_start and p_end
    ) q;
  elsif p_kind='battle' then
    select coalesce(jsonb_agg(q.row order by q.d desc,q.h desc,q.id),'[]'::jsonb) into result
    from (
      select b.id,b.data_batalha d,b.horario_inicio h,
        jsonb_build_object('id',b.id,'title',coalesce(b.artista1_musica,'')||' × '||coalesce(b.artista2_musica,''),'date',b.data_batalha,'start',b.horario_inicio,'end',b.horario_fim,'choices',
          jsonb_build_array(
            jsonb_build_object('label',coalesce(b.artista1_musica,'Música 1'),'artist',b.artista1_nome,'image',b.artista1_imagem,'votes',v.n1),
            jsonb_build_object('label',coalesce(b.artista2_musica,'Música 2'),'artist',b.artista2_nome,'image',b.artista2_imagem,'votes',v.n2))) row
      from public.batalhas_agendadas b
      cross join lateral (select count(distinct voter_id) filter(where choice=1) n1,count(distinct voter_id) filter(where choice=2) n2 from nexo_tv_private.battle_votes_v24 where battle_id=b.id) v
      where b.user_id=p_radio_id and b.data_batalha between p_start and p_end
    ) q;
  else raise exception 'invalid_kind'; end if;
  return result;
end $$;
revoke all on function housemix_report_private.vote_report(uuid,text,date,date) from public,anon;
grant execute on function housemix_report_private.vote_report(uuid,text,date,date) to authenticated;
create function public.housemix_interaction_vote_report(p_radio_id uuid,p_kind text,p_start date,p_end date)
returns jsonb language sql stable security invoker set search_path='' as $$ select housemix_report_private.vote_report(p_radio_id,p_kind,p_start,p_end) $$;
revoke all on function public.housemix_interaction_vote_report(uuid,text,date,date) from public,anon;
grant execute on function public.housemix_interaction_vote_report(uuid,text,date,date) to authenticated;

COMMIT;
