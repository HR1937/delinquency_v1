-- Browser commitments retain their actual interaction without inventing a telephone attempt.
ALTER TABLE ptp_commitments ALTER COLUMN call_attempt_id DROP NOT NULL;
ALTER TABLE ptp_commitments ADD COLUMN IF NOT EXISTS conversation_session_id uuid REFERENCES conversation_sessions(id);
CREATE UNIQUE INDEX IF NOT EXISTS ptp_browser_session_unique ON ptp_commitments(conversation_session_id) WHERE conversation_session_id IS NOT NULL;
ALTER TABLE callbacks ADD COLUMN IF NOT EXISTS conversation_session_id uuid REFERENCES conversation_sessions(id);
CREATE INDEX IF NOT EXISTS callbacks_conversation_idx ON callbacks(conversation_session_id);
