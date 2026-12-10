import {CampaignDialer} from './CampaignDialer';
import {refreshServicingDates} from '../domain/accounts/ServicingClockService';
import { db } from '../db/client';
import { callbacks, ptpCommitments, scheduledJobs } from '../db/schema';
import { eq, and, lt, lte, isNotNull } from 'drizzle-orm';
import { DurableJobScheduler } from './DurableJobScheduler';

function startCallbackPoller() {
  setInterval(async () => {
    try {
      const now = new Date();
      // Only enqueue live borrower callbacks from real call events.
      // Seeded scenario fixtures (sourceCallAttemptId = null) are passive eligibility test data, not auto-dispatch jobs.
      const dueCallbacks = await db.query.callbacks.findMany({
        where: (cb, { and, eq, isNotNull: isNotN }) => and(
          eq(cb.status, 'scheduled'),
          isNotN(cb.sourceCallAttemptId)
        )
      });

      for (const cb of dueCallbacks) {
        // Check if job already exists
        const existingJob = await db.query.scheduledJobs.findFirst({
          where: (sj, { eq, and }) => and(
            eq(sj.callbackId, cb.id)
          )
        });

        if (!existingJob) {
          await db.insert(scheduledJobs).values({
            jobType: 'BORROWER_CALLBACK', callbackId: cb.id,
            status: 'scheduled',
            loanId: cb.loanId,
            phoneNumberId: cb.phoneNumberId,
            dueAtUtc: cb.callbackScheduledDatetime,
            originalLocalDatetime: cb.callbackScheduledDatetime.toISOString(),
            originalTimezoneIana: cb.callbackTimezoneIana,
            scheduledBy: 'borrower_callback',
            notes: cb.humanReadableNote || 'Borrower requested callback'
          });
          console.log(`[CallbackPoller] Enqueued scheduled_job for callback on loan ${cb.loanId}`);
        }
      }
    } catch (err) {
      console.error('[CallbackPoller] Error:', err);
    }
  }, 30 * 1000); // Check every 30s
}

function startPtpMonitor(){const refresh=()=>void refreshServicingDates(true).catch(err=>console.error('[ServicingClock]',err));refresh();setInterval(refresh,15000);}

export function startJobs() {
  if (
    process.env.NODE_ENV === 'test' || 
    process.env.BUN_ENV === 'test' ||
    process.argv.some(a => a.toLowerCase().includes('test'))
  ) {
    // Tests manage job scheduler deterministically; do not run continuous background timers
    return;
  }
  console.log('[Jobs] Starting background job scheduler and durable worker...');
  DurableJobScheduler.start(15000); // Poll every 15 seconds
  startCallbackPoller();
  startPtpMonitor();
  setInterval(()=>void CampaignDialer.tick().catch(()=>console.error('[CampaignDialer] Poll failed; no automatic provider retry.')),15000);
  console.log('[Jobs] Durable job scheduler, callback poller, and PTP monitor active.');
}

