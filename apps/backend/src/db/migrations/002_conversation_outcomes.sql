ALTER TABLE conversation_sessions ADD COLUMN IF NOT EXISTS structured_outcome jsonb;
ALTER TABLE conversation_sessions ADD COLUMN IF NOT EXISTS summary text;
