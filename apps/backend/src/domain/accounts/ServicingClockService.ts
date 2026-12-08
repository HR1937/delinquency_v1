import {db} from '../../db/client';
import {sql} from 'drizzle-orm';
let last=0;let pending:Promise<unknown>|null=null;
/** Idempotent absolute calculation from the original snapshot: no midnight double increments. */
export async function refreshServicingDates(force=false) {
  if(pending)return pending;
  if(!force&&Date.now()-last<15000)return;
  pending=(async()=>{
    await db.execute(sql`UPDATE loans SET
      dpd=CASE WHEN dpd_baseline=0 THEN 0 ELSE greatest(0,dpd_baseline+greatest(0,(now() AT TIME ZONE servicing_timezone)::date-dpd_as_of_date)) END,
      delinquency_bucket=CASE WHEN dpd_baseline=0 THEN 'current' WHEN dpd_baseline+greatest(0,(now() AT TIME ZONE servicing_timezone)::date-dpd_as_of_date)<=30 THEN '1-30' WHEN dpd_baseline+greatest(0,(now() AT TIME ZONE servicing_timezone)::date-dpd_as_of_date)<=59 THEN '31-59' ELSE '60+' END
      WHERE (record_purpose='browser_test' OR (record_purpose='operational' AND NOT is_seeded AND batch_id IS NULL AND scenario_type IS NULL)) AND dpd_baseline IS NOT NULL AND dpd_as_of_date IS NOT NULL
      AND servicing_timezone IN (SELECT name FROM pg_timezone_names)
      AND dpd<>CASE WHEN dpd_baseline=0 THEN 0 ELSE greatest(0,dpd_baseline+greatest(0,(now() AT TIME ZONE servicing_timezone)::date-dpd_as_of_date)) END`);
    // Passing a promise date requires reconciliation; a clock cannot establish nonpayment.
    await db.execute(sql`UPDATE ptp_commitments p SET status='overdue_review' FROM loans l
      WHERE p.loan_id=l.id AND p.status='pending' AND (l.record_purpose='browser_test' OR (l.record_purpose='operational' AND NOT l.is_seeded AND l.batch_id IS NULL AND l.scenario_type IS NULL))
      AND coalesce(p.promised_timezone_iana,l.servicing_timezone) IN (SELECT name FROM pg_timezone_names)
      AND p.promised_date<(now() AT TIME ZONE coalesce(p.promised_timezone_iana,l.servicing_timezone))::date`);
    last=Date.now();
  })().finally(()=>{pending=null;});
  return pending;
}
