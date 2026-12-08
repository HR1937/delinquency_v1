ALTER TABLE qa_escalation_recipients ADD COLUMN IF NOT EXISTS handoff_enabled boolean NOT NULL DEFAULT false;
ALTER TABLE qa_escalation_recipients ADD COLUMN IF NOT EXISTS routing_rank integer NOT NULL DEFAULT 50;
ALTER TABLE qa_escalation_recipients ADD COLUMN IF NOT EXISTS timezone_iana text NOT NULL DEFAULT 'Asia/Kolkata';
ALTER TABLE qa_escalation_recipients ADD COLUMN IF NOT EXISTS working_days jsonb NOT NULL DEFAULT '[1,2,3,4,5,6]';
ALTER TABLE qa_escalation_recipients ADD COLUMN IF NOT EXISTS available_start text NOT NULL DEFAULT '09:00';
ALTER TABLE qa_escalation_recipients ADD COLUMN IF NOT EXISTS available_end text NOT NULL DEFAULT '18:00';
ALTER TABLE human_escalations ADD COLUMN IF NOT EXISTS assigned_contact_id uuid REFERENCES qa_escalation_recipients(id);
ALTER TABLE human_escalations ADD COLUMN IF NOT EXISTS conversation_session_id uuid REFERENCES conversation_sessions(id);
ALTER TABLE callbacks ADD COLUMN IF NOT EXISTS assigned_contact_id uuid REFERENCES qa_escalation_recipients(id);
CREATE TABLE IF NOT EXISTS human_handoffs (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), conversation_session_id uuid NOT NULL REFERENCES conversation_sessions(id),
 escalation_id uuid NOT NULL REFERENCES human_escalations(id), contact_id uuid NOT NULL REFERENCES qa_escalation_recipients(id),
 status text NOT NULL DEFAULT 'reserved', human_call_sid text, borrower_call_sid text, conference_sid text,
 human_joined_at timestamptz, borrower_joined_at timestamptz, created_at timestamptz NOT NULL DEFAULT now(),
 updated_at timestamptz NOT NULL DEFAULT now(), expires_at timestamptz NOT NULL DEFAULT now()+interval '3 minutes',
 failure_reason text, UNIQUE(conversation_session_id)
);
CREATE INDEX IF NOT EXISTS handoff_contact_status_idx ON human_handoffs(contact_id,status);
CREATE TABLE IF NOT EXISTS specialist_bookings (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), contact_id uuid NOT NULL REFERENCES qa_escalation_recipients(id),
 callback_id uuid REFERENCES callbacks(id), conversation_session_id uuid REFERENCES conversation_sessions(id),
 starts_at timestamptz NOT NULL, ends_at timestamptz NOT NULL CHECK(ends_at>starts_at),
 status text NOT NULL DEFAULT 'reserved', created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS specialist_booking_contact_time_idx ON specialist_bookings(contact_id,starts_at,ends_at);
