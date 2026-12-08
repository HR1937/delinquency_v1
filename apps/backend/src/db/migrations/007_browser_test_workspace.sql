ALTER TABLE loans ADD COLUMN IF NOT EXISTS record_purpose text NOT NULL DEFAULT 'operational';
ALTER TABLE campaigns ADD COLUMN IF NOT EXISTS record_purpose text NOT NULL DEFAULT 'operational';
ALTER TABLE campaigns ADD COLUMN IF NOT EXISTS require_verified_contact boolean NOT NULL DEFAULT false;
CREATE SEQUENCE IF NOT EXISTS browser_test_account_number_seq;
