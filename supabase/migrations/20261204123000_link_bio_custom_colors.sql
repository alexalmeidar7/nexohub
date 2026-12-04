-- Additive: preserve existing settings, ownership and publication policies.
ALTER TABLE public.link_bio_pages
  ADD COLUMN IF NOT EXISTS background_middle text NOT NULL DEFAULT '#330000' CHECK (background_middle ~ '^#[0-9a-fA-F]{6}$'),
  ADD COLUMN IF NOT EXISTS button_text_color text NOT NULL DEFAULT '#ffffff' CHECK (button_text_color ~ '^#[0-9a-fA-F]{6}$'),
  ADD COLUMN IF NOT EXISTS icon_background_color text NOT NULL DEFAULT '#270000' CHECK (icon_background_color ~ '^#[0-9a-fA-F]{6}$'),
  ADD COLUMN IF NOT EXISTS icon_color text NOT NULL DEFAULT '#ffffff' CHECK (icon_color ~ '^#[0-9a-fA-F]{6}$');
