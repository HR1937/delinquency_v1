ALTER TABLE scheduled_jobs ADD COLUMN IF NOT EXISTS callback_id uuid REFERENCES callbacks(id);
CREATE INDEX IF NOT EXISTS scheduled_jobs_callback_idx ON scheduled_jobs(callback_id);
