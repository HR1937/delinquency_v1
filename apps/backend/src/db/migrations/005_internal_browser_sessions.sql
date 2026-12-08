-- An internal participant test is a real browser session, not a fictitious mortgage account.
ALTER TABLE conversation_sessions ALTER COLUMN loan_id DROP NOT NULL;
ALTER TABLE conversation_sessions ADD COLUMN IF NOT EXISTS participant_context jsonb;
ALTER TABLE conversation_sessions ADD CONSTRAINT conversation_account_or_internal_participant
  CHECK (loan_id IS NOT NULL OR (source_provenance = 'internal_team_test' AND participant_context IS NOT NULL));
