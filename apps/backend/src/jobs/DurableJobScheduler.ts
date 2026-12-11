import {isAutomaticBorrowerCallback} from '../domain/campaigns/CallbackKind';
import { isReferenceAccount,isBrowserTestAccount } from '../domain/accounts/RecordProvenance';
import { db } from '../db/client';
import {
  scheduledJobs,
  campaigns,
  campaignMembers,
  loans,
  phoneNumbers,
  borrowers,
  callbacks,
  v1Restrictions,
  dncRecords,
  callAttempts,
  eligibilityEvaluations
} from '../db/schema';
import { eq, and, lte, desc, sql } from 'drizzle-orm';
import { PreDialGate } from '../domain/eligibility/PreDialGate';
import { VapiClient } from '../providers/vapi/VapiClient';
import { config } from '../config';
import { OperationalSettingsService } from '../domain/settings/OperationalSettingsService';
import { DestinationRegistryService } from '../domain/settings/DestinationRegistryService';
import { evaluateContact } from '../domain/eligibility/EvaluationService';

export interface SchedulerHeartbeat {
  status: 'running' | 'idle' | 'stopped';
  lastPolledAt: string | null;
  lastJobProcessedAt: string | null;
  jobsProcessedCount: number;
  workerId: string;
}

export class DurableJobScheduler {
  private static workerId = `worker-${Math.random().toString(36).substring(2, 9)}`;
  private static intervalMs = 15000; // 15 seconds
  private static timer: any = null;
  private static isRunning = false;
  private static lastPolledAt: Date | null = null;
  private static lastJobProcessedAt: Date | null = null;
  private static jobsProcessedCount = 0;

  static getHeartbeat(): SchedulerHeartbeat {
    return {
      status: this.isRunning ? 'running' : 'idle',
      lastPolledAt: this.lastPolledAt ? this.lastPolledAt.toISOString() : null,
      lastJobProcessedAt: this.lastJobProcessedAt ? this.lastJobProcessedAt.toISOString() : null,
      jobsProcessedCount: this.jobsProcessedCount,
      workerId: this.workerId
    };
  }

  static start(intervalMs: number = 15000) {
    if (this.timer) return;
    this.intervalMs = intervalMs;
    this.isRunning = true;
    console.log(`[DurableJobScheduler] Started worker ${this.workerId} with interval ${this.intervalMs}ms`);

    this.timer = setInterval(async () => {
      await this.pollAndExecute();
    }, this.intervalMs);

    // Initial immediate poll
    this.pollAndExecute().catch(err => {
      console.error('[DurableJobScheduler] Initial poll error:', err);
    });
  }

  static stop() {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
    this.isRunning = false;
    console.log(`[DurableJobScheduler] Stopped worker ${this.workerId}`);
  }

  /**
   * Atomic claim of due scheduled jobs using Postgres atomic UPDATE ... RETURNING
   */
  static async claimNextDueJob() {
    const nowIso = new Date().toISOString();
    // Atomic lease: pick 1 scheduled job where due_at_utc <= now
    const claimedRows = await db.execute(sql`
      UPDATE scheduled_jobs
      SET status = 'claimed',
          claimed_at = now(),
          lease_expires_at = now() + interval '5 minutes',
          claimed_by_worker = ${this.workerId},
          updated_at = now()
      WHERE id = (
        SELECT id
        FROM scheduled_jobs
        WHERE status = 'scheduled'
          AND due_at_utc <= now()
        ORDER BY due_at_utc ASC
        LIMIT 1
        FOR UPDATE SKIP LOCKED
      )
      RETURNING *;
    `);

    return (claimedRows as any)[0] || null;
  }

  static async pollAndExecute() {
    this.lastPolledAt = new Date();
    try {
      await this.recoverStaleJobs();
      // Keep claiming and executing until no due jobs remain
      let job = await this.claimNextDueJob();
      while (job) {
        await this.processJob(job);
        this.jobsProcessedCount++;
        this.lastJobProcessedAt = new Date();
        job = await this.claimNextDueJob();
      }
    } catch (err) {
      console.error('[DurableJobScheduler] Poll execution error:', err);
    }
  }

  static async processJob(job: any) {
    // Re-read and atomically enter execution. A cancelled/completed or already-running job cannot be resurrected.
    const [executionJob]=await db.update(scheduledJobs).set({status:'running',updatedAt:new Date()}).where(and(eq(scheduledJobs.id,job.id),sql`${scheduledJobs.status} IN ('scheduled','claimed')`)).returning();
    if(!executionJob)return;
    job=executionJob;

    const now = new Date();
    const jobId = job.id;
    const loanId = job.loanId || job.loan_id;
    const jobType = job.jobType || job.job_type;
    const phoneNumberId = job.phoneNumberId || job.phone_number_id;
    const campaignIdFromJob = job.campaignId || job.campaign_id;

    const origin=await db.query.loans.findFirst({where:(l,{eq})=>eq(l.id,loanId)});
    const linked=job.callbackId?await db.query.callbacks.findFirst({where:(c,{eq})=>eq(c.id,job.callbackId)}):null;
    if(linked&&linked.status!=='scheduled'){
      await db.update(scheduledJobs).set({status:linked.status==='completed'?'completed':'cancelled',updatedAt:now}).where(and(eq(scheduledJobs.id,jobId),eq(scheduledJobs.status,'running')));return;
    }
    if(linked?.sourceType==='SPECIALIST_CALLBACK'||jobType==='SPECIALIST_CALLBACK'){
      await db.update(scheduledJobs).set({status:'awaiting_staff',blockedAtExecutionReason:'Human callback request recorded in urgent Servicing Records. Automated dialing is not permitted for this request.',updatedAt:now}).where(eq(scheduledJobs.id,jobId));return;
    }
    if(linked&&isAutomaticBorrowerCallback(linked)&&linked.sourceType!=='QA_SCENARIO'){
      await db.update(scheduledJobs).set({status:'awaiting_dispatch',blockedAtExecutionReason:'The paced automatic worker owns this borrower-requested callback, subject to telephone permission and current contact checks.',updatedAt:now}).where(eq(scheduledJobs.id,jobId));return;
    }
    if((origin&&isReferenceAccount(origin)&&!isBrowserTestAccount(origin))||jobType==='SCENARIO_TEST'||job.scheduledBy==='scenario_fixture'||linked?.sourceType==='QA_SCENARIO'){
      await db.update(scheduledJobs).set({status:'scenario_hold',blockedAtExecutionReason:'Reference or scenario work is preserved and is not eligible for operational dispatch.',updatedAt:now}).where(and(eq(scheduledJobs.id,jobId),eq(scheduledJobs.status,'running')));return;
    }
    if(origin&&isBrowserTestAccount(origin)){
      let status='awaiting_operator',reason='Browser-only test work. Open the account and start browser audio; telephone dispatch is prohibited.';
      try{const current=await evaluateContact(loanId,campaignIdFromJob||undefined,phoneNumberId||undefined,'browser');if(!current.evaluation.eligible){status='blocked_at_execution';reason=current.evaluation.reason||'Example contact is blocked.';}}catch(error){status='blocked_at_execution';reason=(error as Error).message;}
      await db.update(scheduledJobs).set({status,blockedAtExecutionReason:reason,claimedByWorker:null,leaseExpiresAt:null,updatedAt:now}).where(and(eq(scheduledJobs.id,jobId),eq(scheduledJobs.status,'running')));return;
    }
    const settings = await OperationalSettingsService.getSettings();
    if (!settings.effective.outboundCalls) {
      let status='awaiting_operator';
      let reason=settings.effective.browserTesting?'Due for operator-initiated browser conversation. No telephone call dispatched.':'Voice channels are disabled. Enable a channel and review this follow-up.';
      if(settings.effective.browserTesting){
        try{const current=await evaluateContact(loanId,campaignIdFromJob||undefined,phoneNumberId||undefined,'browser');if(!current.evaluation.eligible){status='blocked_at_execution';reason=current.evaluation.reason||'Current contact eligibility is blocked.';}}
        catch(error){status='blocked_at_execution';reason=(error as Error).message;}
      }
      await db.update(scheduledJobs).set({status,blockedAtExecutionReason:reason,claimedByWorker:null,leaseExpiresAt:null,updatedAt:now}).where(and(eq(scheduledJobs.id,jobId),eq(scheduledJobs.status,'running')));
      return;
    }

    if(jobType==='CAMPAIGN_RUN'){
      await db.update(scheduledJobs).set({status:'awaiting_operator',blockedAtExecutionReason:'Queue prepared. Explicitly start automatic calling on the campaign; the paced campaign worker owns initial dialing.',updatedAt:now}).where(eq(scheduledJobs.id,jobId));return;
    }

    // Reload loan, borrower, phone, campaign, DNC, V1, callbacks, call attempts
    const loan = await db.query.loans.findFirst({ where: (l, { eq }) => eq(l.id, loanId) });
    if (!loan) {
      await db.update(scheduledJobs)
        .set({ status: 'provider_failed', blockedAtExecutionReason: 'Loan record not found', updatedAt: now })
        .where(eq(scheduledJobs.id, jobId));
      return;
    }

    const borrower = await db.query.borrowers.findFirst({ where: (b, { eq }) => eq(b.loanId, loan.id) });

    let phone = phoneNumberId
      ? await db.query.phoneNumbers.findFirst({ where: (p, { eq }) => eq(p.id, phoneNumberId) })
      : null;

    if (!phone) {
      phone = await db.query.phoneNumbers.findFirst({
        where: (p, { eq, and }) => and(eq(p.loanId, loan.id), eq(p.isPrimary, true))
      });
    }

    if (!phone) {
      phone = await db.query.phoneNumbers.findFirst({
        where: (p, { eq }) => eq(p.loanId, loan.id)
      });
    }

    if (!phone) {
      await db.update(scheduledJobs)
        .set({ status: 'blocked_at_execution', blockedAtExecutionReason: 'No phone number available for loan', updatedAt: now })
        .where(eq(scheduledJobs.id, job.id));
      return;
    }

    // Load campaign
    const campaignId = job.campaignId || job.campaign_id || loan.campaignId;
    let camp = campaignId ? await db.query.campaigns.findFirst({ where: (cp, { eq }) => eq(cp.id, campaignId) }) : null;
    if (!camp) {
      await db.update(scheduledJobs).set({status:'blocked_at_execution',blockedAtExecutionReason:'No campaign is linked to this follow-up. Select a campaign before telephone execution.',updatedAt:now}).where(eq(scheduledJobs.id,jobId));return;
    }

    if(camp?.status==='running'){await db.update(scheduledJobs).set({status:'awaiting_operator',blockedAtExecutionReason:'This running campaign uses the paced automatic worker for due borrower callbacks.',updatedAt:now}).where(eq(scheduledJobs.id,jobId));return;}

    // Safety: If job is automated campaign run, ensure campaign is active
    if ((job.jobType === 'CAMPAIGN_RUN' || job.job_type === 'CAMPAIGN_RUN') && camp?.status !== 'active') {
      await db.update(scheduledJobs).set({
        status: 'blocked_at_execution',
        blockedAtExecutionReason: `Campaign ${camp?.name || 'unknown'} is not active (${camp?.status})`,
        updatedAt: now
      }).where(eq(scheduledJobs.id, job.id));
      return;
    }

    // Fresh Gate Evaluation
    const dncAcc = await db.query.dncRecords.findFirst({
      where: (d, { eq, and }) => and(eq(d.loanId, loan.id), eq(d.isActive, true))
    });

    const v1 = await db.query.v1Restrictions.findMany({
      where: (v, { eq, and }) => and(eq(v.loanId, loan.id), eq(v.isActive, true))
    });

    const cbs = await db.query.callbacks.findMany({
      where: (cb, { and, eq }) => and(eq(cb.loanId, loan.id), eq(cb.status, 'scheduled'))
    });

    const recentAttempts = await db.query.callAttempts.findMany({
      where: (ca, { eq }) => eq(ca.loanId, loan.id),
      orderBy: [desc(callAttempts.initiatedAt)],
      limit: 5
    });

    const evalResult = PreDialGate.evaluate({
      loan: {
        id: loan.id,
        dpd: loan.dpd,
        isBankrupt: loan.isBankrupt,
        isLitigation: loan.isLitigation,
        isDeceased: loan.isDeceased,
        hasLossMitigation: loan.hasLossMitigation,
        hasActiveDispute: loan.hasActiveDispute,
        contactAttemptCount: loan.contactAttemptCount,
        priorityScore: loan.priorityScore
      },
      phone: {
        id: phone.id,
        phoneE164: phone.phoneE164,
        lineType: phone.lineType,
        tcpaConsent: phone.tcpaConsent,
        dnc: phone.dnc,
        timezoneIana: phone.timezoneIana,
        isHygieneVerified: phone.isHygieneVerified,
        preferredContactWindowStart: phone.preferredContactWindowStart,
        preferredContactWindowEnd: phone.preferredContactWindowEnd
      },
      campaign: {
        id: camp?.id || 'camp',
        dpdMin: camp?.dpdMin || 1,
        dpdMax: camp?.dpdMax || 59,
        maxAttempts: camp?.maxAttempts || 3,
        dailyCap: camp?.dailyCap || 2,
        weeklyCap: camp?.weeklyCap || 6,
        cooldownHours: camp?.cooldownHours || 4
      },
      accountDnc: !!dncAcc,
      numberDnc: phone.dnc,
      activeV1Restrictions: v1 as any,
      pendingCallbacks: cbs as any,
      recentCallAttempts: recentAttempts as any,
      activeConcurrentCalls: 0
    }, now);

    // Record evaluation
    const [evalRecord] = await db.insert(eligibilityEvaluations).values({
      loanId: loan.id,
      phoneNumberId: phone.id,
      campaignId: camp?.id || loan.campaignId || '00000000-0000-0000-0000-000000000000',
      finalResult: evalResult.finalResult,
      checkResults: evalResult.checkResults as any,
      triggeredDial: evalResult.eligible
    }).returning();

    // If blocked at due time: mark BLOCKED_AT_EXECUTION and do not create false call attempt
    if (!evalResult.eligible) {
      console.log(`[DurableJobScheduler] Job ${job.id} blocked at execution: ${evalResult.finalResult} (${evalResult.reason})`);
      await db.update(scheduledJobs).set({
        status: 'blocked_at_execution',
        blockedAtExecutionReason: `${evalResult.finalResult}: ${evalResult.reason}`,
        lastEvaluationSnapshot: evalResult as any,
        updatedAt: now
      }).where(eq(scheduledJobs.id, job.id));
      return;
    }

    // Safety Interlock check for target destination
    const targetNumber = phone.phoneE164;
    const allowed = (config.ALLOWED_TEST_DESTINATIONS || '').split(',').map((n: string) => n.trim()).filter(Boolean);

    if (!config.PRODUCTION_CALLS_ENABLED && !allowed.includes(targetNumber)) {
      console.log(`[DurableJobScheduler] Job ${job.id} blocked: Destination ${targetNumber} not in ALLOWED_TEST_DESTINATIONS`);
      await db.update(scheduledJobs).set({
        status: 'blocked_at_execution',
        blockedAtExecutionReason: `SAFETY_INTERLOCK: Destination ${targetNumber.replace(/\d(?=\d{4})/g, 'x')} not in ALLOWED_TEST_DESTINATIONS`,
        lastEvaluationSnapshot: evalResult as any,
        updatedAt: now
      }).where(eq(scheduledJobs.id, job.id));
      return;
    }

    const currentSettings = await OperationalSettingsService.getSettings();
    const destinationApproved = await DestinationRegistryService.isDestinationVerified(phone.phoneE164);
    if (!camp || !['ready','active','running'].includes(camp.status) || !currentSettings.effective.campaignAutodispatch || !destinationApproved) {
      await db.update(scheduledJobs).set({ status:'blocked_at_execution', blockedAtExecutionReason: !camp ? 'Select the campaign for this follow-up.' : !['ready','active','running'].includes(camp.status) ? 'Campaign is paused, completed, or not ready.' : !destinationApproved ? 'Telephone destination authorization is missing.' : 'Automatic dispatch is disabled. Operator review required.', updatedAt:now }).where(eq(scheduledJobs.id,jobId));
      return;
    }
    const fresh = await evaluateContact(loan.id, camp.id, phone.id, 'telephone');
    if (!fresh.evaluation.eligible) {
      await db.update(scheduledJobs).set({status:'blocked_at_execution',blockedAtExecutionReason:fresh.evaluation.reason,lastEvaluationSnapshot:fresh.evaluation,updatedAt:now}).where(eq(scheduledJobs.id,jobId));return;
    }
    const [attempt] = await db.insert(callAttempts).values({loanId:loan.id,borrowerId:borrower?.id,campaignId:camp.id,phoneNumberId:phone.id,referenceNumber:`CALL-${crypto.randomUUID()}`,dialedPhoneE164:phone.phoneE164,callMode:'NORMAL_DIAL',initiationSource:'SCHEDULED_JOB',callStatus:'initiated'}).returning();
    try {
      const result = await VapiClient.initiateOutboundCall({toNumber:phone.phoneE164,customerName:borrower ? `${borrower.firstName} ${borrower.lastName}` : undefined,contextVariables:{scheduled_job_id:jobId,loan_id:loan.id,borrower_id:borrower?.id,callAttemptId:attempt.id,borrower_first_name:borrower?.firstName,amount_past_due:loan.pastDueAmount,total_to_cure:loan.totalToCure,days_past_due:String(loan.dpd)}});
      if (!result.success || !result.callId) throw new Error(result.error || 'Provider did not acknowledge the call.');
      await db.update(callAttempts).set({vapiCallId:result.callId}).where(eq(callAttempts.id,attempt.id));
      await db.update(scheduledJobs).set({status:'dispatched',dispatchedAt:new Date(),resultingCallAttemptId:attempt.id,blockedAtExecutionReason:null,updatedAt:new Date()}).where(eq(scheduledJobs.id,jobId));
    } catch(error:any) {
      await db.update(callAttempts).set({callStatus:'tech_failure',isTechnicalFailure:true,failureDetail:error.message,endedAt:new Date()}).where(eq(callAttempts.id,attempt.id));
      await db.update(scheduledJobs).set({status:'provider_failed',resultingCallAttemptId:attempt.id,blockedAtExecutionReason:`Provider dispatch failed or acknowledgement is uncertain. Review before retrying: ${error.message}`,updatedAt:new Date()}).where(eq(scheduledJobs.id,jobId));
    }
  }

  /**
   * Heartbeat to renew worker lease on an actively running job
   */
  static async heartbeat(jobId: string, extensionMinutes: number = 5) {
    await db.execute(sql`
      UPDATE scheduled_jobs
      SET lease_expires_at = now() + (${extensionMinutes} || ' minutes')::interval,
          updated_at = now()
      WHERE id = ${jobId} AND status = 'running';
    `);
  }

  /**
   * Safe recovery of stale processing/claimed jobs from workers that crashed or timed out.
   * Jobs within their active lease window are strictly protected from theft.
   */
  static async recoverStaleJobs(staleThresholdMs: number = 5 * 60 * 1000) {
    const cutoff = new Date(Date.now() - staleThresholdMs).toISOString();
    const result = await db.execute(sql`
      UPDATE scheduled_jobs
      SET status = 'scheduled',
          claimed_by_worker = NULL,
          lease_expires_at = NULL,
          notes = COALESCE(notes, '') || ' [Auto-recovered from stale processing state at ' || now() || ']',
          updated_at = now()
      WHERE status IN ('claimed', 'running')
        AND (
          (lease_expires_at IS NOT NULL AND lease_expires_at < now())
          OR (lease_expires_at IS NULL AND claimed_at < ${cutoff}::timestamptz)
        )
      RETURNING id;
    `);
    return (result as any).length || 0;
  }
}
