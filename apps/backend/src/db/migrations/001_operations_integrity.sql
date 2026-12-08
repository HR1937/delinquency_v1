-- Additive changes only. No contacts, consent, campaign memberships, or history are rewritten.
ALTER TABLE servicing_outbox ALTER COLUMN call_attempt_id DROP NOT NULL;
ALTER TABLE servicing_outbox ADD COLUMN IF NOT EXISTS conversation_session_id uuid REFERENCES conversation_sessions(id);
ALTER TABLE servicing_outbox ADD COLUMN IF NOT EXISTS external_reference text;
ALTER TABLE servicing_outbox ADD COLUMN IF NOT EXISTS last_attempt_at timestamptz;
ALTER TABLE servicing_outbox ADD COLUMN IF NOT EXISTS next_retry_at timestamptz;
ALTER TABLE servicing_outbox ALTER COLUMN delivery_status SET DEFAULT 'saved_locally';
CREATE UNIQUE INDEX IF NOT EXISTS servicing_outbox_browser_session_unique ON servicing_outbox (conversation_session_id) WHERE conversation_session_id IS NOT NULL;
ALTER TABLE loans ALTER COLUMN priority_score DROP DEFAULT;
ALTER TABLE loans ALTER COLUMN upb DROP DEFAULT;
ALTER TABLE loans ALTER COLUMN interest_rate DROP DEFAULT;
ALTER TABLE loans ALTER COLUMN pi_payment DROP DEFAULT;
