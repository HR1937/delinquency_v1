ALTER TABLE ptp_commitments ADD COLUMN IF NOT EXISTS promised_timezone_iana text;
UPDATE ptp_commitments p SET promised_timezone_iana=l.servicing_timezone FROM loans l
 WHERE p.loan_id=l.id AND p.promised_timezone_iana IS NULL;
