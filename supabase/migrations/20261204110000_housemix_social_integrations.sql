-- Additive only. Review and test in an isolated database before production.
begin;
create table if not exists public.hm_social_connections (
  user_id uuid not null references auth.users(id) on delete restrict,
  provider text not null check(provider in ('instagram','youtube')),
  external_id text,
  display_name text,
  credentials text not null,
  accounts jsonb not null default '[]',
  active boolean not null default false,
  updated_at timestamptz not null default now(),
  primary key(user_id,provider)
);
create unique index if not exists hm_social_unique_active_account on public.hm_social_connections(provider,external_id) where active;
create table if not exists public.hm_social_oauth_states (
  state_hash text primary key,
  user_id uuid not null references auth.users(id) on delete restrict,
  provider text not null check(provider in ('instagram','youtube')),
  verifier text,
  expires_at timestamptz not null,
  consumed_at timestamptz
);
create table if not exists public.hm_social_jobs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete restrict,
  provider text not null check(provider in ('instagram','youtube')),
  account_id text not null,
  title text not null,
  payload jsonb not null,
  run_at timestamptz not null,
  scheduled_at timestamptz not null,
  status text not null default 'queued' check(status in ('queued','processing','published','failed','uncertain','cancelled')),
  result_id text,
  message text,
  dedupe_key text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique(user_id,provider,dedupe_key)
);
create index if not exists hm_social_jobs_due on public.hm_social_jobs(run_at) where status='queued';
create table if not exists public.hm_social_live_rules (
  user_id uuid not null references auth.users(id) on delete restrict,
  program_id uuid not null references public.programas(id) on delete restrict,
  active boolean not null default false,
  privacy text not null default 'private' check(privacy in ('private','unlisted','public')),
  made_for_kids boolean not null default false,
  next_scan timestamptz not null default now(),
  primary key(user_id,program_id)
);
create table if not exists public.hm_social_worker_auth (id boolean primary key default true check(id), worker_token text not null, endpoint text);
insert into public.hm_social_worker_auth(id,worker_token) values(true,replace(gen_random_uuid()::text||gen_random_uuid()::text,'-','')) on conflict(id) do nothing;
-- No direct browser access to tokens, OAuth states, job payloads or worker secret.
alter table public.hm_social_connections enable row level security;
alter table public.hm_social_oauth_states enable row level security;
alter table public.hm_social_jobs enable row level security;
alter table public.hm_social_live_rules enable row level security;
alter table public.hm_social_worker_auth enable row level security;
revoke all on public.hm_social_connections,public.hm_social_oauth_states,public.hm_social_jobs,public.hm_social_live_rules,public.hm_social_worker_auth from public,anon,authenticated;
grant select,insert,update on public.hm_social_connections,public.hm_social_oauth_states,public.hm_social_jobs,public.hm_social_live_rules to service_role;
grant select on public.hm_social_worker_auth to service_role;
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types) values('hm-social-media','hm-social-media',false,104857600,array['image/jpeg','video/mp4']) on conflict(id) do nothing;
create policy "hm social media owner insert" on storage.objects for insert to authenticated with check(bucket_id='hm-social-media' and (storage.foldername(name))[1]=(select auth.uid())::text);
create policy "hm social media owner select" on storage.objects for select to authenticated using(bucket_id='hm-social-media' and (storage.foldername(name))[1]=(select auth.uid())::text);
-- Existing production has pg_cron and pg_net. No HTTP call when queue/rules are idle.
select cron.schedule('hm-social-jobs-v1','* * * * *',$job$
  select net.http_post(url:=endpoint,headers:=jsonb_build_object('Content-Type','application/json','x-social-worker-token',worker_token),body:='{}'::jsonb,timeout_milliseconds:=55000)
  from public.hm_social_worker_auth where id=true and endpoint is not null and (
    exists(select 1 from public.hm_social_jobs where status='queued' and run_at<=now()) or
    exists(select 1 from public.hm_social_live_rules where active and next_scan<=now()) or
    exists(select 1 from public.hm_social_jobs where status='processing' and updated_at<now()-interval '10 minutes')
  );
$job$);
commit;
