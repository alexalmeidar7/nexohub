-- Restores the existing HMD program-change subscription. RLS remains unchanged.
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_publication_tables WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'programas') THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.programas;
  END IF;
END $$;
