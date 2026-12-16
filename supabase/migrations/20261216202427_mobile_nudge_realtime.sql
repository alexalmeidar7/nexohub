do $$
begin
  if exists(select from pg_publication where pubname='supabase_realtime')
    and not exists(select from pg_publication_tables where pubname='supabase_realtime'
      and schemaname='public' and tablename='nexo_listener_nudges') then
    alter publication supabase_realtime add table public.nexo_listener_nudges;
  end if;
end $$;
