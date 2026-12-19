-- Additive migration. Existing pages and RLS remain intact.
alter table public.link_bio_pages
  add column if not exists custom_buttons jsonb not null default '[]'::jsonb,
  add column if not exists button_order jsonb not null default '[]'::jsonb;
