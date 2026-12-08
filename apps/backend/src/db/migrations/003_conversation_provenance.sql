-- Older local history is preserved without treating it as proof of a live provider conversation.
ALTER TABLE conversation_sessions ADD COLUMN IF NOT EXISTS source_provenance text NOT NULL DEFAULT 'legacy_unverified';
