ALTER TABLE human_handoffs ADD COLUMN IF NOT EXISTS attempted_contact_ids jsonb NOT NULL DEFAULT '[]'::jsonb;
