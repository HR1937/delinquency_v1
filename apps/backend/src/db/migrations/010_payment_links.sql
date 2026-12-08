CREATE TABLE IF NOT EXISTS payment_links (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), token_hash text NOT NULL UNIQUE,
 loan_id uuid NOT NULL REFERENCES loans(id), conversation_session_id uuid REFERENCES conversation_sessions(id),
 call_attempt_id uuid REFERENCES call_attempts(id), phone_number_id uuid NOT NULL REFERENCES phone_numbers(id),
 request_key text NOT NULL UNIQUE, amount numeric(10,2) NOT NULL CHECK(amount>0), currency text NOT NULL DEFAULT 'USD',
 expires_at timestamptz NOT NULL, status text NOT NULL DEFAULT 'preparing', provider_message_sid text,
 consent_recorded_at timestamptz NOT NULL, created_at timestamptz NOT NULL DEFAULT now(), error text
);
