ALTER TABLE loans ADD COLUMN IF NOT EXISTS servicing_timezone text;
ALTER TABLE loans ADD COLUMN IF NOT EXISTS dpd_baseline integer;
ALTER TABLE loans ADD COLUMN IF NOT EXISTS dpd_as_of_date date;
-- A single active primary contact supplies the initial account timezone. Ambiguity stays unresolved.
UPDATE loans l SET servicing_timezone=p.zone FROM (
 SELECT loan_id,min(timezone_iana) AS zone FROM phone_numbers WHERE is_primary AND is_active
 AND timezone_iana IN (SELECT name FROM pg_timezone_names) GROUP BY loan_id HAVING count(*)=1
) p WHERE l.id=p.loan_id AND l.servicing_timezone IS NULL;
UPDATE loans SET dpd_baseline=dpd,dpd_as_of_date=(now() AT TIME ZONE servicing_timezone)::date
 WHERE record_purpose IN ('operational','browser_test') AND NOT is_seeded AND servicing_timezone IS NOT NULL;
