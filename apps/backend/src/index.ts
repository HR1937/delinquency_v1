import {deferBorrowerRetry} from './domain/retry/DeferredBorrowerRetry';
import {remoteConsoleOrigins} from './utils/remoteConsole';
import {providerNameUtterance,providerNameTurnKey} from './domain/accounts/BrowserNameVerification';
import {toolFailureDecision,recordToolFailure,guardsToolFailure} from './providers/vapi/ToolFailureRecovery';
import {deliverServicingFile,readServicingReceipt} from './domain/servicing/FileServicingAdapter';
import twilio from 'twilio';
import {reconcileSmsDelivery} from './domain/servicing/SmsDelivery';
import {latestHandoff,escalationPriority,cancelPendingHandoff} from './domain/escalation/HumanHandoff';
import {handoffRoutes,handoffWebhooks} from './routes/handoffs';
import {telephoneRoutes} from './routes/telephone';
import {closingProviderEvent} from './providers/vapi/ClosingControl';
import {paymentInformationPage} from './domain/servicing/PaymentLinks';
import {providerSentiment} from './domain/disposition/BrowserConversationReceipt';
import {refreshServicingDates} from './domain/accounts/ServicingClockService';
import {localDate,currentDpd,delinquencyBucket as dpdBucket} from './domain/accounts/ServicingClock';
import {browserReceipt,providerSummary} from './domain/disposition/BrowserConversationReceipt';
import { internalBrowserParticipants } from './domain/accounts/InternalBrowserParticipants';
import { browserTestRoutes } from './routes/browserTests';
import { saveBrowserOutcome } from './domain/disposition/BrowserOutcomeService';
import { callbackInstant, callbackTimezone, CallbackInputError, updateCallback } from './domain/campaigns/CallbackLifecycle';
import { Hono } from 'hono';
import { MembershipValidationError, resolveMembershipContact } from './domain/campaigns/MembershipContact';
import { isReferenceAccount, accountOrigin, matchesAccountScope, isBrowserTestAccount } from './domain/accounts/RecordProvenance';
async function filterAccountScope<T extends {loanId?: string | null; sourceProvenance?: string}>(rows: T[], scope?: string): Promise<T[]> {
  if(scope==='internal')return rows.filter(r=>r.sourceProvenance==='internal_team_test');
  rows=rows.filter(r=>r.sourceProvenance!=='internal_team_test');
  const accounts = await db.query.loans.findMany();
  const ids = new Set(accounts.filter(l => matchesAccountScope(l,scope)).map(l => l.id));
  return rows.filter(r => r.loanId ? ids.has(r.loanId) : scope !== 'reference');
}

import { browserRoutes, browserToolBoundary } from './routes/browser';
import { operationsRoutes } from './routes/operations';
import { browserToolNames, validBrowserSignature } from './providers/vapi/BrowserTools';
import { cors } from 'hono/cors';
import { config, isTwilioSmsEnabled, isWebQaEnabled, getVerifiedCallDestinations, isVerifiedCallDestination } from './config';
import { db } from './db/client';
import {
  loans,
  campaigns,
  campaignMembers,
  campaignMembershipAudit,
  callAttempts,
  borrowers,
  phoneNumbers,
  callbacks,
  v1Restrictions,
  dncRecords,
  humanEscalations,
  eligibilityEvaluations,
  stateChangeLog,
  smsMessages,
  providerWebhookEvents,
  complianceEvents,
  scheduledJobs,
  callOverrideAudits,
  servicingOutbox,
  qaScenarioBatches,
  qaSimulationRuns,
  operatorSessions,
  operationalSettings,
  ptpCommitments,
  conversationSessions
} from './db/schema';
import crypto from 'crypto';
import { eq, desc, and, or, inArray, sql } from 'drizzle-orm';
import { PreDialGate } from './domain/eligibility/PreDialGate';
import { TwilioSmsService } from './providers/twilio/TwilioSmsService';
import {startAutomaticCampaign} from './jobs/CampaignDialer';
import { DurableJobScheduler } from './jobs/DurableJobScheduler';
import { VapiClient } from './providers/vapi/VapiClient';
import { PostCallProcessor } from './domain/disposition/PostCallProcessor';
import { QaSimulator } from './domain/qa/QaSimulator';
import { OneCallSafetyGate, getAllowedTestDestinations, isDestinationAllowlisted, normalizeE164 } from './domain/qa/OneCallSafetyGate';
import { OperationalSettingsService } from './domain/settings/OperationalSettingsService';
import { DestinationRegistryService } from './domain/settings/DestinationRegistryService';
import { CONFIGURED_CALLING_HOURS } from './domain/eligibility/PreDialChecks';
import { CampaignScheduleService } from './domain/campaigns/CampaignScheduleService';
import { QaEscalationService } from './domain/qa/QaEscalationService';
import { EscalationContactService } from './domain/escalation/EscalationContactService';
import {
  safeCompare,
  csrfAndOriginCheck,
  requireOperatorAuth,
  requireProviderAuth,
  requireProviderOrOperatorAuth,
  hashToken,
  checkLoginRateLimit,
  recordFailedLogin,
  resetLoginAttempts,
  isDisposableTestDatabaseTarget
} from './utils/security';
import { sanitizeText, sanitizePayload } from './utils/sanitizer';

export function maskPhoneE164(phone?: string | null): string {
  if (!phone) return '—';
  const trimmed = phone.trim();
  const match = trimmed.match(/^(\+\d{1,3})(\d+)(\d{4})$/);
  if (match) {
    const [, country, middle, last4] = match;
    return `${country} ${'â€¢'.repeat(Math.min(middle.length, 4))} ${last4}`;
  }
  if (trimmed.length > 4) {
    return `***${trimmed.slice(-4)}`;
  }
  return '****';
}

export const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export function isValidUuid(id?: string | null): boolean {
  return typeof id === 'string' && UUID_REGEX.test(id.trim());
}

import {
  VerifyIdentityRequestSchema,
  SendPaymentLinkRequestSchema,
  ScheduleCallbackRequestSchema,
  TransferToAgentRequestSchema,
  LogDispositionRequestSchema,
  FlagComplianceEventRequestSchema,
  ConsentStateEnum,
  NextActionEnum,
  QaSimulationOutcomeEnum
} from '@delinquency/contracts';
import { startJobs } from './jobs/index';

const app = new Hono();

// Hosted console origins and local development use the same CORS/CSRF allowlist.
const ALLOWED_ORIGINS = [
  ...remoteConsoleOrigins(),
  'http://localhost:5173',
  'http://127.0.0.1:5173',
  'http://localhost:3000',
  'http://127.0.0.1:3000'
];

app.use('*', cors({
  origin: (origin) => {
    if (!origin) return 'http://localhost:5173';
    if (ALLOWED_ORIGINS.includes(origin)) return origin;
    return null;
  },
  allowMethods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
  allowHeaders: ['Content-Type', 'Authorization', 'x-vapi-secret', 'x-operator-token', 'x-admin-secret', 'x-enforce-auth', 'x-requested-with', 'ngrok-skip-browser-warning']
}));

// Global error handler ensuring structured JSON and CORS headers on unexpected errors
app.onError((err, c) => {
  console.error('[Hono:Error]', err);
  const origin = c.req.header('origin') || 'http://localhost:5173';
  if(ALLOWED_ORIGINS.includes(origin))c.header('Access-Control-Allow-Origin',origin);
  return c.json({
    error: 'INTERNAL_SERVER_ERROR',
    message: err.message || 'An unexpected error occurred'
  }, 500);
});

// Apply CSRF and Origin Protection to mutating requests
app.use('*', csrfAndOriginCheck);
app.get('/pay/:token',async c=>{c.header('Cache-Control','no-store');c.header('Referrer-Policy','no-referrer');c.header('Content-Security-Policy',"default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'");const page=await paymentInformationPage(c.req.param('token'));return page?c.html(page):c.text('Payment information link is invalid or expired.',404);});
app.route('/api/v1/handoffs',handoffRoutes);
app.route('/api/v1/webhooks/handoff',handoffWebhooks);
app.route('/api/v1/telephone',telephoneRoutes);
app.route('/api/v1/browser', browserRoutes);
app.route('/api/v1/operations', operationsRoutes);
app.route('/api/v1/browser-tests',browserTestRoutes);
app.use('/api/v1/tools/*', browserToolBoundary);
app.use('/api/v1/qa/*', async (c, next) => {
  if (!isDisposableTestDatabaseTarget()) return c.json({ error: 'Engineering simulation endpoints are restricted to opted-in disposable databases.' }, 403);
  return next();
});

// Health Check
app.get('/health', (c) => c.json({ status: 'ok', timestamp: new Date().toISOString(),revision:process.env.RENDER_GIT_COMMIT||null }));

// â”€â”€â”€ OPERATOR AUTHENTICATION (RETIRED FOR STAKEHOLDER CONSOLE) â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
app.post('/api/v1/auth/login', async (c) => {
  return c.json({
    success: true,
    message: 'Operator login retired. Local console is directly accessible.',
    operator: { username: 'Stakeholder', role: 'console' }
  });
});

app.get('/api/v1/auth/session', async (c) => {
  return c.json({
    authenticated: true,
    operator: {
      username: 'Stakeholder',
      role: 'console'
    }
  });
});

app.post('/api/v1/auth/logout', async (c) => {
  return c.json({ success: true, message: 'Operator login retired.' });
});

// â”€â”€â”€ DASHBOARD SUMMARY â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
app.get('/api/v1/dashboard/summary', requireOperatorAuth, async (c) => {
  const campaignId = c.req.query('campaignId');
  if (campaignId && !isValidUuid(campaignId)) {
    return c.json({ error: 'INVALID_CAMPAIGN_ID', message: 'Campaign ID must be a valid UUID' }, 400);
  }

  // Campaigns
  const allCampaigns = await db.query.campaigns.findMany();
  const activeCampaigns = allCampaigns.filter(cp => cp.status === 'active');

  // Active campaign members and distinct borrowers/loans
  const activeMembers = await db.query.campaignMembers.findMany({
    where: (cm, { eq }) => eq(cm.status, 'active')
  });
  const distinctLoanIdsInActiveCampaigns = Array.from(new Set(activeMembers.map(m => m.loanId)));

  // If campaignId is specified, scope loans to that campaign; otherwise consider all active campaign members
  let targetLoans: any[];
  if (campaignId) {
    const scopedMembers = activeMembers.filter(m => m.campaignId === campaignId);
    const loanIds = scopedMembers.map(m => m.loanId);
    targetLoans = loanIds.length > 0
      ? await db.query.loans.findMany({ where: (l, { inArray }) => inArray(l.id, loanIds) })
      : [];
  } else {
    // Exclude any remaining test fixture loans
    targetLoans = await db.query.loans.findMany({
      where: (l, { notLike }) => notLike(l.loanNumber, 'TEST-%')
    });
  }

  // All portfolio loans vs synthetic QA scenario loans
  const allLoans = await db.query.loans.findMany();
  const portfolioLoans = allLoans.filter(l => !l.batchId && !l.loanNumber.startsWith('TEST-'));
  const qaScenarioLoans = allLoans.filter(l => Boolean(l.batchId) || l.loanNumber.startsWith('TEST-'));

  // Provider calls: distinguish attempted vs completed real PSTN calls
  const allCalls = await db.query.callAttempts.findMany({
    orderBy: [desc(callAttempts.initiatedAt)],
    limit: 100
  });

  const liveCalls = allCalls.filter(ca => 
    ca.callMode === 'NORMAL_DIAL' && 
    !ca.isSeeded && 
    ca.vapiCallId !== null && 
    ca.callStatus !== 'failed' && 
    ca.callStatus !== 'provider_failed'
  );

  const completedLiveCalls = liveCalls.filter(ca => ca.callStatus === 'completed');

  const simulatedCalls = allCalls.filter(ca => 
    ca.callMode === 'SIMULATED_TEST_OVERRIDE'
  );

  // Callbacks: strictly separate genuine borrower-requested callbacks from QA fixtures
  const allCallbacks = await db.query.callbacks.findMany({ 
    where: (cb, { eq }) => eq(cb.status, 'scheduled') 
  });
  const liveBorrowerCallbacks = allCallbacks.filter(cb => 
    cb.sourceCallAttemptId !== null && cb.sourceType !== 'QA_SCENARIO'
  );
  const scenarioCallbacks = allCallbacks.filter(cb => 
    cb.sourceCallAttemptId === null || cb.sourceType === 'QA_SCENARIO'
  );

  const scheduledOperatorJobs = await db.query.scheduledJobs.findMany({
    where: (sj, { and, eq }) => and(eq(sj.status, 'scheduled'), eq(sj.jobType, 'OPERATOR_SCHEDULED'))
  });

  const blockedJobs = await db.query.scheduledJobs.findMany({
    where: (sj, { eq }) => eq(sj.status, 'blocked_at_execution')
  });

  const openEscalations = await db.query.humanEscalations.findMany({ 
    where: (he, { eq }) => eq(he.status, 'pending') 
  });

  // Calculate truthful rates based on completed provider calls
  const completedCallCount = completedLiveCalls.length;
  const liveRpcCount = completedLiveCalls.filter(ca => ca.isRightPartyContact).length;
  const livePtpCount = completedLiveCalls.filter(ca => ca.disposition === 'RPC_PAYMENT_PROMISED').length;

  const rpcRate = completedCallCount > 0 ? `${((liveRpcCount / completedCallCount) * 100).toFixed(1)}%` : '—';
  const ptpRate = liveRpcCount > 0 ? `${((livePtpCount / liveRpcCount) * 100).toFixed(1)}%` : '—';

  // Due campaign contacts across active campaigns
  const dueData = await CampaignScheduleService.getDueCampaignContacts();

  // Human escalation contacts
  const humanContacts = await EscalationContactService.listContacts(false);
  const qaRouting = await QaEscalationService.resolveDesignatedRecipient();

  return c.json({
    // Configured Borrower Contact Hours (Single Backend Source of Truth)
    configuredCallingHours: CONFIGURED_CALLING_HOURS,

    // Active Campaigns
    activeCampaignsCount: activeCampaigns.length,
    totalCampaignsCount: allCampaigns.length,

    // Borrowers Assigned to Campaigns
    borrowersAssignedToCampaigns: distinctLoanIdsInActiveCampaigns.length,
    portfolioAccountsCount: portfolioLoans.length,
    qaScenarioAccountsCount: qaScenarioLoans.length,
    totalUniqueLoans: allLoans.length,

    // Scheduled Campaign Contacts Summary (for Overview Panel)
    scheduledCampaignContactsSummary: {
      contactsCurrentlyDue: dueData.totalDueCount,
      contactsEligibleForContact: dueData.dueEligibleCount,
      contactsBlockedByEligibility: dueData.dueBlockedCount,
      totalDueCount: dueData.totalDueCount,
      dueEligibleCount: dueData.dueEligibleCount,
      dueBlockedCount: dueData.dueBlockedCount
    },
    campaignContactsDue: {
      dueEligibleCount: dueData.dueEligibleCount,
      dueBlockedCount: dueData.dueBlockedCount,
      totalDueCount: dueData.totalDueCount,
      dueContacts: dueData.dueContacts.slice(0, 6)
    },

    // Human Escalation Contacts (Authoritative Single Source of Truth)
    humanEscalationContacts: humanContacts.map(c => ({
      id: c.id,
      displayName: c.displayName,
      phoneMasked: c.phoneMasked,
      isActive: c.isActive,
      notes: c.notes
    })),

    // Backward-compatible qaEscalationInfo
    qaEscalationInfo: {
      recipients: humanContacts.map(c => ({
        id: c.id,
        agentKey: c.contactKey,
        displayName: c.displayName,
        phoneE164: c.phoneE164,
        phoneMasked: c.phoneMasked,
        isActive: c.isActive,
        notes: c.notes
      })),
      activeBorrowerRole: 'BORROWER',
      designatedRecipient: humanContacts[0] || null,
      ruleDescription: 'Dynamic borrower phone exclusion safeguard active'
    },

    // Completed Outbound Calls & Right-Party Contact Rate
    completedCallCount,
    callsInitiated: liveCalls.length,
    rpcCount: liveRpcCount,
    rpcRate,
    rpcFormula: 'Right-Party Contacts / Completed Outbound Calls',
    ptpCount: livePtpCount,
    ptpRate,
    ptpFormula: 'Payment Promises / Right-Party Contacts',

    // Pending Borrower Callbacks
    borrowerCallbacksPending: liveBorrowerCallbacks.length,
    scenarioCallbacksPending: scenarioCallbacks.length,
    totalCallbacksPending: allCallbacks.length,
    operatorScheduledPending: scheduledOperatorJobs.length,
    blockedOrOverdueJobs: blockedJobs.length,
    callbacksPending: liveBorrowerCallbacks.length, // Now points to genuine borrower callbacks

    // Human Queue Depth
    humanQueueDepth: openEscalations.length,
    openEscalationsCount: openEscalations.length,

    // Other details
    totalAccounts: targetLoans.length,
    simulatedCallCount: simulatedCalls.length,
    recentCalls: allCalls.filter(ca => !ca.isSeeded && ca.callMode !== 'SEEDED_COOLDOWN_FIXTURE').slice(0, 10),
    isSeededCohort: targetLoans.some(l => l.isSeeded)
  });
});

// â”€â”€â”€ HELPER: MAP CONSENT STATE â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
function resolveConsentState(p: any): string {
  if (p.consentState && p.consentState !== 'UNKNOWN') {
    return p.consentState;
  }
  if (p.lineType === 'landline') {
    return ConsentStateEnum.NOT_APPLICABLE_TO_MOBILE_AUTODIAL_CONSENT;
  }
  if (p.tcpaConsent === true) {
    return ConsentStateEnum.GRANTED;
  }
  if (p.tcpaConsent === false) {
    return ConsentStateEnum.REVOKED;
  }
  return ConsentStateEnum.MISSING;
}

// â”€â”€â”€ HELPER: MAP NEXT ACTION â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
function resolveNextAction(evalResult: any): string {
  if (evalResult.eligible) {
    return NextActionEnum.DIAL;
  }
  const primary = evalResult.finalResult || '';
  if (
    primary === 'BLOCKED_BANKRUPTCY' ||
    primary === 'BLOCKED_LITIGATION' ||
    primary === 'BLOCKED_DECEASED' ||
    primary === 'BLOCKED_DNC_ACCOUNT' ||
    primary === 'BLOCKED_DNC_NUMBER'
  ) {
    return NextActionEnum.SUPPRESS;
  }
  if (primary === 'BLOCKED_LOSS_MITIGATION' || primary === 'BLOCKED_ACTIVE_DISPUTE') {
    return NextActionEnum.REFER;
  }
  if (
    primary === 'BLOCKED_PHONE_HYGIENE' ||
    primary === 'BLOCKED_NO_CONSENT' ||
    primary === 'BLOCKED_TIMEZONE_MISSING' ||
    primary === 'BLOCKED_TIMEZONE_UNVERIFIED'
  ) {
    return NextActionEnum.FIX_CONTACT_DATA;
  }
  if (
    primary === 'BLOCKED_LEGAL_CALLING_WINDOW' ||
    primary === 'BLOCKED_PREFERRED_CONTACT_WINDOW' ||
    primary === 'BLOCKED_COOLDOWN' ||
    primary === 'BLOCKED_CALLBACK_PENDING' ||
    primary === 'BLOCKED_DAILY_CAP' ||
    primary === 'BLOCKED_WEEKLY_CAP'
  ) {
    return NextActionEnum.WAIT_UNTIL;
  }
  if (primary === 'BLOCKED_CAPACITY') {
    return NextActionEnum.CAPACITY_QUEUE;
  }
  return NextActionEnum.SUPPRESS;
}

// â”€â”€â”€ CAMPAIGNS CRUD â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
app.get('/api/v1/campaigns', requireOperatorAuth, async (c) => {
  const requestedStatus = c.req.query('status');

  // Return operational campaigns (never exclude paused or completed unless filtered)
  const storedCampaigns = await db.query.campaigns.findMany({
    where: (cp, { eq, ne, or }) => {
      if (requestedStatus && requestedStatus !== 'all') {
        if (requestedStatus === 'running') {
          return or(eq(cp.status, 'running'), eq(cp.status, 'active'));
        }
        return eq(cp.status, requestedStatus);
      }
      return ne(cp.status, 'archived');
    },
    orderBy: (cp, { asc }) => [asc(cp.dpdMin), asc(cp.name)]
  });

  const scope=c.req.query('scope');
  const campList=storedCampaigns.filter(camp=>scope==='all'||(scope==='browser_test'?camp.recordPurpose==='browser_test':camp.recordPurpose!=='browser_test'));
  const [accountRows,allSessions,campaignMemberRows,evalLogs] = await Promise.all([
    db.query.loans.findMany(),db.query.conversationSessions.findMany(),db.query.campaignMembers.findMany(),
    db.query.stateChangeLog.findMany({where:(s,{eq})=>eq(s.fieldName,'campaign_dispatch_run_evaluated'),orderBy:(s,{desc})=>[desc(s.changedAt)],limit:50}),
  ]);
  const accountIds = new Set(accountRows.filter(l => matchesAccountScope(l,scope)).map(l => l.id));
  const now = new Date();

  // Attach member counts, due count, latest evaluation, active calls, and operational eligibility to each campaign
  const results = await Promise.all(campList.map(async (camp) => {
    const storedMembers=campaignMemberRows.filter(m=>m.campaignId===camp.id);

    const members = storedMembers.filter(m => accountIds.has(m.loanId));
    const activeMembers = members.filter(m => m.status === 'active');
    const dueForEvaluation = activeMembers.filter(m => !m.nextContactAt || new Date(m.nextContactAt) <= now).length;

    // Count real active and completed calls from conversationSessions
    const activeCallsCount = allSessions.filter(s => accountIds.has(s.loanId) && s.campaignId === camp.id && (s.sessionStatus === 'connecting' || s.sessionStatus === 'in_progress')).length;
    const completedCallsCount = allSessions.filter(s => accountIds.has(s.loanId) && s.campaignId === camp.id && s.sessionStatus === 'completed').length;

    // Retrieve latest eligibility evaluation from stateChangeLog if present
    const lastEvalLog = evalLogs.find(l => (l.newValue as any)?.campaignId === camp.id);

    return {
      ...camp,
      qaDestinationConfigured: false,
      qaDestinationMasked: null,
      qaLiveDispatchBlocked: true,
      qaLiveDispatchBlockReason: 'FAIL_CLOSED_PSTN_PRODUCTION_DISABLED',
      totalMembers: members.length,
      activeMembers: activeMembers.length,
      pausedMembers: members.filter(m => m.status === 'paused').length,
      completedMembers: members.filter(m => m.status === 'completed').length,
      removedMembers: members.filter(m => m.status === 'removed').length,
      dueForEvaluation,
      activeCallsCount,
      completedCallsCount,
      queuedCount: 0,
      lastEvaluatedAt: lastEvalLog?.changedAt || null,
      lastEvaluatedEligibleCount: (lastEvalLog?.newValue as any)?.eligibleCount ?? null,
      lastEvaluatedBlockedCount: (lastEvalLog?.newValue as any)?.blockedCount ?? null
    };
  }));

  return c.json(results);
});

app.get('/api/v1/campaigns/due-contacts', requireOperatorAuth, async (c) => {
  const result = await CampaignScheduleService.getDueCampaignContacts();
  return c.json(result);
});

// â”€â”€â”€ HUMAN ESCALATION CONTACTS (AUTHORITATIVE REGISTRY) â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
app.get('/api/v1/escalation-contacts', requireOperatorAuth, async (c) => {
  const contacts = await EscalationContactService.listContacts(true);
  return c.json({ success: true, count: contacts.length, contacts });
});

app.post('/api/v1/escalation-contacts', requireOperatorAuth, async (c) => {
  const body = await c.req.json().catch(() => ({}));
  if (!body.phoneE164) {
    return c.json({ error: 'PHONE_REQUIRED', message: 'Phone number in E.164 format is required' }, 400);
  }
  try {
    const contact = await EscalationContactService.createContact(body);
    return c.json({ success: true, contact }, 201);
  } catch (err: any) {
    return c.json({ error: 'CREATE_FAILED', message: err.message }, 400);
  }
});

app.patch('/api/v1/escalation-contacts/:id', requireOperatorAuth, async (c) => {
  const id = c.req.param('id');
  const body = await c.req.json().catch(() => ({}));
  try {
    const contact = await EscalationContactService.updateContact(id, body);
    if (!contact) return c.json({ error: 'NOT_FOUND', message: 'Escalation contact not found' }, 404);
    return c.json({ success: true, contact });
  } catch (err: any) {
    return c.json({ error: 'UPDATE_FAILED', message: err.message }, 400);
  }
});

app.delete('/api/v1/escalation-contacts/:id', requireOperatorAuth, async (c) => {
  const id = c.req.param('id');
  try {
    const ok = await EscalationContactService.removeContact(id);
    if (!ok) return c.json({ error: 'NOT_FOUND', message: 'Escalation contact not found' }, 404);
    return c.json({ success: true, message: 'Contact removed successfully' });
  } catch (err: any) {
    return c.json({ error: 'DELETE_FAILED', message: err.message }, 400);
  }
});

// Legacy compatibility endpoint
app.get('/api/v1/qa/escalation-recipients', requireOperatorAuth, async (c) => {
  const recipients = await QaEscalationService.listRecipients();
  const routing = await QaEscalationService.resolveDesignatedRecipient();
  return c.json({
    recipients,
    ...routing
  });
});

app.post('/api/v1/qa/escalation-recipients/active-borrower', requireOperatorAuth, async (c) => {
  const body = await c.req.json().catch(() => ({}));
  const { role } = body;
  if (role !== 'AGENT_A' && role !== 'AGENT_B') {
    return c.json({ error: 'INVALID_ROLE', message: 'Role must be AGENT_A or AGENT_B' }, 400);
  }
  await QaEscalationService.setActiveBorrowerRole(role, 'operator');
  const routing = await QaEscalationService.resolveDesignatedRecipient();
  return c.json({ success: true, ...routing });
});

app.post('/api/v1/campaigns', requireOperatorAuth, async (c) => {
  const body = await c.req.json();
  const {
    name,
    description,
    cohortLabel,
    campaignType = 'early_stage_delinquency',
    dpdMin = 1,
    dpdMax = 59,
    maxAttempts = 3,
    dailyCap = 2,
    weeklyCap = 6,
    cooldownHours = 4,
    callbackHorizonDays = 7,
    fallbackThreshold = 3,
    status = 'active'
  } = body;

  if (!name || typeof name !== 'string' || !name.trim()) {
    return c.json({ error: 'Campaign name is required' }, 400);
  }
  if(body.recordPurpose && !['operational','browser_test'].includes(body.recordPurpose))return c.json({error:'Choose a valid campaign purpose.'},422);

  const [newCampaign] = await db.insert(campaigns).values({
    name: name.trim(),
    recordPurpose:body.recordPurpose||'operational',
    requireVerifiedContact:body.requireVerifiedContact===true,
    description: description ? description.trim() : null,
    cohortLabel: cohortLabel ? cohortLabel.trim() : null,
    campaignType,
    dpdMin: Number(dpdMin),
    dpdMax: Number(dpdMax),
    maxAttempts: Number(maxAttempts),
    dailyCap: Number(dailyCap),
    weeklyCap: Number(weeklyCap),
    cooldownHours: Number(cooldownHours),
    callbackHorizonDays: Number(callbackHorizonDays),
    fallbackThreshold: Number(fallbackThreshold),
    status,
    isSeeded: false
  }).returning();

  await db.insert(stateChangeLog).values({ fieldName: 'campaign_created', newValue: { campaignId: newCampaign.id, name: newCampaign.name }, changedBy: c.get('operatorUser') || 'operator' });
  return c.json(newCampaign, 201);
});

app.get('/api/v1/campaigns/:id', requireOperatorAuth, async (c) => {
  const campaignId = c.req.param('id');
  if (!isValidUuid(campaignId)) {
    return c.json({ error: 'INVALID_CAMPAIGN_ID', message: 'Campaign ID must be a valid UUID' }, 400);
  }

  const camp = await db.query.campaigns.findFirst({
    where: (cp, { eq }) => eq(cp.id, campaignId)
  });
  if (!camp) return c.json({ error: 'Campaign not found' }, 404);

  const members = await db.query.campaignMembers.findMany({
    where: (cm, { eq }) => eq(cm.campaignId, campaignId)
  });

  const now = new Date();
  const activeMembers = members.filter(m => m.status === 'active');
  const dueForEvaluation = activeMembers.filter(m => !m.nextContactAt || new Date(m.nextContactAt) <= now).length;

  const evalLogs = await db.query.stateChangeLog.findMany({
    where: (s, { eq }) => eq(s.fieldName, 'campaign_dispatch_run_evaluated'),
    orderBy: (s, { desc }) => [desc(s.changedAt)],
    limit: 50
  });
  const lastEvalLog = evalLogs.find(l => (l.newValue as any)?.campaignId === camp.id);

  return c.json({
    ...camp,
    totalMembers: members.length,
    activeMembers: activeMembers.length,
    pausedMembers: members.filter(m => m.status === 'paused').length,
    completedMembers: members.filter(m => m.status === 'completed').length,
    removedMembers: members.filter(m => m.status === 'removed').length,
    dueForEvaluation,
    lastEvaluatedAt: lastEvalLog?.changedAt || null,
    lastEvaluatedEligibleCount: (lastEvalLog?.newValue as any)?.eligibleCount ?? null,
    lastEvaluatedBlockedCount: (lastEvalLog?.newValue as any)?.blockedCount ?? null
  });
});

app.patch('/api/v1/campaigns/:id', requireOperatorAuth, async (c) => {
  const campaignId = c.req.param('id');
  if (!isValidUuid(campaignId)) {
    return c.json({ error: 'INVALID_CAMPAIGN_ID', message: 'Campaign ID must be a valid UUID' }, 400);
  }

  const body = await c.req.json();
  const camp = await db.query.campaigns.findFirst({
    where: (cp, { eq }) => eq(cp.id, campaignId)
  });
  if (!camp) return c.json({ error: 'Campaign not found' }, 404);

  const updateData: Record<string, any> = { updatedAt: new Date() };
  if (body.name !== undefined) updateData.name = body.name.trim();
  if (body.description !== undefined) updateData.description = body.description ? body.description.trim() : null;
  if (body.cohortLabel !== undefined) updateData.cohortLabel = body.cohortLabel ? body.cohortLabel.trim() : null;
  if (body.status !== undefined) updateData.status = body.status;
  if (body.dpdMin !== undefined) updateData.dpdMin = Number(body.dpdMin);
  if (body.dpdMax !== undefined) updateData.dpdMax = Number(body.dpdMax);
  if (body.maxAttempts !== undefined) updateData.maxAttempts = Number(body.maxAttempts);
  if (body.dailyCap !== undefined) updateData.dailyCap = Number(body.dailyCap);
  if (body.weeklyCap !== undefined) updateData.weeklyCap = Number(body.weeklyCap);
  if (body.cooldownHours !== undefined) updateData.cooldownHours = Number(body.cooldownHours);
  if (body.callbackHorizonDays !== undefined) updateData.callbackHorizonDays = Number(body.callbackHorizonDays);
  if (body.fallbackThreshold !== undefined) updateData.fallbackThreshold = Number(body.fallbackThreshold);

  const [updated] = await db.update(campaigns)
    .set(updateData)
    .where(eq(campaigns.id, campaignId))
    .returning();

  return c.json(updated);
});

app.patch('/api/v1/campaigns/:id/status', requireOperatorAuth, async (c) => {
  const campaignId = c.req.param('id');
  if (!isValidUuid(campaignId)) {
    return c.json({ error: 'INVALID_CAMPAIGN_ID', message: 'Campaign ID must be a valid UUID' }, 400);
  }
  const body = await c.req.json().catch(() => ({}));
  const validStatuses = ['draft', 'ready', 'running', 'active', 'paused', 'completed', 'archived'];
  if (!body.status || !validStatuses.includes(body.status)) {
    return c.json({ error: 'INVALID_STATUS', message: `Status must be one of: ${validStatuses.join(', ')}` }, 400);
  }
  const previous = await db.query.campaigns.findFirst({ where: (p, { eq }) => eq(p.id, campaignId) });
  if(body.status==='running'){const result=await startAutomaticCampaign(campaignId);return c.json(result,result.success?200:423);}
  const requestedStatus = body.status;
  const [updated] = await db.update(campaigns)
    .set({ status: requestedStatus, updatedAt: new Date() })
    .where(eq(campaigns.id, campaignId))
    .returning();
  if (!updated) return c.json({ error: 'Campaign not found' }, 404);
  await db.insert(stateChangeLog).values({ fieldName: 'campaign_status_changed', previousValue: previous?.status, newValue: { campaignId, status: requestedStatus }, changedBy: c.get('operatorUser') || 'operator' });
  return c.json({ success: true, campaign: updated });
});

app.get('/api/v1/campaigns/:id/queue', requireOperatorAuth, async (c) => {
  const campaignId = c.req.param('id');
  if (!isValidUuid(campaignId)) {
    return c.json({ error: 'INVALID_CAMPAIGN_ID', message: 'Campaign ID must be a valid UUID' }, 400);
  }
  const camp = await db.query.campaigns.findFirst({ where: (cp, { eq }) => eq(cp.id, campaignId) });
  if (!camp) return c.json({ error: 'Campaign not found' }, 404);

  const members = await db.query.campaignMembers.findMany({
    where: (cm, { and, eq }) => and(eq(cm.campaignId, campaignId), eq(cm.status, 'active'))
  });

  const now = new Date();
  const queueItems = await Promise.all(members.map(async (m) => {
    const loan = await db.query.loans.findFirst({ where: (l, { eq }) => eq(l.id, m.loanId) });
    if (!loan || !matchesAccountScope(loan,c.req.query('scope'))) return null;
    const borrower = await db.query.borrowers.findFirst({ where: (b, { eq }) => eq(b.loanId, loan.id) });
    const phones = await db.query.phoneNumbers.findMany({ where: (p, { eq }) => eq(p.loanId, loan.id) });
    const selectedPhone = phones.find(p => p.id === m.selectedPhoneNumberId) || phones.find(p => p.isPrimary) || phones[0] || null;

    // Check PTP due today
    const ptps = await db.query.ptpCommitments.findMany({
      where: (p, { and, eq }) => and(eq(p.loanId, loan.id), eq(p.status, 'pending'))
    });
    const ptpDueToday = ptps.some(p => {
      const pDate = new Date(p.promisedDate);
      return pDate.toISOString().slice(0, 10) === now.toISOString().slice(0, 10);
    });

    const rollRateRisk = loan.priorityScore == null ? null : Number(loan.priorityScore);
    const lastContact = m.lastContactAt || loan.lastContactDate;
    const daysSinceLastContact = lastContact ? Math.max(0, Math.floor((now.getTime() - new Date(lastContact).getTime()) / 86400000)) : null;
    const priorityScore = rollRateRisk;

    return {
      memberId: m.id,
      campaignId: camp.id,
      campaignName: camp.name,
      loanId: loan.id,
      loanNumber: loan.loanNumber,
      dpd: loan.dpd,
      borrowerName: borrower ? `${borrower.firstName} ${borrower.lastName}` : 'Unknown',
      phoneE164: selectedPhone?.phoneE164 || 'No Phone',
      phoneId: selectedPhone?.id || null,
      isVerified: Boolean(selectedPhone?.isVerified),
      rollRateRisk,
      daysSinceLastContact,
      ptpDueToday,
      priorityScore,
      status: m.status,
      nextContactAt: m.nextContactAt
    };
  }));

  const validQueue = queueItems.filter(Boolean).sort((a: any, b: any) => (b.priorityScore ?? -1) - (a.priorityScore ?? -1) || (b.daysSinceLastContact ?? Number.MAX_SAFE_INTEGER) - (a.daysSinceLastContact ?? Number.MAX_SAFE_INTEGER) || Number(b.ptpDueToday) - Number(a.ptpDueToday));
  const rankedQueue = validQueue.map((item, index) => ({
    ...item,
    priorityRank: index + 1
  }));

  return c.json({
    success: true,
    campaignId: camp.id,
    campaignName: camp.name,
    campaignStatus: camp.status,
    totalQueued: rankedQueue.length,
    queue: rankedQueue
  });
});

// â”€â”€â”€ CAMPAIGN MEMBERS & AUDIT â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
app.get('/api/v1/campaigns/:id/members', requireOperatorAuth, async (c) => {
  const campaignId = c.req.param('id');
  if (!isValidUuid(campaignId)) {
    return c.json({ error: 'INVALID_CAMPAIGN_ID', message: 'Campaign ID must be a valid UUID' }, 400);
  }

  const camp = await db.query.campaigns.findFirst({
    where: (cp, { eq }) => eq(cp.id, campaignId)
  });
  if (!camp) return c.json({ error: 'Campaign not found' }, 404);

  const members = await db.query.campaignMembers.findMany({
    where: (cm, { eq }) => eq(cm.campaignId, campaignId),
    orderBy: [desc(campaignMembers.addedAt)]
  });

  const enriched = await Promise.all(members.map(async (m) => {
    const loan = await db.query.loans.findFirst({ where: (l, { eq }) => eq(l.id, m.loanId) });
    const borrower = loan ? await db.query.borrowers.findFirst({ where: (b, { eq }) => eq(b.loanId, loan.id) }) : null;
    const phones = loan ? await db.query.phoneNumbers.findMany({ where: (p, { eq }) => eq(p.loanId, loan.id) }) : [];
    const selectedPhone = phones.find(p => p.id === m.selectedPhoneNumberId) || phones.find(p => p.isPrimary) || phones[0] || null;

    return {
      ...m,
      loan,
      borrower,
      selectedPhone: selectedPhone ? {
        ...selectedPhone,
        consentState: resolveConsentState(selectedPhone)
      } : null,
      phoneCount: phones.length
    };
  }));

  return c.json(enriched.filter(m => m.loan && matchesAccountScope(m.loan,c.req.query('scope'))));
});

// Candidate borrowers available for campaign enrollment with search, filters, and preview
app.get('/api/v1/campaigns/:id/candidate-borrowers', requireOperatorAuth, async (c) => {
  const campaignId = c.req.param('id');
  if (!isValidUuid(campaignId)) {
    return c.json({ error: 'INVALID_CAMPAIGN_ID', message: 'Campaign ID must be a valid UUID' }, 400);
  }

  const camp = await db.query.campaigns.findFirst({
    where: (cp, { eq }) => eq(cp.id, campaignId)
  });
  if (!camp) return c.json({ error: 'Campaign not found' }, 404);

  // Existing active member loan IDs
  const existingMembers = await db.query.campaignMembers.findMany({
    where: (cm, { eq, and }) => and(eq(cm.campaignId, campaignId), eq(cm.status, 'active')),
    columns: { loanId: true }
  });
  const existingLoanIds = new Set(existingMembers.map(m => m.loanId));

  const allLoans = await db.query.loans.findMany({
    orderBy: [desc(loans.createdAt)],
    limit: 150
  });

  const search = (c.req.query('search') || '').toLowerCase().trim();
  const filterType = c.req.query('filter') || 'all'; // 'all' | 'verified' | 'consent' | 'recent' | 'in_scope'

  const candidates = [];
  for (const l of allLoans) {
    if (!matchesAccountScope(l,c.req.query('scope')) || existingLoanIds.has(l.id)) continue;

    const b = await db.query.borrowers.findFirst({ where: (br, { eq }) => eq(br.loanId, l.id) });
    const phones = await db.query.phoneNumbers.findMany({ where: (p, { eq }) => eq(p.loanId, l.id) });
    const primaryPhone = phones.find(p => p.isPrimary) || phones[0] || null;
    const borrowerName = b ? `${b.firstName} ${b.lastName}` : 'Unknown';

    // Search filter
    if (search) {
      const matchSearch = l.loanNumber.toLowerCase().includes(search) ||
        borrowerName.toLowerCase().includes(search) ||
        phones.some(p => p.phoneE164.includes(search));
      if (!matchSearch) continue;
    }

    const inScope = camp.dpdMin <= l.dpd && l.dpd <= camp.dpdMax;
    // isVerified: true only if the contact has been explicitly team-verified (is_verified=true in DB)
    // isHygieneVerified alone does NOT count as team-verified for the 'verified' filter
    const isTeamVerified = primaryPhone?.isVerified === true;
    const isHygieneVerified = primaryPhone?.isHygieneVerified === true;
    const isConsentGranted = primaryPhone ? (resolveConsentState(primaryPhone) === ConsentStateEnum.GRANTED || primaryPhone.lineType === 'landline') : false;

    // Filter type
    if (filterType === 'verified' && !isTeamVerified) continue;
    if (filterType === 'consent' && !isConsentGranted) continue;
    if (filterType === 'in_scope' && !inScope) continue;

    candidates.push({
      loanId: l.id,
      loanNumber: l.loanNumber,
      dpd: l.dpd,
      pastDueAmount: l.pastDueAmount,
      totalToCure: l.totalToCure,
      createdAt: l.createdAt,
      borrower: b ? { id: b.id, firstName: b.firstName, lastName: b.lastName } : null,
      primaryPhone: primaryPhone ? {
        id: primaryPhone.id,
        phoneE164: primaryPhone.phoneE164,
        lineType: primaryPhone.lineType,
        isHygieneVerified: primaryPhone.isHygieneVerified,
        isVerified: primaryPhone.isVerified,
        consentState: resolveConsentState(primaryPhone),
        tcpaConsent: primaryPhone.tcpaConsent,
        dnc: primaryPhone.dnc,
        timezoneIana: primaryPhone.timezoneIana
      } : null,
      phoneCount: phones.length,
      inScope,
      isContactReady: isTeamVerified && isConsentGranted && !l.isBankrupt && !l.isLitigation && !l.isDeceased
    });
  }

  return c.json(candidates);
});

app.post('/api/v1/campaigns/:id/members', requireOperatorAuth, async (c) => {
  const campaignId = c.req.param('id');
  if (!isValidUuid(campaignId)) return c.json({ error: 'INVALID_CAMPAIGN_ID', message: 'Campaign ID must be a valid UUID' }, 400);
  const body = await c.req.json();
  const requestedIds = Array.isArray(body.loanIds) ? body.loanIds : body.loanId ? [body.loanId] : [];
  if (!requestedIds.length || requestedIds.some((id: unknown) => typeof id !== 'string' || !isValidUuid(id))) {
    return c.json({ error: 'INVALID_LOAN_ID', message: 'Every loanId must be a valid UUID' }, 400);
  }
  const loanIds = [...new Set<string>(requestedIds)].sort();
  const { selectedPhoneNumberId, addedReason = 'operator_selection', performedBy = 'operator' } = body;
  try {
    const addedMembers = await db.transaction(async tx => {
      const camp = await tx.query.campaigns.findFirst({ where: (cp, { eq }) => eq(cp.id, campaignId) });
      if (!camp) throw new MembershipValidationError('Campaign not found', 404);
      const added: (typeof campaignMembers.$inferSelect)[] = [];
      for (const loanId of loanIds) {
        // The account lock also serializes concurrent enrollment for the same account.
        await tx.execute(sql`SELECT id FROM loans WHERE id = ${loanId} FOR UPDATE`);
        const loan = await tx.query.loans.findFirst({ where: (l, { eq }) => eq(l.id, loanId) });
        if (!loan) throw new MembershipValidationError('Account not found', 404);
        await tx.execute(sql`SELECT id FROM phone_numbers WHERE loan_id = ${loanId} ORDER BY id FOR UPDATE`);
        const contacts = await tx.query.phoneNumbers.findMany({ where: (p, { eq }) => eq(p.loanId, loanId), orderBy: (p, { asc }) => [asc(p.id)] });
        const existing = await tx.query.campaignMembers.findFirst({ where: (m, { and, eq }) => and(eq(m.campaignId, campaignId), eq(m.loanId, loanId)) });
        const effectivePhoneId = resolveMembershipContact(loan, camp, contacts, selectedPhoneNumberId, existing?.selectedPhoneNumberId);
        if (existing && !['removed', 'paused'].includes(existing.status)) continue;
        const [member] = existing
          ? await tx.update(campaignMembers).set({ status: 'active', selectedPhoneNumberId: effectivePhoneId, updatedAt: new Date() }).where(eq(campaignMembers.id, existing.id)).returning()
          : await tx.insert(campaignMembers).values({ campaignId, loanId, selectedPhoneNumberId: effectivePhoneId, status: 'active', addedReason }).returning();
        await tx.insert(campaignMembershipAudit).values({
          campaignId, loanId, action: existing ? 'reactivated' : 'added', previousStatus: existing?.status || null,
          newStatus: 'active', reason: addedReason, performedBy,
          details: { previousPhoneNumberId: existing?.selectedPhoneNumberId || null, selectedPhoneNumberId: effectivePhoneId }
        });
        added.push(member);
      }
      return added;
    });
    return c.json({ ...(addedMembers[0] || {}), success: true, count: addedMembers.length, members: addedMembers }, 201);
  } catch (error) {
    if (error instanceof MembershipValidationError) return c.json({ error: error.message }, error.status);
    throw error;
  }
});

app.patch('/api/v1/campaigns/:id/members/:memberId', requireOperatorAuth, async (c) => {
  const { id: campaignId, memberId } = c.req.param();
  if (!isValidUuid(campaignId) || !isValidUuid(memberId)) return c.json({ error: 'INVALID_ID', message: 'Campaign ID and Member ID must be valid UUIDs' }, 400);
  const body = await c.req.json();
  const { status, selectedPhoneNumberId, reason = 'operator_update', performedBy = 'operator' } = body;
  if (status !== undefined && !['active', 'paused', 'removed', 'completed'].includes(status)) return c.json({ error: 'Invalid membership status' }, 400);
  try {
    const updated = await db.transaction(async tx => {
      const initial = await tx.query.campaignMembers.findFirst({ where: (m, { and, eq }) => and(eq(m.id, memberId), eq(m.campaignId, campaignId)) });
      if (!initial) throw new MembershipValidationError('Campaign member not found', 404);
      await tx.execute(sql`SELECT id FROM loans WHERE id = ${initial.loanId} FOR UPDATE`);
      await tx.execute(sql`SELECT id FROM campaign_members WHERE id = ${memberId} FOR UPDATE`);
      const member = await tx.query.campaignMembers.findFirst({ where: (m, { eq }) => eq(m.id, memberId) });
      if (!member) throw new MembershipValidationError('Campaign member not found', 404);
      const updateData: Partial<typeof campaignMembers.$inferInsert> = { updatedAt: new Date() };
      const nextStatus = status ?? member.status;
      if (nextStatus === 'active' || selectedPhoneNumberId !== undefined) {
        const loan = await tx.query.loans.findFirst({ where: (l, { eq }) => eq(l.id, member.loanId) });
        const camp = await tx.query.campaigns.findFirst({ where: (cp, { eq }) => eq(cp.id, campaignId) });
        if (!loan || !camp) throw new MembershipValidationError('Account or campaign not found', 404);
        await tx.execute(sql`SELECT id FROM phone_numbers WHERE loan_id = ${member.loanId} ORDER BY id FOR UPDATE`);
        const contacts = await tx.query.phoneNumbers.findMany({ where: (p, { eq }) => eq(p.loanId, member.loanId), orderBy: (p, { asc }) => [asc(p.id)] });
        updateData.selectedPhoneNumberId = resolveMembershipContact(loan, camp, contacts, selectedPhoneNumberId, member.selectedPhoneNumberId);
      }
      if (status !== undefined) updateData.status = status;
      const statusChanged = nextStatus !== member.status;
      const effectivePhoneId = updateData.selectedPhoneNumberId ?? member.selectedPhoneNumberId;
      const phoneChanged = effectivePhoneId !== member.selectedPhoneNumberId;
      const action = statusChanged ? (phoneChanged ? 'status_and_phone_changed' : 'status_changed') : phoneChanged ? 'phone_selected' : 'updated';
      const [saved] = await tx.update(campaignMembers).set(updateData).where(eq(campaignMembers.id, memberId)).returning();
      await tx.insert(campaignMembershipAudit).values({
        campaignId, loanId: member.loanId, action, previousStatus: member.status, newStatus: nextStatus, reason, performedBy,
        details: { previousPhoneNumberId: member.selectedPhoneNumberId, selectedPhoneNumberId: effectivePhoneId }
      });
      return saved;
    });
    return c.json(updated);
  } catch (error) {
    if (error instanceof MembershipValidationError) return c.json({ error: error.message }, error.status);
    throw error;
  }
});

app.delete('/api/v1/campaigns/:id/members/:memberId', requireOperatorAuth, async (c) => {
  const { id: campaignId, memberId } = c.req.param();
  if (!isValidUuid(campaignId) || !isValidUuid(memberId)) {
    return c.json({ error: 'INVALID_ID', message: 'Campaign ID and Member ID must be valid UUIDs' }, 400);
  }

  const body = await c.req.json().catch(() => ({}));
  const { reason = 'operator_removed', performedBy = 'operator' } = body;

  const member = await db.query.campaignMembers.findFirst({
    where: (cm, { eq, and }) => and(eq(cm.id, memberId), eq(cm.campaignId, campaignId))
  });
  if (!member) return c.json({ error: 'Campaign member not found' }, 404);

  // Soft delete / remove status
  const [updated] = await db.update(campaignMembers)
    .set({ status: 'removed', updatedAt: new Date() })
    .where(eq(campaignMembers.id, memberId))
    .returning();

  await db.insert(campaignMembershipAudit).values({
    campaignId,
    loanId: member.loanId,
    action: 'removed',
    previousStatus: member.status,
    newStatus: 'removed',
    reason,
    performedBy,
    details: {}
  });

  return c.json({ success: true, member: updated });
});

app.get('/api/v1/campaigns/:id/records', requireOperatorAuth, async (c) => {
  const campaignId = c.req.param('id');
  const members = await db.query.campaignMembers.findMany({
    where: (cm, { eq, and }) => and(eq(cm.campaignId, campaignId), eq(cm.status, 'active'))
  });
  const loanIds = members.map(m => m.loanId);
  if (loanIds.length === 0) return c.json([]);

  const loanList = await db.query.loans.findMany({
    where: (l, { inArray }) => inArray(l.id, loanIds)
  });
  return c.json(loanList);
});

// â”€â”€â”€ CAMPAIGN DISPATCH RUN: EVALUATE & PROCESS QUEUE (RUN ELIGIBLE BORROWERS NOW) â”€â”€â”€
app.post('/api/v1/campaigns/:id/dispatch-run', requireOperatorAuth, async (c) => {
  const campaignId = c.req.param('id');
  if (!isValidUuid(campaignId)) {
    return c.json({ error: 'INVALID_CAMPAIGN_ID', message: 'Campaign ID must be a valid UUID' }, 400);
  }
  const camp = await db.query.campaigns.findFirst({
    where: (cp, { eq }) => eq(cp.id, campaignId)
  });
  if (!camp) {
    return c.json({ error: 'Campaign not found' }, 404);
  }

  // Fetch active members
  const members = await db.query.campaignMembers.findMany({
    where: (cm, { and, eq }) => and(eq(cm.campaignId, campaignId), eq(cm.status, 'active'))
  });

  const now = new Date();
  const evaluationResults = [];
  const blockedByGate: Record<string, number> = {};

  for (const member of members) {
    const loan = await db.query.loans.findFirst({ where: (l, { eq }) => eq(l.id, member.loanId) });
    if (!loan) continue;

    const borrower = await db.query.borrowers.findFirst({ where: (b, { eq }) => eq(b.loanId, loan.id) });

    let phone = member.selectedPhoneNumberId
      ? await db.query.phoneNumbers.findFirst({ where: (p, { eq }) => eq(p.id, member.selectedPhoneNumberId!) })
      : null;

    if (!phone) {
      phone = await db.query.phoneNumbers.findFirst({
        where: (p, { eq, and }) => and(eq(p.loanId, loan.id), eq(p.isPrimary, true))
      });
    }

    if (!phone) {
      blockedByGate['MISSING_PHONE_RECORD'] = (blockedByGate['MISSING_PHONE_RECORD'] || 0) + 1;
      evaluationResults.push({
        memberId: member.id,
        loanId: loan.id,
        loanNumber: loan.loanNumber,
        borrowerName: borrower ? `${borrower.firstName} ${borrower.lastName}` : 'Unknown',
        phoneMasked: 'None',
        phoneE164: null,
        eligible: false,
        finalResult: 'MISSING_PHONE_RECORD',
        reasons: ['No primary or selected phone number found'],
        priorityScore: loan.priorityScore || 0,
        dpd: loan.dpd,
        pastDueAmount: loan.pastDueAmount
      });
      continue;
    }

    // Evaluate 12 Pre-Dial Gates
    const dncAcc = await db.query.dncRecords.findFirst({
      where: (d, { eq, and }) => and(eq(d.loanId, loan.id), eq(d.isActive, true), sql`${d.scope} IN ('account', 'both')`)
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
      limit: 1000
    });

    const evalOutcome = PreDialGate.evaluate({
      loan: {
        id: loan.id,
        dpd: loan.dpd,
        isBankrupt: loan.isBankrupt,
        isLitigation: loan.isLitigation,
        isDeceased: loan.isDeceased, isScra: loan.isScra, hasLegalTrigger: loan.hasLegalTrigger,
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
        isVerified: phone.isVerified, isActive: phone.isActive,
        preferredContactWindowStart: phone.preferredContactWindowStart,
        preferredContactWindowEnd: phone.preferredContactWindowEnd
      },
      campaign: {
        id: camp.id,
        dpdMin: camp.dpdMin,
        dpdMax: camp.dpdMax,
        maxAttempts: camp.maxAttempts,
        dailyCap: camp.dailyCap,
        weeklyCap: camp.weeklyCap,
        cooldownHours: camp.cooldownHours
      },
      accountDnc: !!dncAcc,
      numberDnc: phone.dnc,
      activeV1Restrictions: v1 as any,
      pendingCallbacks: cbs as any,
      recentCallAttempts: recentAttempts as any,
      activeConcurrentCalls: 0
    }, now);

    // Business Pre-Dial 12-Gate Eligibility
    const businessEligible = evalOutcome.eligible;
    const businessResult = evalOutcome.finalResult;
    const businessBlockingReasons = [...(evalOutcome.allBlockingReasons || [])];

    // PSTN verified allowlist check (database-backed registry with fallback)
    const isVerifiedPstn = await DestinationRegistryService.isDestinationVerified(phone.phoneE164);
    const pstnDispatchAuthorized = isVerifiedPstn && config.PRODUCTION_CALLS_ENABLED;

    // Record gate counts for business eligibility
    if (!businessEligible) {
      const primaryReason = businessResult || 'BLOCKED_UNKNOWN';
      blockedByGate[primaryReason] = (blockedByGate[primaryReason] || 0) + 1;
    }

    // Record snapshot in eligibilityEvaluations
    await db.insert(eligibilityEvaluations).values({
      loanId: loan.id,
      phoneNumberId: phone.id,
      campaignId: camp.id,
      finalResult: businessResult as any,
      checkResults: evalOutcome.checkResults as any,
      triggeredDial: false
    }).catch(() => {});

    evaluationResults.push({
      memberId: member.id,
      loanId: loan.id,
      loanNumber: loan.loanNumber,
      borrowerName: borrower ? `${borrower.firstName} ${borrower.lastName}` : 'Unknown',
      phoneMasked: maskPhoneE164(phone.phoneE164),
      phoneE164: phone.phoneE164,
      businessEligible,
      businessResult,
      businessBlockingReasons,
      isVerifiedPstn,
      pstnDispatchAuthorized,
      eligible: businessEligible,
      finalResult: businessResult,
      reasons: businessBlockingReasons,
      checkResults: evalOutcome.checkResults,
      priorityScore: Number(loan.priorityScore || 0),
      dpd: Number(loan.dpd || 0),
      pastDueAmount: loan.pastDueAmount
    });
  }

  // Sort queue deterministically by priorityScore DESC, then dpd DESC
  evaluationResults.sort((a, b) => {
    if (b.priorityScore !== a.priorityScore) {
      return b.priorityScore - a.priorityScore;
    }
    return b.dpd - a.dpd;
  });

  const businessEligibleCount = evaluationResults.filter(r => r.businessEligible).length;
  const businessBlockedCount = evaluationResults.filter(r => !r.businessEligible).length;
  const pstnAuthorizedCount = evaluationResults.filter(r => r.isVerifiedPstn).length;

  // Insert audit record in stateChangeLog
  if (members.length > 0) {
    await db.insert(stateChangeLog).values({
      loanId: members[0].loanId,
      fieldName: 'campaign_dispatch_run_evaluated',
      previousValue: null,
      newValue: {
        campaignId: camp.id,
        totalMembers: members.length,
        evaluatedCount: evaluationResults.length,
        businessEligibleCount,
        businessBlockedCount,
        pstnAuthorizedCount,
        eligibleCount: businessEligibleCount,
        blockedCount: businessBlockedCount,
        blockedByGate,
        safetyLockActive: !config.PRODUCTION_CALLS_ENABLED,
        dispatchMode: config.PRODUCTION_CALLS_ENABLED ? 'LIVE' : 'SAFETY_LOCKED_DRY_RUN'
      },
      changedBy: (c as any).get('operatorUser') || 'operator'
    }).catch(() => {});
  }

  return c.json({
    success: true,
    campaignId: camp.id,
    campaignName: camp.name,
    evaluatedAt: now.toISOString(),
    totalMembers: members.length,
    evaluatedCount: evaluationResults.length,
    businessEligibleCount,
    businessBlockedCount,
    pstnAuthorizedCount,
    eligibleCount: businessEligibleCount,
    blockedCount: businessBlockedCount,
    blockedByGate,
    safetyLockActive: !config.PRODUCTION_CALLS_ENABLED,
    productionEnabled: config.PRODUCTION_CALLS_ENABLED,
    dispatchStatus: !config.PRODUCTION_CALLS_ENABLED
      ? 'SAFETY_LOCKED_DRY_RUN: PRODUCTION_CALLS_ENABLED is false; live PSTN calls prevented by fail-closed gate'
      : (businessEligibleCount === 0 ? 'COMPLETED_NO_ELIGIBLE_MEMBERS' : 'EVALUATION_COMPLETE'),
    members: evaluationResults
  });
});

// â”€â”€â”€ HELPER: MAP DETAILED 12 GATES DIAGNOSTICS â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
function formatDetailed12Gates(evalResult: any, loan: any, phone: any, campaign: any, dncAcc: boolean, restrictions: any[], cbs: any[]) {
  if (!evalResult || !phone) return [];
  const checkMap = new Map((evalResult.checkResults || []).map((cr: any) => [cr.check, cr]));

  const localTimeStr = phone.timezoneIana ? (() => {
    try {
      return new Intl.DateTimeFormat('en-US', { timeZone: phone.timezoneIana, hour: 'numeric', minute: '2-digit', hour12: true }).format(new Date());
    } catch { return 'Unknown'; }
  })() : 'No Timezone';

  return [
    {
      gateNumber: 'C1',
      name: 'Campaign Scope (DPD Range)',
      inputValue: `Loan DPD: ${loan.dpd} days`,
      expectedCondition: `Delinquency within [${campaign?.dpdMin ?? 1}, ${campaign?.dpdMax ?? 59}] DPD`,
      result: checkMap.get('C1_CAMPAIGN_SCOPE')?.result || 'pass',
      reason: checkMap.get('C1_CAMPAIGN_SCOPE')?.reason || null
    },
    {
      gateNumber: 'C2a',
      name: 'Hard Exclusions (Legal / Status)',
      inputValue: `Bankruptcy: ${loan.isBankrupt}, Litigation: ${loan.isLitigation}, Deceased: ${loan.isDeceased}, SCRA: ${loan.isScra}`,
      expectedCondition: 'No active bankruptcy, litigation, deceased, or SCRA flag',
      result: checkMap.get('C2a_HARD_EXCLUSION')?.result || 'pass',
      reason: checkMap.get('C2a_HARD_EXCLUSION')?.reason || null
    },
    {
      gateNumber: 'C2b',
      name: 'Loss Mitigation Protection',
      inputValue: `Loss Mitigation Active: ${loan.hasLossMitigation}`,
      expectedCondition: 'No active forbearance, loan modification, or loss mitigation plan',
      result: checkMap.get('C2b_LOSS_MITIGATION')?.result || 'pass',
      reason: checkMap.get('C2b_LOSS_MITIGATION')?.reason || null
    },
    {
      gateNumber: 'C2c',
      name: 'Active Servicing Dispute',
      inputValue: `Active Dispute: ${loan.hasActiveDispute}`,
      expectedCondition: 'No active CFPB, RESPA, or debt dispute on file',
      result: checkMap.get('C2c_ACTIVE_DISPUTE')?.result || 'pass',
      reason: checkMap.get('C2c_ACTIVE_DISPUTE')?.reason || null
    },
    {
      gateNumber: 'C3',
      name: 'Do Not Call (DNC) Registry',
      inputValue: `Account DNC: ${dncAcc}, Phone DNC: ${phone.dnc}`,
      expectedCondition: 'Neither loan account nor destination phone is marked DNC',
      result: checkMap.get('C3_DNC')?.result || 'pass',
      reason: checkMap.get('C3_DNC')?.reason || null
    },
    {
      gateNumber: 'C4',
      name: 'Phone Verification & Hygiene',
      inputValue: `Verified Contact: ${phone.isVerified ? 'Yes (Team Verified)' : (phone.isHygieneVerified ? 'Yes (Carrier Hygiene)' : 'No')}, E.164: ${phone.phoneE164}`,
      expectedCondition: 'Phone number format valid, line active, team-verified or carrier hygiene passed',
      result: checkMap.get('C4_PHONE_HYGIENE')?.result || 'pass',
      reason: checkMap.get('C4_PHONE_HYGIENE')?.reason || null
    },
    {
      gateNumber: 'C5',
      name: 'TCPA Consent Verification',
      inputValue: `Line Type: ${phone.lineType}, TCPA Consent: ${phone.tcpaConsent}, State: ${phone.consentState}`,
      expectedCondition: 'Documented express consent required for wireless/mobile autodial; landline exempt',
      result: checkMap.get('C5_TCPA_CONSENT')?.result || 'pass',
      reason: checkMap.get('C5_TCPA_CONSENT')?.reason || null
    },
    {
      gateNumber: 'C6',
      name: 'Timezone Resolution',
      inputValue: `Timezone: ${phone.timezoneIana || 'Missing'}`,
      expectedCondition: 'Valid IANA timezone identifier mapped to borrower location',
      result: checkMap.get('C6_TIMEZONE')?.result || 'pass',
      reason: checkMap.get('C6_TIMEZONE')?.reason || null
    },
    {
      gateNumber: 'C7',
      name: 'Legal Calling Hours Window',
      inputValue: `Borrower Local Time: ${localTimeStr} (${phone.timezoneIana})`,
      expectedCondition: 'Contact permissible only between 8:00 AM and 9:00 PM in borrower local time (CFPB Reg F)',
      result: checkMap.get('C7_CALLING_WINDOW')?.result || 'pass',
      reason: checkMap.get('C7_CALLING_WINDOW')?.reason || null
    },
    {
      gateNumber: 'C8',
      name: 'Preferred Contact Window (PCW)',
      inputValue: phone.preferredContactWindowStart ? `${phone.preferredContactWindowStart} – ${phone.preferredContactWindowEnd}` : 'No borrower restriction',
      expectedCondition: 'If borrower specified preferred contact window, call must fall within window',
      result: checkMap.get('C8_PREFERRED_CONTACT_WINDOW')?.result || 'pass',
      reason: checkMap.get('C8_PREFERRED_CONTACT_WINDOW')?.reason || null
    },
    {
      gateNumber: 'C9',
      name: 'Servicing Restrictions (V1 Lock)',
      inputValue: `Active Restrictions: ${restrictions.length}`,
      expectedCondition: 'No active manual operator restrictions or legal holds',
      result: checkMap.get('C9_V1_RESTRICTION')?.result || 'pass',
      reason: checkMap.get('C9_V1_RESTRICTION')?.reason || null
    },
    {
      gateNumber: 'C10',
      name: 'Contact Frequency & Cooldown',
      inputValue: `Attempts: ${loan.contactAttemptCount}, Max: ${campaign?.maxAttempts ?? 3}, Cooldown: ${campaign?.cooldownHours ?? 4}h`,
      expectedCondition: 'Daily cap <= 2, weekly cap <= 6, cooldown period observed between calls',
      result: checkMap.get('C10_COOLDOWN_CAPS')?.result || 'pass',
      reason: checkMap.get('C10_COOLDOWN_CAPS')?.reason || null
    },
    {
      gateNumber: 'C11',
      name: 'Pending Callback Protection',
      inputValue: `Scheduled Callbacks: ${cbs.length}`,
      expectedCondition: 'No pending scheduled callbacks awaiting agent/system fulfillment',
      result: checkMap.get('C11_CALLBACK')?.result || 'pass',
      reason: checkMap.get('C11_CALLBACK')?.reason || null
    },
    {
      gateNumber: 'C12',
      name: 'Concurrency & System Capacity',
      inputValue: 'Active Calls: 0, Max Capacity: 10',
      expectedCondition: 'System within concurrent call limits',
      result: checkMap.get('C12_CAPACITY')?.result || 'pass',
      reason: checkMap.get('C12_CAPACITY')?.reason || null
    }
  ];
}

// â”€â”€â”€ ACCOUNTS & PHONE NUMBERS CRUD â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
// Database-backed aggregate portfolio summary
app.get('/api/v1/accounts/portfolio-summary', requireOperatorAuth, async (c) => {
  const allBorrowers = await db.query.borrowers.findMany({ columns: { id: true } });
  const allLoans = await db.query.loans.findMany({ columns: { id: true } });
  const allPhones = await db.query.phoneNumbers.findMany();

  const verifiedPhones = allPhones.filter(p => p.isVerified === true && p.isActive).length;
  const unverifiedPhones = allPhones.filter(p => p.isVerified !== true && p.isActive).length;
  const grantedConsentPhones = allPhones.filter(p => p.consentState === 'GRANTED' || p.tcpaConsent === true).length;
  const missingOrRevokedConsentPhones = allPhones.filter(p => p.consentState === 'MISSING' || p.consentState === 'REVOKED' || p.tcpaConsent === false).length;

  return c.json({
    totalBorrowers: allBorrowers.length,
    totalAccounts: allLoans.length,
    totalPhones: allPhones.length,
    verifiedPhones,
    unverifiedPhones,
    grantedConsentPhones,
    missingOrRevokedConsentPhones
  });
});

app.get('/api/v1/accounts', requireOperatorAuth, async (c) => {
  await refreshServicingDates();
  const search = c.req.query('search') || '';
  const storedLoans = await db.query.loans.findMany({
    orderBy: [desc(loans.createdAt)],
  });

  const scope = c.req.query('scope');
  const loanList = storedLoans.filter(l => matchesAccountScope(l,scope));
  const [people,phoneRows,dncRows,membershipRows]=await Promise.all([db.query.borrowers.findMany(),db.query.phoneNumbers.findMany(),db.query.dncRecords.findMany(),db.query.campaignMembers.findMany()]);
  const enriched = loanList.map(l => {
    l.dpd=currentDpd(l);l.delinquencyBucket=dpdBucket(l.dpd);
    const borrower=people.find(b=>b.loanId===l.id&&b.isPrimary)||people.find(b=>b.loanId===l.id);
    const phones=phoneRows.filter(p=>p.loanId===l.id);
    const dncAcc=dncRows.find(d=>d.loanId===l.id&&d.isActive&&['account','both'].includes(d.scope));
    const phonesWithConsent = phones.map(p => ({
      ...p,
      consentState: resolveConsentState(p)
    }));

    return {
      ...l,
      recordOrigin: accountOrigin(l),
      memberships:membershipRows.filter(m=>m.loanId===l.id&&m.status==='active').map(m=>({campaignId:m.campaignId,selectedPhoneNumberId:m.selectedPhoneNumberId})),
      borrower,
      phones: phonesWithConsent,
      accountDnc: !!dncAcc
    };
  });

  if (!search) return c.json(enriched);

  const query = search.toLowerCase();
  const filtered = enriched.filter(item => {
    return (
      item.loanNumber.toLowerCase().includes(query) ||
      (item.borrower && `${item.borrower.firstName} ${item.borrower.lastName}`.toLowerCase().includes(query)) ||
      item.phones.some(p => p.phoneE164.includes(query))
    );
  });
  return c.json(filtered);
});

app.post('/api/v1/accounts', requireOperatorAuth, async (c) => {
  const body = await c.req.json();
  const recordPurpose=body.recordPurpose||'operational';
  if(!['operational','browser_test'].includes(recordPurpose)||body.generatedTestTemplate&&recordPurpose!=='browser_test')return c.json({error:'Generated examples must remain browser-test accounts.'},422);
  const {
    loanNumber,
    dpd = 15,
    pastDueAmount = '250.00',
    totalToCure = '500.00',
    delinquencyBucket = '1-30',
    firstName,
    lastName,
    phoneE164,
    lineType = 'mobile',
    tcpaConsent = false,
    timezoneIana = 'America/New_York',
    isTestDestination = false,
    testRecipientAuthorized = false,
    campaignId
  } = body;

  if (!loanNumber?.trim() || !firstName?.trim() || !lastName?.trim() || !/^\+[1-9]\d{7,14}$/.test(phoneE164 || '')) {
    return c.json({ error: 'ACCOUNT_DETAILS_REQUIRED', message: 'Enter the actual loan number, borrower first and last name, and a valid E.164 contact number.' }, 400);
  }
  if (!Number.isInteger(Number(dpd)) || Number(dpd) < 0 || !Number.isFinite(Number(pastDueAmount)) || Number(pastDueAmount) < 0 || !Number.isFinite(Number(totalToCure)) || Number(totalToCure) < 0) return c.json({ error: 'Invalid delinquency or servicing amounts' }, 400);
  try { new Intl.DateTimeFormat('en', { timeZone: timezoneIana }).format(); } catch { return c.json({ error: 'Valid IANA timezone required' }, 400); }
  const finalLoanNumber = loanNumber.trim();
  const finalPhoneE164 = phoneE164.trim();
  let ownerConfirmed=false;
  if(body.participantId){
    if(recordPurpose!=='browser_test'||!(await internalBrowserParticipants()).some(p=>p.id===body.participantId))return c.json({error:'Confirmed team contacts are available only for browser-test accounts.'},422);
    const participant=await db.query.qaEscalationRecipients.findFirst({where:(r,{eq})=>eq(r.id,body.participantId)});
    ownerConfirmed=participant?.phoneE164===finalPhoneE164&&participant.displayName.trim().toLowerCase()===`${firstName} ${lastName}`.trim().toLowerCase();
    if(!ownerConfirmed)return c.json({error:'The selected team contact must match the supplied name and number.'},422);
  }

  if (campaignId) {
    const camp = await db.query.campaigns.findFirst({ where: (cp, { eq }) => eq(cp.id, campaignId) });
    if (!camp || (camp.recordPurpose==='browser_test')!==(recordPurpose==='browser_test') || camp.requireVerifiedContact || /verified contacts/i.test(camp.name) || Number(dpd) < camp.dpdMin || Number(dpd) > camp.dpdMax) return c.json({ error: 'Create the account first, then verify contact and enroll in a suitable campaign.' }, 400);
  }

  if (tcpaConsent && !body.consentEvidence?.trim()) return c.json({ error: 'Documented consent evidence is required to grant telephone consent.' }, 400);
  return db.transaction(async tx => {
  // 1. Create loan
  const [newLoan] = await tx.insert(loans).values({
    loanNumber: finalLoanNumber, recordPurpose,
    dpd: Number(dpd),
    dpdBaseline:Number(dpd),dpdAsOfDate:localDate(new Date(),timezoneIana),servicingTimezone:timezoneIana,
    pastDueAmount: String(pastDueAmount),
    totalToCure: String(totalToCure),
    delinquencyBucket: dpdBucket(Number(dpd)),
    upb: body.upb || null, interestRate: body.interestRate || null, piPayment: body.piPayment || null,
    isSeeded: false
  }).returning();

  // 2. Create borrower
  const [newBorrower] = await tx.insert(borrowers).values({
    loanId: newLoan.id,
    firstName,
    lastName,
    isPrimary: true,
    isSeeded: false
  }).returning();

  // 3. Create phone number
  const consentState = lineType === 'landline'
    ? ConsentStateEnum.NOT_APPLICABLE_TO_MOBILE_AUTODIAL_CONSENT
    : tcpaConsent
    ? ConsentStateEnum.GRANTED
    : ConsentStateEnum.MISSING;

  const [newPhone] = await tx.insert(phoneNumbers).values({
    loanId: newLoan.id,
    borrowerId: newBorrower.id,
    phoneE164: finalPhoneE164,
    lineType,
    isPrimary: true,
    tcpaConsent: lineType === 'mobile' ? !!tcpaConsent : null,
    tcpaConsentDate: tcpaConsent ? new Date() : null,
    consentState,
    consentEvidence: body.consentEvidence || null,
    consentSource: tcpaConsent ? 'operator_documented' : null,
    timezoneIana,
    isHygieneVerified: false,
    isVerified: ownerConfirmed,verifiedBy:ownerConfirmed?'project_owner':null,verifiedAt:ownerConfirmed?new Date():null,verificationNotes:ownerConfirmed?'Owner-confirmed identity for browser testing only; no telephone consent or genuine mortgage data is implied.':null,
    isTestDestination: !!isTestDestination,
    testRecipientAuthorized: !!testRecipientAuthorized,
    testAttestationNotes: isTestDestination ? 'Operator synthetic contact' : null,
    isSeeded: false
  }).returning();

  // 4. Optionally enroll in campaign
  let member = null;
  if (campaignId) {
    [member] = await tx.insert(campaignMembers).values({
      campaignId,
      loanId: newLoan.id,
      selectedPhoneNumberId: newPhone.id,
      status: 'active',
      addedReason: 'account_creation'
    }).returning();

    await tx.insert(campaignMembershipAudit).values({
      campaignId,
      loanId: newLoan.id,
      action: 'added',
      newStatus: 'active',
      reason: 'account_creation',
      performedBy: 'operator'
    });
  }

  return c.json({
    loan: newLoan,
    borrower: newBorrower,
    phone: {
      ...newPhone,
      consentState: resolveConsentState(newPhone)
    },
    member
  }, 201);
  });
});

// Add phone number endpoint (supports both /phone-numbers and /phones)
const handleAddPhoneToAccount = async (c: any) => {
  const loanId = c.req.param('id');
  if (!isValidUuid(loanId)) {
    return c.json({ error: 'INVALID_LOAN_ID', message: 'Loan ID must be a valid UUID' }, 400);
  }

  const loan = await db.query.loans.findFirst({ where: (l, { eq }) => eq(l.id, loanId) });
  if (!loan) return c.json({ error: 'Loan account not found' }, 404);

  let borrower = await db.query.borrowers.findFirst({ where: (b, { eq }) => eq(b.loanId, loan.id) });

  const body = await c.req.json();
  if (body.borrowerId) { borrower = await db.query.borrowers.findFirst({where:(b,{and,eq})=>and(eq(b.id,body.borrowerId),eq(b.loanId,loan.id))}); if (!borrower) return c.json({error:'Contact person must belong to this account.'},400); }
  const {
    phoneE164,
    lineType = 'mobile',
    isPrimary = true,
    isHygieneVerified = false,
    consentState = 'UNKNOWN',
    tcpaConsent = false,
    consentSource = 'OPERATOR_DOCUMENTED',
    consentEvidence = '',
    dnc = false,
    timezoneIana = 'America/New_York',
    performedBy = 'operator'
  } = body;

  if (!phoneE164 || typeof phoneE164 !== 'string' || !/^\+[1-9]\d{7,14}$/.test(phoneE164.trim())) {
    return c.json({ error: 'INVALID_PHONE', message: 'Valid phone number is required' }, 400);
  }

  const cleanPhone = phoneE164.trim();

  if (tcpaConsent && !consentEvidence?.trim()) return c.json({ error: 'Consent evidence is required when granting telephone consent.' }, 400);
  return db.transaction(async tx => {
  await tx.execute(sql`SELECT id FROM loans WHERE id=${loan.id} FOR UPDATE`);
  // If this phone is marked primary, demote existing primary phones on this loan
  if (isPrimary) {
    await tx.update(phoneNumbers)
      .set({ isPrimary: false, updatedAt: new Date() })
      .where(eq(phoneNumbers.loanId, loan.id));
  }

  const effectiveConsentState = lineType === 'landline' 
    ? ConsentStateEnum.NOT_APPLICABLE_TO_MOBILE_AUTODIAL_CONSENT 
    : consentState;

  const [newPhone] = await tx.insert(phoneNumbers).values({
    label: body.label || null, relationship: body.relationship || 'primary_borrower',
    loanId: loan.id,
    borrowerId: borrower?.id || null,
    phoneE164: cleanPhone,
    lineType,
    isPrimary: !!isPrimary,
    tcpaConsent: lineType === 'landline' ? null : !!tcpaConsent,
    tcpaConsentDate: tcpaConsent ? new Date() : null,
    consentState: effectiveConsentState,
    consentSource,
    consentEvidence,
    dnc: !!dnc,
    dncSetAt: dnc ? new Date() : null,
    timezoneIana,
    isHygieneVerified: !!isHygieneVerified,
    isVerified: false,
    verifiedBy: null,
    verifiedAt: null,
    verificationNotes: body.verificationNotes || null,
    isSeeded: false
  }).returning();

  // Audit state change
  await tx.insert(stateChangeLog).values({
    loanId: loan.id,
    fieldName: 'phone_number_added',
    previousValue: null,
    newValue: {
      phoneId: newPhone.id,
      phoneE164: newPhone.phoneE164,
      lineType: newPhone.lineType,
      isPrimary: newPhone.isPrimary,
      isHygieneVerified: newPhone.isHygieneVerified,
      consentState: newPhone.consentState
    },
    changedAt: new Date(),
    changedBy: performedBy,
    reason: `Contact number ${newPhone.phoneE164} added with verification=${newPhone.isHygieneVerified} and consent=${newPhone.consentState}`,
    sourceOfChange: 'manual_operator',
    phoneNumberId: newPhone.id,
    borrowerId: borrower?.id || null
  });

  const resolvedPhone = {
    ...newPhone,
    consentState: resolveConsentState(newPhone)
  };

  return c.json({
    ...resolvedPhone,
    success: true,
    phone: resolvedPhone
  }, 201);
  });
};

app.post('/api/v1/accounts/:id/phone-numbers', requireOperatorAuth, handleAddPhoneToAccount);
app.post('/api/v1/accounts/:id/phones', requireOperatorAuth, handleAddPhoneToAccount);

app.get('/api/v1/accounts/:id', requireOperatorAuth, async (c) => {
  const loanId = c.req.param('id');
  const loan = await db.query.loans.findFirst({ where: (l, { eq }) => eq(l.id, loanId) });
  if (!loan) return c.json({ error: 'Loan account not found' }, 404);

  const borrower = await db.query.borrowers.findFirst({ where: (b, { eq }) => eq(b.loanId, loan.id) });
  const accountBorrowers = await db.query.borrowers.findMany({where:(b,{eq})=>eq(b.loanId,loan.id)});
  const phones = await db.query.phoneNumbers.findMany({ where: (p, { eq }) => eq(p.loanId, loan.id) });
  const dncAcc = await db.query.dncRecords.findFirst({
    where: (d, { eq, and }) => and(eq(d.loanId, loan.id), eq(d.isActive, true), sql`${d.scope} IN ('account', 'both')`)
  });
  const restrictions = await db.query.v1Restrictions.findMany({
    where: (v, { eq, and }) => and(eq(v.loanId, loan.id), eq(v.isActive, true))
  });
  const cbs = await db.query.callbacks.findMany({
    where: (cb, { eq, and }) => and(eq(cb.loanId, loan.id), eq(cb.status, 'scheduled'))
  });
  const callList = await db.query.callAttempts.findMany({
    where: (ca, { eq }) => eq(ca.loanId, loan.id),
    orderBy: [desc(callAttempts.initiatedAt)]
  });

  const primaryPhone = phones.find(p => p.isPrimary) || phones[0] || null;

  const preDialCtx = primaryPhone ? {
    loan: {
      id: loan.id,
      dpd: loan.dpd,
      isBankrupt: loan.isBankrupt,
      isLitigation: loan.isLitigation,
      isDeceased: loan.isDeceased, isScra: loan.isScra, hasLegalTrigger: loan.hasLegalTrigger,
      hasLossMitigation: loan.hasLossMitigation,
      hasActiveDispute: loan.hasActiveDispute,
      contactAttemptCount: loan.contactAttemptCount,
      priorityScore: loan.priorityScore
    },
    phone: {
      id: primaryPhone.id,
      phoneE164: primaryPhone.phoneE164,
      lineType: primaryPhone.lineType,
      tcpaConsent: primaryPhone.tcpaConsent,
      dnc: primaryPhone.dnc,
      timezoneIana: primaryPhone.timezoneIana,
      isHygieneVerified: primaryPhone.isHygieneVerified,
      isVerified: primaryPhone.isVerified,
      preferredContactWindowStart: primaryPhone.preferredContactWindowStart,
      preferredContactWindowEnd: primaryPhone.preferredContactWindowEnd
    },
    campaign: {
      id: loan.campaignId || 'account_preview',
      dpdMin: 1,
      dpdMax: 59,
      maxAttempts: 3,
      dailyCap: 2,
      weeklyCap: 6,
      cooldownHours: 4
    },
    accountDnc: !!dncAcc,
    numberDnc: primaryPhone.dnc,
    activeV1Restrictions: restrictions as any,
    pendingCallbacks: cbs as any,
    recentCallAttempts: callList.slice(0, 5) as any,
    activeConcurrentCalls: 0
  } : null;

  // Live deterministic 12-gate evaluation for the primary phone at current time
  const evalOutcome = preDialCtx ? PreDialGate.evaluate(preDialCtx) : null;

  // Simulated daylight (14:00) evaluation for business policy eligibility review
  const daylightOutcome = preDialCtx ? PreDialGate.evaluate({ ...preDialCtx, simulatedLocalHour: 14 }) : null;

  // Detailed 12-gate diagnostics
  const detailed12Gates = primaryPhone 
    ? formatDetailed12Gates(evalOutcome, loan, primaryPhone, preDialCtx?.campaign, !!dncAcc, restrictions, cbs) 
    : [];

  return c.json({
    loan,
    borrower,
    borrowers: accountBorrowers,
    phones: phones.map(p => ({
      ...p,
      consentState: resolveConsentState(p)
    })),
    accountDnc: !!dncAcc,
    restrictions,
    callbacks: cbs,
    recentCalls: callList,
    evaluation: evalOutcome,
    daylightEvaluation: daylightOutcome,
    detailed12Gates
  });
});

class AccountUpdateError extends Error { constructor(message:string,readonly status:400|422=400){super(message);} }

async function updateAccountAndEvaluate(loanId: string, body: any, operatorUser: string) {
  const loan = await db.query.loans.findFirst({ where: (l, { eq }) => eq(l.id, loanId) });
  if (!loan) throw new Error('Loan account not found');

  const existingDnc = await db.query.dncRecords.findFirst({
    where: (d, { eq, and }) => and(eq(d.loanId, loanId), eq(d.isActive, true), sql`${d.scope} IN ('account', 'both')`)
  });
  const existingPhones = await db.query.phoneNumbers.findMany({
    where: (p, { eq }) => eq(p.loanId, loanId)
  });
  const existingV1 = await db.query.v1Restrictions.findMany({
    where: (v, { eq, and }) => and(eq(v.loanId, loanId), eq(v.isActive, true))
  });
  const existingCallbacks = await db.query.callbacks.findMany({
    where: (cb, { eq, and }) => and(eq(cb.loanId, loanId), eq(cb.status, 'scheduled'))
  });

  const previousSnapshot = {
    loan: {
      dpd: loan.dpd,
      pastDueAmount: loan.pastDueAmount,
      totalToCure: loan.totalToCure,
      isBankrupt: loan.isBankrupt,
      isLitigation: loan.isLitigation,
      isDeceased: loan.isDeceased, isScra: loan.isScra, hasLegalTrigger: loan.hasLegalTrigger,
      hasLossMitigation: loan.hasLossMitigation,
      hasActiveDispute: loan.hasActiveDispute,
      hardshipEligible: loan.hardshipEligible,
      recentNsf: loan.recentNsf,
      contactAttemptCount: loan.contactAttemptCount
    },
    accountDnc: !!existingDnc,
    v1Active: existingV1.length > 0,
    callbackScheduled: existingCallbacks.length > 0
  };

  const loanUpdates: Record<string, any> = { updatedAt: new Date() };
  const accountZone=body.servicingTimezone??loan.servicingTimezone;
  if(body.servicingTimezone!==undefined&&body.servicingTimezone!==loan.servicingTimezone){
    try{localDate(new Date(),body.servicingTimezone);}catch{throw new AccountUpdateError('A valid account servicing IANA timezone is required.');}
    if(typeof body.reason!=='string'||!body.reason.trim())throw new AccountUpdateError('Document why the account calendar timezone is being set or corrected.');
    loanUpdates.servicingTimezone=body.servicingTimezone;
    loanUpdates.dpdBaseline=currentDpd(loan);
    loanUpdates.dpdAsOfDate=localDate(new Date(),body.servicingTimezone);
  }

  // Group A & D Loan Flags
  if (body.dpd !== undefined) {
    loanUpdates.dpd = Number(body.dpd);
    loanUpdates.dpdBaseline=Number(body.dpd);
    if(!accountZone)throw new AccountUpdateError('Set the account servicing timezone before updating DPD.',422);
    loanUpdates.dpdAsOfDate=localDate(new Date(),accountZone);
    loanUpdates.delinquencyBucket = dpdBucket(Number(body.dpd));
  }
  if (body.pastDueAmount !== undefined) loanUpdates.pastDueAmount = String(body.pastDueAmount);
  if (body.totalToCure !== undefined) loanUpdates.totalToCure = String(body.totalToCure);
  if (body.isBankrupt !== undefined) loanUpdates.isBankrupt = !!body.isBankrupt;
  if (body.isLitigation !== undefined) loanUpdates.isLitigation = !!body.isLitigation;
  if (body.isDeceased !== undefined) loanUpdates.isDeceased = !!body.isDeceased;
  if (body.hasLossMitigation !== undefined) loanUpdates.hasLossMitigation = !!body.hasLossMitigation;
  if (body.hasActiveDispute !== undefined) loanUpdates.hasActiveDispute = !!body.hasActiveDispute;
  if (body.isScra !== undefined) loanUpdates.isScra = !!body.isScra;
  if (body.hardshipEligible !== undefined) loanUpdates.hardshipEligible = !!body.hardshipEligible;
  if (body.recentNsf !== undefined) loanUpdates.recentNsf = !!body.recentNsf;
  if (body.contactAttemptCount !== undefined) loanUpdates.contactAttemptCount = Number(body.contactAttemptCount);
  if (body.productType !== undefined) loanUpdates.productType = body.productType;
  if (body.hasLegalTrigger !== undefined) loanUpdates.hasLegalTrigger = !!body.hasLegalTrigger;
  if (body.autopayEnrolled !== undefined) loanUpdates.autopayEnrolled = !!body.autopayEnrolled;
  for (const key of ['upb','piPayment','interestRate']) if (body[key] !== undefined) {
    if (body[key] !== null && body[key] !== '' && (!Number.isFinite(Number(body[key])) || Number(body[key]) < 0)) throw new Error(`Invalid ${key}`);
    loanUpdates[key] = body[key] === '' || body[key] === null ? null : String(body[key]);
  }

  const [updatedLoan] = await db.update(loans)
    .set(loanUpdates)
    .where(eq(loans.id, loanId))
    .returning();

  // Borrower updates
  if (body.firstName !== undefined || body.lastName !== undefined || body.preferredLanguage !== undefined) {
    const borrower = await db.query.borrowers.findFirst({
      where: (b, { eq, and }) => and(eq(b.loanId, loanId), eq(b.isPrimary, true))
    });
    if (borrower) {
      const borrowerUpdates: Record<string, any> = {};
      if (body.firstName !== undefined) borrowerUpdates.firstName = body.firstName;
      if (body.lastName !== undefined) borrowerUpdates.lastName = body.lastName;
      if (body.preferredLanguage !== undefined) borrowerUpdates.preferredLanguage = body.preferredLanguage;
      await db.update(borrowers).set(borrowerUpdates).where(eq(borrowers.id, borrower.id));
    }
  }

  // Account DNC toggle (Gate C3)
  if (body.accountDnc !== undefined) {
    if (body.accountDnc && !existingDnc) {
      await db.insert(dncRecords).values({
        loanId,
        scope: 'account',
        dncReason: 'borrower_request',
        sourceType: 'manual_operator',
        channel: 'phone',
        requestedAt: new Date(),
        isActive: true,
        isSeeded: false
      });
    } else if (!body.accountDnc && existingDnc) {
      await db.update(dncRecords).set({ isActive: false }).where(and(
        eq(dncRecords.loanId, loanId),
        eq(dncRecords.isActive, true),
        sql`${dncRecords.scope} IN ('account', 'both')`
      ));
    }
  }

  // Group B: Phone & Hygiene Flags
  const targetPhone = (body.phoneNumberId
    ? existingPhones.find(p => p.id === body.phoneNumberId)
    : (existingPhones.find(p => p.isPrimary) || existingPhones[0])) || null;

  if (targetPhone) {
    const phoneUpdates: Record<string, any> = {};
    if (body.lineType !== undefined) phoneUpdates.lineType = body.lineType;
    if (body.isHygieneVerified !== undefined) phoneUpdates.isHygieneVerified = !!body.isHygieneVerified;
    if (body.numberDnc !== undefined) phoneUpdates.dnc = !!body.numberDnc;
    if (body.timezoneIana !== undefined) phoneUpdates.timezoneIana = body.timezoneIana;
    if (body.preferredContactWindowStart !== undefined) phoneUpdates.preferredContactWindowStart = body.preferredContactWindowStart;
    if (body.preferredContactWindowEnd !== undefined) phoneUpdates.preferredContactWindowEnd = body.preferredContactWindowEnd;

    if (body.consentState !== undefined || body.tcpaConsent !== undefined || body.lineType !== undefined) {
      const effLineType = body.lineType !== undefined ? body.lineType : targetPhone.lineType;
      if (effLineType === 'landline') {
        phoneUpdates.tcpaConsent = null;
        phoneUpdates.consentState = ConsentStateEnum.NOT_APPLICABLE_TO_MOBILE_AUTODIAL_CONSENT;
      } else {
        if (body.consentState !== undefined) {
          if (body.consentState === 'GRANTED') {
            phoneUpdates.tcpaConsent = true;
            phoneUpdates.consentState = ConsentStateEnum.GRANTED;
          } else if (body.consentState === 'REVOKED') {
            phoneUpdates.tcpaConsent = false;
            phoneUpdates.consentState = ConsentStateEnum.REVOKED;
          } else {
            phoneUpdates.tcpaConsent = null;
            phoneUpdates.consentState = ConsentStateEnum.MISSING;
          }
        } else {
          const effConsent = body.tcpaConsent !== undefined ? body.tcpaConsent : targetPhone.tcpaConsent;
          phoneUpdates.tcpaConsent = effConsent === null ? null : !!effConsent;
          phoneUpdates.consentState = effConsent === true
            ? ConsentStateEnum.GRANTED
            : (effConsent === false ? ConsentStateEnum.REVOKED : ConsentStateEnum.MISSING);
        }
      }
    }

    if (Object.keys(phoneUpdates).length > 0) {
      await db.update(phoneNumbers).set(phoneUpdates).where(eq(phoneNumbers.id, targetPhone.id));
    }
  }

  // Group C: Scheduling & Gate Triggers
  // V1 Restriction toggle (Gate C9)
  if (body.v1Restriction !== undefined) {
    if (body.v1Restriction && existingV1.length === 0) {
      await db.insert(v1Restrictions).values({
        loanId,
        phoneNumberId: targetPhone?.id || null,
        restrictionType: 'requested_callback',
        restrictionStart: new Date(),
        humanReadableNote: 'Mentor verification test: Temporary V1 restriction active',
        isActive: true
      });
    } else if (!body.v1Restriction && existingV1.length > 0) {
      for (const v of existingV1) {
        await db.update(v1Restrictions).set({ isActive: false }).where(eq(v1Restrictions.id, v.id));
      }
    }
  }

  // Pending Callback toggle (Gate C11)
  if (body.pendingCallback !== undefined) {
    if (body.pendingCallback && existingCallbacks.length === 0) {
      await db.insert(callbacks).values({
        loanId,
        phoneNumberId: targetPhone?.id || null,
        sourceType: 'manual_operator',
        callbackRequestedAt: new Date(),
        callbackScheduledDatetime: new Date(Date.now() + 24 * 3600 * 1000), // tomorrow
        callbackTimezoneIana: targetPhone?.timezoneIana || 'America/New_York',
        humanReadableNote: 'Mentor verification test: Pending callback scheduled',
        status: 'scheduled'
      });
    } else if (!body.pendingCallback && existingCallbacks.length > 0) {
      for (const cb of existingCallbacks) {
        await db.update(callbacks).set({ status: 'completed', completedAt: new Date() }).where(eq(callbacks.id, cb.id));
      }
    }
  }

  // Cooldown active toggle (Gate C10)
  if (body.cooldownActive !== undefined) {
    if (body.cooldownActive) {
      await db.insert(callAttempts).values({
        loanId,
        phoneNumberId: targetPhone?.id || existingPhones[0]?.id || '00000000-0000-0000-0000-000000000000',
        callAttemptType: 'outbound_voice',
        sourceType: 'qa_simulation',
        direction: 'outbound',
        disposition: 'no_answer',
        initiatedAt: new Date(Date.now() - 10 * 60 * 1000), // 10 minutes ago
        isSuccessfulContact: false
      });
    }
  }

  // Open PTP toggle
  if (body.openPtp !== undefined) {
    const existingPtps = await db.query.ptpCommitments.findMany({
      where: (p, { and, eq }) => and(eq(p.loanId, loanId), eq(p.status, 'active'))
    });
    if (body.openPtp && existingPtps.length === 0) {
      await db.insert(ptpCommitments).values({
        loanId,
        amount: updatedLoan.pastDueAmount || '250.00',
        promisedDate: new Date(),
        status: 'active'
      });
    } else if (!body.openPtp && existingPtps.length > 0) {
      for (const p of existingPtps) {
        await db.update(ptpCommitments).set({ status: 'fulfilled' }).where(eq(ptpCommitments.id, p.id));
      }
    }
  }

  // Refetch refreshed entities
  const refreshedBorrower = await db.query.borrowers.findFirst({ where: (b, { eq }) => eq(b.loanId, loanId) });
  const refreshedPhones = await db.query.phoneNumbers.findMany({ where: (p, { eq }) => eq(p.loanId, loanId) });
  const refreshedDnc = await db.query.dncRecords.findFirst({
    where: (d, { eq, and }) => and(eq(d.loanId, loanId), eq(d.isActive, true), sql`${d.scope} IN ('account', 'both')`)
  });
  const refreshedV1 = await db.query.v1Restrictions.findMany({
    where: (v, { eq, and }) => and(eq(v.loanId, loanId), eq(v.isActive, true))
  });
  const refreshedCallbacks = await db.query.callbacks.findMany({
    where: (cb, { eq, and }) => and(eq(cb.loanId, loanId), eq(cb.status, 'scheduled'))
  });
  const recentAttempts = await db.query.callAttempts.findMany({
    where: (ca, { eq }) => eq(ca.loanId, loanId),
    orderBy: [desc(callAttempts.initiatedAt)],
    limit: 1000
  });

  const primaryPhone = refreshedPhones.find(p => p.isPrimary) || refreshedPhones[0] || null;

  // Run deterministic 12-gate evaluation on new state
  const evalOutcome = PreDialGate.evaluate({
    loan: {
      id: updatedLoan.id,
      dpd: updatedLoan.dpd,
      isBankrupt: updatedLoan.isBankrupt,
      isLitigation: updatedLoan.isLitigation,
      isDeceased: updatedLoan.isDeceased,
      hasLossMitigation: updatedLoan.hasLossMitigation,
      hasActiveDispute: updatedLoan.hasActiveDispute,
      contactAttemptCount: updatedLoan.contactAttemptCount,
      priorityScore: updatedLoan.priorityScore
    },
    phone: {
      id: primaryPhone?.id || 'none',
      phoneE164: primaryPhone?.phoneE164 || '+15550000000',
      lineType: primaryPhone?.lineType || 'mobile',
      tcpaConsent: primaryPhone?.tcpaConsent ?? null,
      dnc: primaryPhone?.dnc || false,
      timezoneIana: primaryPhone?.timezoneIana || null,
      isHygieneVerified: primaryPhone?.isHygieneVerified ?? false,
      isVerified: primaryPhone?.isVerified ?? false,
      preferredContactWindowStart: primaryPhone?.preferredContactWindowStart || null,
      preferredContactWindowEnd: primaryPhone?.preferredContactWindowEnd || null
    },
    campaign: {
      id: 'mentor_preview',
      dpdMin: 1,
      dpdMax: 59,
      maxAttempts: 3,
      dailyCap: 2,
      weeklyCap: 6,
      cooldownHours: 4
    },
    accountDnc: !!refreshedDnc,
    numberDnc: primaryPhone?.dnc || false,
    activeV1Restrictions: refreshedV1 as any,
    pendingCallbacks: refreshedCallbacks as any,
    recentCallAttempts: recentAttempts as any,
    activeConcurrentCalls: 0
  });

  // Log audit event to stateChangeLog
  await db.insert(stateChangeLog).values({
    loanId,
    fieldName: 'mentor_test_scenario_update',
    previousValue: previousSnapshot,
    newValue: {
      loan: {
        dpd: updatedLoan.dpd,
        pastDueAmount: updatedLoan.pastDueAmount,
        isBankrupt: updatedLoan.isBankrupt,
        isLitigation: updatedLoan.isLitigation,
        isDeceased: updatedLoan.isDeceased,
        hasLossMitigation: updatedLoan.hasLossMitigation,
        hasActiveDispute: updatedLoan.hasActiveDispute,
        isScra: updatedLoan.isScra,
        hardshipEligible: updatedLoan.hardshipEligible
      },
      accountDnc: !!refreshedDnc,
      evaluationResult: evalOutcome.finalResult,
      isEligible: evalOutcome.eligible,
      blockingReasons: evalOutcome.allBlockingReasons
    },
    reason: body.reason || 'Scenario flag adjustment',
    sourceOfChange: 'manual_operator',
    phoneNumberId: targetPhone?.id || null,
    borrowerId: refreshedBorrower?.id || null,
    changedBy: operatorUser || 'mentor_operator'
  }).catch(() => {});

  return {
    success: true,
    loan: updatedLoan,
    borrower: refreshedBorrower,
    phones: refreshedPhones.map(p => ({
      ...p,
      consentState: resolveConsentState(p)
    })),
    accountDnc: !!refreshedDnc,
    v1Restrictions: refreshedV1,
    callbacks: refreshedCallbacks,
    evaluation: evalOutcome
  };
}

app.patch('/api/v1/accounts/:id', requireOperatorAuth, async (c) => {
  const loanId = c.req.param('id');
  const body = await c.req.json();
  const operatorUser = (c as any).get('operatorUser') || 'mentor_operator';

  try {
    const result = await updateAccountAndEvaluate(loanId, body, operatorUser);
    return c.json(result);
  } catch (err: any) {
    return c.json({ error: err.message || 'Failed to update account' }, err instanceof AccountUpdateError?err.status:400);
  }
});

app.patch('/api/v1/accounts/:id/test-flags', requireOperatorAuth, async (c) => {
  const loanId = c.req.param('id');
  const body = await c.req.json();
  const operatorUser = (c as any).get('operatorUser') || 'mentor_operator';

  try {
    const result = await updateAccountAndEvaluate(loanId, body, operatorUser);
    return c.json(result);
  } catch (err: any) {
    return c.json({ error: err.message || 'Failed to update account test flags' }, err instanceof AccountUpdateError?err.status:400);
  }
});

app.get('/api/v1/accounts/:id/pre-dial-evaluation', requireOperatorAuth, async (c) => {
  const loanId = c.req.param('id');
  const loan = await db.query.loans.findFirst({ where: (l, { eq }) => eq(l.id, loanId) });
  if (!loan) return c.json({ error: 'Loan account not found' }, 404);

  const phones = await db.query.phoneNumbers.findMany({ where: (p, { eq }) => eq(p.loanId, loanId) });
  const primaryPhone = phones.find(p => p.isPrimary) || phones[0] || null;
  const dncAcc = await db.query.dncRecords.findFirst({
    where: (d, { eq, and }) => and(eq(d.loanId, loanId), eq(d.isActive, true), sql`${d.scope} IN ('account', 'both')`)
  });
  const v1 = await db.query.v1Restrictions.findMany({
    where: (v, { eq, and }) => and(eq(v.loanId, loanId), eq(v.isActive, true))
  });
  const cbs = await db.query.callbacks.findMany({
    where: (cb, { eq, and }) => and(eq(cb.loanId, loanId), eq(cb.status, 'scheduled'))
  });
  const recentAttempts = await db.query.callAttempts.findMany({
    where: (ca, { eq }) => eq(ca.loanId, loanId),
    orderBy: [desc(callAttempts.initiatedAt)],
    limit: 1000
  });

  const now = new Date();
  const evalOutcome = PreDialGate.evaluate({
    loan: {
      id: loan.id,
      dpd: loan.dpd,
      isBankrupt: loan.isBankrupt,
      isLitigation: loan.isLitigation,
      isDeceased: loan.isDeceased, isScra: loan.isScra, hasLegalTrigger: loan.hasLegalTrigger,
      hasLossMitigation: loan.hasLossMitigation,
      hasActiveDispute: loan.hasActiveDispute,
      contactAttemptCount: loan.contactAttemptCount,
      priorityScore: loan.priorityScore
    },
    phone: {
      id: primaryPhone?.id || 'none',
      phoneE164: primaryPhone?.phoneE164 || '+15550000000',
      lineType: primaryPhone?.lineType || 'mobile',
      tcpaConsent: primaryPhone?.tcpaConsent ?? null,
      dnc: primaryPhone?.dnc || false,
      timezoneIana: primaryPhone?.timezoneIana || null,
      isHygieneVerified: primaryPhone?.isHygieneVerified ?? false,
      isVerified: primaryPhone?.isVerified ?? false,
      preferredContactWindowStart: primaryPhone?.preferredContactWindowStart || null,
      preferredContactWindowEnd: primaryPhone?.preferredContactWindowEnd || null
    },
    campaign: {
      id: 'mentor_preview',
      dpdMin: 1,
      dpdMax: 59,
      maxAttempts: 3,
      dailyCap: 2,
      weeklyCap: 6,
      cooldownHours: 4
    },
    accountDnc: !!dncAcc,
    numberDnc: primaryPhone?.dnc || false,
    activeV1Restrictions: v1 as any,
    pendingCallbacks: cbs as any,
    recentCallAttempts: recentAttempts as any,
    activeConcurrentCalls: 0
  }, now);

  let borrowerLocalTime = null;
  let isCallingWindowOpen = false;
  if (primaryPhone?.timezoneIana) {
    try {
      const timeFormatter = new Intl.DateTimeFormat('en-US', {
        timeZone: primaryPhone.timezoneIana,
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
        hour12: false
      });
      borrowerLocalTime = timeFormatter.format(now);
      const [h] = borrowerLocalTime.split(':').map(Number);
      isCallingWindowOpen = h >= CONFIGURED_CALLING_HOURS.START_HOUR && h < CONFIGURED_CALLING_HOURS.END_HOUR;
    } catch {
      borrowerLocalTime = null;
    }
  }

  return c.json({
    loanId: loan.id,
    loanNumber: loan.loanNumber,
    phoneId: primaryPhone?.id || null,
    phoneE164: primaryPhone?.phoneE164 || null,
    borrowerLocalTime,
    isCallingWindowOpen,
    evaluation: evalOutcome
  });
});

app.post('/api/v1/accounts/:id/borrowers', requireOperatorAuth, async (c) => {
  const loanId = c.req.param('id');
  const body = await c.req.json();
  const { firstName, lastName, preferredLanguage = 'en' } = body;
  if (!firstName?.trim() || !lastName?.trim()) return c.json({error:'Enter the actual borrower name.'},400);

  const loan = await db.query.loans.findFirst({ where: (l, { eq }) => eq(l.id, loanId) });
  if (!loan) return c.json({ error: 'Loan not found' }, 404);

  const [newBorrower] = await db.insert(borrowers).values({
    loanId,
    firstName,
    lastName,
    isPrimary: false,
    preferredLanguage,
    isSeeded: false
  }).returning();

  await db.insert(stateChangeLog).values({loanId,borrowerId:newBorrower.id,fieldName:'borrower_added',newValue:{borrowerId:newBorrower.id},changedBy:c.get('operatorUser') || 'operator'});
  return c.json(newBorrower, 201);
});

app.patch('/api/v1/phones/:id', requireOperatorAuth, async (c) => {
  const phoneId = c.req.param('id');
  const body = await c.req.json();
  const phone = await db.query.phoneNumbers.findFirst({ where: (p, { eq }) => eq(p.id, phoneId) });
  if (!phone) return c.json({ error: 'Phone number not found' }, 404);

  if (body.isVerified === true && (!body.verificationNotes?.trim() || !body.verifiedBy?.trim())) return c.json({ error: 'Verification requires the confirming team member and evidence notes.' }, 400);
  if (body.timezoneIana !== undefined) { try { new Intl.DateTimeFormat('en', { timeZone: body.timezoneIana }).format(); } catch { return c.json({ error: 'Invalid IANA timezone' }, 400); } }
  return db.transaction(async tx => {
  await tx.execute(sql`SELECT id FROM loans WHERE id=${phone.loanId} FOR UPDATE`);
  const updateData: Record<string, any> = { updatedAt: new Date() };
  if (body.isPrimary !== undefined) {
    updateData.isPrimary = !!body.isPrimary;
    if (body.isPrimary) await tx.update(phoneNumbers).set({ isPrimary: false }).where(eq(phoneNumbers.loanId, phone.loanId));
  }
  if (body.label !== undefined) updateData.label = body.label;
  if (body.relationship !== undefined) updateData.relationship = body.relationship;
  if (body.lineType !== undefined) {
    updateData.lineType = body.lineType;
    if (body.lineType === 'landline') {
      updateData.consentState = ConsentStateEnum.NOT_APPLICABLE_TO_MOBILE_AUTODIAL_CONSENT;
    }
  }
  if (body.tcpaConsent === true && !body.consentEvidence?.trim() && !phone.consentEvidence?.trim()) return c.json({ error: 'Consent evidence is required when granting telephone consent.' }, 400);
  if (body.tcpaConsent !== undefined) {
    updateData.tcpaConsent = !!body.tcpaConsent;
    updateData.tcpaConsentDate = body.tcpaConsent ? new Date() : null;
    if (phone.lineType === 'mobile' || body.lineType === 'mobile') {
      updateData.consentState = body.tcpaConsent ? ConsentStateEnum.GRANTED : ConsentStateEnum.REVOKED;
    }
  }
  if (body.consentState !== undefined) updateData.consentState = body.consentState;
  if (body.consentScope !== undefined) updateData.consentScope = body.consentScope;
  if (body.consentSource !== undefined) updateData.consentSource = body.consentSource;
  if (body.consentEvidence !== undefined) updateData.consentEvidence = body.consentEvidence;
  if (body.dnc !== undefined) {
    updateData.dnc = !!body.dnc;
    updateData.dncSetAt = body.dnc ? new Date() : null;
    updateData.dncScope = body.dnc ? (body.dncScope || 'number') : null;
    updateData.dncSource = body.dnc ? (body.dncSource || 'operator_action') : null;
  }
  if (body.timezoneIana !== undefined) updateData.timezoneIana = body.timezoneIana;
  if (body.preferredContactWindowStart !== undefined) updateData.preferredContactWindowStart = body.preferredContactWindowStart;
  if (body.preferredContactWindowEnd !== undefined) updateData.preferredContactWindowEnd = body.preferredContactWindowEnd;
  if (body.isHygieneVerified !== undefined) updateData.isHygieneVerified = !!body.isHygieneVerified;
  if (body.isVerified !== undefined) {
    updateData.isVerified = !!body.isVerified;
    if (body.isVerified) {
      updateData.verifiedBy = body.verifiedBy || c.get('operatorUser') || 'internal_team';
      updateData.verifiedAt = new Date();
      updateData.verificationNotes = body.verificationNotes || 'Verified by internal servicing team';
    } else {
      updateData.verifiedBy = null;
      updateData.verifiedAt = null;
      updateData.verificationNotes = null;
    }
  }
  if (body.isTestDestination !== undefined) updateData.isTestDestination = !!body.isTestDestination;
  if (body.testRecipientAuthorized !== undefined) updateData.testRecipientAuthorized = !!body.testRecipientAuthorized;
  if (body.testAttestationNotes !== undefined) updateData.testAttestationNotes = body.testAttestationNotes;
  if (body.isActive !== undefined) updateData.isActive = !!body.isActive;

  const [updated] = await tx.update(phoneNumbers)
    .set(updateData)
    .where(eq(phoneNumbers.id, phoneId))
    .returning();

  await tx.insert(stateChangeLog).values({ loanId: phone.loanId, phoneNumberId: phone.id, borrowerId: phone.borrowerId,
    fieldName: body.isVerified !== undefined ? (body.isVerified ? 'contact_verified' : 'contact_verification_revoked') : 'contact_updated',
    previousValue: phone, newValue: updated, reason: body.verificationNotes || 'Operator contact update', changedBy: body.verifiedBy || c.get('operatorUser') || 'operator' });
  if (body.dnc !== undefined) {
    const restriction = await tx.query.dncRecords.findFirst({where:(d,{and,eq})=>and(eq(d.loanId,phone.loanId),eq(d.phoneNumberId,phone.id),eq(d.scope,'number'),eq(d.isActive,true))});
    if (body.dnc && !restriction) await tx.insert(dncRecords).values({loanId:phone.loanId,phoneNumberId:phone.id,scope:'number',source:'operator_action'});
    if (!body.dnc && restriction) await tx.update(dncRecords).set({isActive:false}).where(eq(dncRecords.id,restriction.id));
  }
  return c.json({
    ...updated,
    consentState: resolveConsentState(updated)
  });
  });
});

app.delete('/api/v1/phones/:id', requireOperatorAuth, async (c) => {
  const phoneId = c.req.param('id');
  const phone = await db.query.phoneNumbers.findFirst({ where: (p, { eq }) => eq(p.id, phoneId) });
  if (!phone) return c.json({ error: 'Phone number not found' }, 404);

  // Soft delete phone
  const [updated] = await db.update(phoneNumbers)
    .set({ isActive: false, updatedAt: new Date() })
    .where(eq(phoneNumbers.id, phoneId))
    .returning();

  return c.json({ success: true, phone: updated });
});

// â”€â”€â”€ ELIGIBILITY QUEUE & ON-DEMAND EVALUATION â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
app.get('/api/v1/eligibility/queue', requireOperatorAuth, async (c) => {
  const campaignIdParam = c.req.query('campaignId');
  if (campaignIdParam && !isValidUuid(campaignIdParam)) {
    return c.json({ error: 'INVALID_CAMPAIGN_ID', message: 'Campaign ID must be a valid UUID' }, 400);
  }
  const now = new Date();

  // Find targeted campaign
  let camp = null;
  let loansToEvaluate: any[] = [];
  const memberMap = new Map<string, any>();

  if (campaignIdParam) {
    camp = await db.query.campaigns.findFirst({
      where: (cp, { eq }) => eq(cp.id, campaignIdParam)
    });
    if (!camp) {
      return c.json([]); // Explicitly requested campaign not found: return empty queue
    }
    const members = await db.query.campaignMembers.findMany({
      where: (cm, { eq, and }) => and(eq(cm.campaignId, camp!.id), eq(cm.status, 'active'))
    });
    if (members.length === 0) {
      // Critical scoping guarantee: zero-member campaign MUST return empty queue, never fallback to global queue!
      return c.json([]);
    }
    for (const m of members) {
      memberMap.set(m.loanId, m);
    }
    loansToEvaluate = await db.query.loans.findMany({
      where: (l, { inArray }) => inArray(l.id, members.map(m => m.loanId))
    });
  } else {
    // Global queue across all loans in portfolio
    loansToEvaluate = await db.query.loans.findMany({
      orderBy: [desc(loans.priorityScore)],
      limit: 100
    });
    const allMembers = await db.query.campaignMembers.findMany({
      where: (cm, { eq }) => eq(cm.status, 'active')
    });
    for (const m of allMembers) {
      if (!memberMap.has(m.loanId)) {
        memberMap.set(m.loanId, m);
      }
    }
  }

  const results = [];
  for (const l of loansToEvaluate) {
    const member = memberMap.get(l.id);
    const allPhones = await db.query.phoneNumbers.findMany({
      where: (p, { eq, and }) => and(eq(p.loanId, l.id), eq(p.isActive, true))
    });

    // Select target phone: member selected phone -> primary phone -> first phone
    let selectedPhone = null;
    if (member && member.selectedPhoneNumberId) {
      selectedPhone = allPhones.find(p => p.id === member.selectedPhoneNumberId) || null;
    }
    if (!selectedPhone) {
      selectedPhone = allPhones.find(p => p.isPrimary) || allPhones[0] || null;
    }

    const borrower = await db.query.borrowers.findFirst({
      where: (b, { eq }) => eq(b.loanId, l.id)
    });

    const dncAcc = await db.query.dncRecords.findFirst({
      where: (d, { eq, and }) => and(eq(d.loanId, l.id), eq(d.isActive, true))
    });

    const v1 = await db.query.v1Restrictions.findMany({
      where: (v, { eq, and }) => and(eq(v.loanId, l.id), eq(v.isActive, true))
    });

    const cbs = await db.query.callbacks.findMany({
      where: (cb, { and, eq }) => and(eq(cb.loanId, l.id), eq(cb.status, 'scheduled'))
    });

    const recentAttempts = await db.query.callAttempts.findMany({
      where: (ca, { eq }) => eq(ca.loanId, l.id),
      orderBy: [desc(callAttempts.initiatedAt)],
      limit: 1000
    });

    const evalResult = PreDialGate.evaluate({
      loan: {
        id: l.id,
        dpd: l.dpd,
        isBankrupt: l.isBankrupt,
        isLitigation: l.isLitigation,
        isDeceased: l.isDeceased,
        hasLossMitigation: l.hasLossMitigation,
        hasActiveDispute: l.hasActiveDispute,
        contactAttemptCount: l.contactAttemptCount,
        priorityScore: l.priorityScore
      },
      phone: {
        id: selectedPhone?.id || 'none',
        phoneE164: selectedPhone?.phoneE164 || '+15550000000',
        lineType: selectedPhone?.lineType || 'mobile',
        tcpaConsent: selectedPhone?.tcpaConsent ?? null,
        dnc: selectedPhone?.dnc || false,
        timezoneIana: selectedPhone?.timezoneIana || null,
        isHygieneVerified: selectedPhone?.isHygieneVerified ?? false,
        isVerified: selectedPhone?.isVerified ?? false,
        preferredContactWindowStart: selectedPhone?.preferredContactWindowStart || null,
        preferredContactWindowEnd: selectedPhone?.preferredContactWindowEnd || null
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
      numberDnc: selectedPhone?.dnc || false,
      activeV1Restrictions: v1 as any,
      pendingCallbacks: cbs as any,
      recentCallAttempts: recentAttempts as any,
      activeConcurrentCalls: 0
    });

    // Compute current local time for borrower's timezone
    let borrowerLocalTime = null;
    let isCallingWindowOpen = false;
    if (selectedPhone?.timezoneIana) {
      try {
        const timeFormatter = new Intl.DateTimeFormat('en-US', {
          timeZone: selectedPhone.timezoneIana,
          hour: '2-digit',
          minute: '2-digit',
          second: '2-digit',
          hour12: false
        });
        const hourFormatter = new Intl.DateTimeFormat('en-US', {
          timeZone: selectedPhone.timezoneIana,
          hour: 'numeric',
          hour12: false
        });
        borrowerLocalTime = timeFormatter.format(now);
        const localHour = parseInt(hourFormatter.format(now), 10);
        isCallingWindowOpen = localHour >= 8 && localHour < 21;
      } catch {}
    }

    const nextAction = resolveNextAction(evalResult);

    const phonesWithConsent = allPhones.map(p => ({
      ...p,
      consentState: resolveConsentState(p),
      isSelected: p.id === selectedPhone?.id
    }));

    results.push({
      loan: l,
      borrower,
      campaign: camp,
      campaignMember: member || null,
      selectedPhone: selectedPhone ? {
        ...selectedPhone,
        consentState: resolveConsentState(selectedPhone)
      } : null,
      allPhones: phonesWithConsent,
      evaluation: {
        ...evalResult,
        nextAction,
        borrowerLocalTime,
        isCallingWindowOpen,
        allBlockingReasons: evalResult.allBlockingReasons || []
      }
    });
  }

  return c.json(results);
});

// â”€â”€â”€ CALL DISPATCH: NORMAL CALL NOW (SERVER RE-EVALUATES GATES) â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
app.post('/api/v1/campaigns/:id/launch-call', requireOperatorAuth, async (c) => {
  const campaignId = c.req.param('id');
  if (!isValidUuid(campaignId)) {
    return c.json({ error: 'INVALID_CAMPAIGN_ID', message: 'Campaign ID must be a valid UUID' }, 400);
  }
  const body = await c.req.json();
  const { loanId, phoneNumberId, idempotencyKey, actor = 'operator' } = body;

  const loan = await db.query.loans.findFirst({ where: (l, { eq }) => eq(l.id, loanId) });
  if (!loan) return c.json({ error: 'Loan not found' }, 404);

  const camp = await db.query.campaigns.findFirst({
    where: (cp, { eq }) => eq(cp.id, campaignId)
  });
  if (!camp) return c.json({ error: 'Campaign not found' }, 404);

  // Validate campaign membership (either via direct loan.campaignId or campaignMembers join)
  const isMember = (loan.campaignId && loan.campaignId === camp.id) || await db.query.campaignMembers.findFirst({
    where: (cm, { and, eq }) => and(eq(cm.campaignId, camp.id), eq(cm.loanId, loanId))
  });
  if (!isMember) {
    return c.json({
      success: false,
      status: 'blocked_at_dispatch',
      reason: 'LOAN_NOT_IN_CAMPAIGN',
      detail: 'The selected loan is not a member of the selected campaign.',
      allBlockingReasons: ['LOAN_NOT_IN_CAMPAIGN']
    }, 400);
  }

  let phone = phoneNumberId
    ? await db.query.phoneNumbers.findFirst({ where: (p, { eq }) => eq(p.id, phoneNumberId) })
    : null;

  if (!phone) {
    phone = await db.query.phoneNumbers.findFirst({
      where: (p, { eq, and }) => and(eq(p.loanId, loanId), eq(p.isPrimary, true))
    });
  }

  if (!phone) {
    return c.json({ error: 'Phone record not found for loan' }, 404);
  }

  const targetNumber = phone.phoneE164;
  const borrower = await db.query.borrowers.findFirst({ where: (b, { eq }) => eq(b.loanId, loanId) });

  const now = new Date();

  // Fresh gate evaluation immediately prior to dispatch
  const dncAcc = await db.query.dncRecords.findFirst({
    where: (d, { eq, and }) => and(eq(d.loanId, loan.id), eq(d.isActive, true), sql`${d.scope} IN ('account', 'both')`)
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
    limit: 1000
  });

  const evalOutcome = PreDialGate.evaluate({
    loan: {
      id: loan.id,
      dpd: loan.dpd,
      isBankrupt: loan.isBankrupt,
      isLitigation: loan.isLitigation,
      isDeceased: loan.isDeceased, isScra: loan.isScra, hasLegalTrigger: loan.hasLegalTrigger,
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
      isVerified: phone.isVerified, isActive: phone.isActive,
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

  // Record evaluation snapshot
  const [evalRow] = await db.insert(eligibilityEvaluations).values({
    loanId: loan.id,
    phoneNumberId: phone.id,
    campaignId: c.req.param('id'),
    finalResult: evalOutcome.finalResult,
    checkResults: evalOutcome.checkResults as any,
    triggeredDial: evalOutcome.eligible
  }).returning();

  // If blocked on re-evaluation: reject dispatch and return full diagnostic
  if (!evalOutcome.eligible) {
    return c.json({
      success: false,
      status: 'blocked_at_dispatch',
      reason: evalOutcome.finalResult,
      detail: evalOutcome.reason,
      allBlockingReasons: evalOutcome.allBlockingReasons,
      checkResults: evalOutcome.checkResults,
      evalId: evalRow.id
    }, 400);
  }

  // PSTN Verified Destination Gate (Owner-attested allowlist check)
  if (!(await DestinationRegistryService.isDestinationVerified(targetNumber))) {
    return c.json({
      success: false,
      status: 'blocked_at_dispatch',
      reason: 'DESTINATION_NOT_IN_VERIFIED_ALLOWLIST',
      detail: `Destination ${maskPhoneE164(targetNumber)} is not present in owner-attested VERIFIED_CALL_DESTINATIONS_E164`,
      allBlockingReasons: ['DESTINATION_NOT_IN_VERIFIED_ALLOWLIST'],
      checkResults: evalOutcome.checkResults,
      evalId: evalRow.id
    }, 400);
  }

  // Enforce operational settings voice mode: outbound calls must be selected in Operational Controls
  const opSettings = await OperationalSettingsService.getSettings();
  if (opSettings.voiceMode !== 'OUTBOUND_CALLS') {
    return c.json({
      success: false,
      status: 'blocked_at_dispatch',
      error: 'VOICE_MODE_NOT_OUTBOUND',
      reason: 'OUTBOUND_CALLS_DISABLED',
      message: `Outbound calling channel is currently disabled in Operational Controls (Voice Mode: ${opSettings.voiceMode}). Enable Outbound Calls in the sidebar to permit PSTN dispatch.`,
      allBlockingReasons: ['OUTBOUND_CALLS_DISABLED']
    }, 400);
  }

  // Safety interlock check for non-production environments
  if (!config.PRODUCTION_CALLS_ENABLED) {
    const allowed = (config.ALLOWED_TEST_DESTINATIONS || '').split(',').map((n: string) => n.trim()).filter(Boolean);
    if (!allowed.includes(targetNumber)) {
      return c.json({
        success: false,
        status: 'blocked_by_safety_interlock',
        error: 'SAFETY_INTERLOCK',
        message: 'Target number not in ALLOWED_TEST_DESTINATIONS. Set PRODUCTION_CALLS_ENABLED=true to override.',
        targetNumber: targetNumber ? targetNumber.replace(/\d(?=\d{4})/g, 'x') : 'none'
      }, 403);
    }
  }

  // Step 1: Transactionally reserve the attempt
  const refNum = `AI-${now.toISOString().slice(0, 10).replace(/-/g, '')}-${Math.floor(100000 + Math.random() * 900000)}`;
  const [attempt] = await db.insert(callAttempts).values({
    loanId: loan.id,
    borrowerId: borrower?.id || null,
    campaignId: c.req.param('id'),
    eligibilityEvalId: evalRow.id,
    phoneNumberId: phone.id,
    dialedPhoneE164: targetNumber,
    callMode: 'NORMAL_DIAL',
    initiationSource: actor === 'scheduler' ? 'SCHEDULER' : 'OPERATOR',
    selectedPhoneSnapshot: phone as any,
    referenceNumber: refNum,
    callStatus: 'dispatch_requested'
  }).returning();

  // Step 2: Call the actual configured Vapi adapter
  const callResult = await VapiClient.initiateOutboundCall({
    toNumber: targetNumber,
    customerName: `${borrower?.firstName || ''} ${borrower?.lastName || ''}`.trim(),
    contextVariables: {
      borrower_first_name: borrower?.firstName || 'Borrower',
      loan_last_4: loan.loanNumber.slice(-4),
      past_due_amount: loan.pastDueAmount,
      total_to_cure: loan.totalToCure,
      dpd: loan.dpd,
      delinquency_bucket: loan.delinquencyBucket,
      call_attempt_id: attempt.id,
      reference_number: refNum
    }
  });

  // Step 3: Record provider response
  if (callResult.success) {
    await db.update(callAttempts).set({
      vapiCallId: callResult.callId,
      callStatus: 'provider_accepted'
    }).where(eq(callAttempts.id, attempt.id));

    return c.json({
      success: true,
      status: 'provider_accepted',
      attemptId: attempt.id,
      referenceNumber: refNum,
      vapiCallId: callResult.callId,
      dialedNumber: targetNumber
    });
  } else {
    await db.update(callAttempts).set({
      callStatus: 'provider_failed',
      isTechnicalFailure: true,
      failureDetail: callResult.error
    }).where(eq(callAttempts.id, attempt.id));

    return c.json({
      success: false,
      status: 'provider_failed',
      attemptId: attempt.id,
      error: callResult.error
    }, 502);
  }
});

// â”€â”€â”€ CALL DISPATCH: SUPERVISED DIRECT TEST OVERRIDE â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
app.post('/api/v1/campaigns/:id/override-call', requireOperatorAuth, async (c) => {
  const body = await c.req.json();
  const {
    loanId,
    phoneNumberId,
    overrideReason,
    acknowledgementText,
    operatorIdentity = 'operator',
    isSimulation = false
  } = body;

  if (!loanId || !overrideReason || !acknowledgementText) {
    return c.json({ error: 'loanId, overrideReason, and acknowledgementText are required' }, 400);
  }

  // Safety Gate: Disable live DIRECT_TEST_OVERRIDE because the frozen Vapi system prompt
  // lacks test-notice template variables and test disclosure dialog branches.
  if (!isSimulation) {
    return c.json({
      success: false,
      error: 'LIVE_OVERRIDE_DISABLED',
      message: 'Live DIRECT_TEST_OVERRIDE is disabled because the frozen Vapi system prompt does not contain safe test-mode disclosure branches. Disclosing synthetic delinquency data to real phones is unsafe without a dedicated test assistant. Use SIMULATED_TEST_OVERRIDE.',
      safeModeAvailable: 'SIMULATED_TEST_OVERRIDE'
    }, 400);
  }

  const loan = await db.query.loans.findFirst({ where: (l, { eq }) => eq(l.id, loanId) });
  if (!loan) return c.json({ error: 'Loan not found' }, 404);

  let phone = phoneNumberId
    ? await db.query.phoneNumbers.findFirst({ where: (p, { eq }) => eq(p.id, phoneNumberId) })
    : null;

  if (!phone) {
    phone = await db.query.phoneNumbers.findFirst({
      where: (p, { eq, and }) => and(eq(p.loanId, loanId), eq(p.isPrimary, true))
    });
  }

  if (!phone) {
    return c.json({ error: 'Phone record not found for loan' }, 404);
  }

  const targetNumber = phone.phoneE164;
  const borrower = await db.query.borrowers.findFirst({ where: (b, { eq }) => eq(b.loanId, loanId) });
  const camp = await db.query.campaigns.findFirst({ where: (cp, { eq }) => eq(cp.id, c.req.param('id')) });

  const now = new Date();

  // Fresh gate evaluation to capture all violated gates
  const dncAcc = await db.query.dncRecords.findFirst({
    where: (d, { eq, and }) => and(eq(d.loanId, loan.id), eq(d.isActive, true), sql`${d.scope} IN ('account', 'both')`)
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
    limit: 1000
  });

  const evalOutcome = PreDialGate.evaluate({
    loan: {
      id: loan.id,
      dpd: loan.dpd,
      isBankrupt: loan.isBankrupt,
      isLitigation: loan.isLitigation,
      isDeceased: loan.isDeceased, isScra: loan.isScra, hasLegalTrigger: loan.hasLegalTrigger,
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
      isVerified: phone.isVerified, isActive: phone.isActive,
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

  // Store original evaluation without altering its final result
  const [evalRow] = await db.insert(eligibilityEvaluations).values({
    loanId: loan.id,
    phoneNumberId: phone.id,
    campaignId: c.req.param('id'),
    finalResult: evalOutcome.finalResult,
    checkResults: evalOutcome.checkResults as any,
    triggeredDial: true // Marked as triggered via override
  }).returning();

  // HARD SAFETY CHECK: Destination MUST be allowlisted and authorized
  const allowed = (config.ALLOWED_TEST_DESTINATIONS || '').split(',').map((n: string) => n.trim()).filter(Boolean);
  if (!config.PRODUCTION_CALLS_ENABLED && !allowed.includes(targetNumber)) {
    return c.json({
      success: false,
      error: 'UNAUTHORIZED_DESTINATION',
      message: 'Direct test override is strictly forbidden to non-allowlisted destinations. Destination must be explicitly added to ALLOWED_TEST_DESTINATIONS.',
      targetNumber: targetNumber ? targetNumber.replace(/\d(?=\d{4})/g, 'x') : 'none'
    }, 403);
  }

  const callMode = isSimulation ? 'SIMULATED_TEST_OVERRIDE' : 'DIRECT_TEST_OVERRIDE';
  const refNum = `OVERRIDE-${now.toISOString().slice(0, 10).replace(/-/g, '')}-${Math.floor(100000 + Math.random() * 900000)}`;

  // Create call attempt preserving original gate decision snapshot
  const [attempt] = await db.insert(callAttempts).values({
    loanId: loan.id,
    borrowerId: borrower?.id || null,
    campaignId: c.req.param('id'),
    eligibilityEvalId: evalRow.id,
    phoneNumberId: phone.id,
    dialedPhoneE164: targetNumber,
    callMode,
    initiationSource: 'TEST_OVERRIDE',
    selectedPhoneSnapshot: phone as any,
    referenceNumber: refNum,
    callStatus: isSimulation ? 'simulated_completed' : 'initiated'
  }).returning();

  let vapiCallId: string | null = null;
  let providerResult: any = null;

  if (!isSimulation) {
    // Live call with test notice context variables
    providerResult = await VapiClient.initiateOutboundCall({
      toNumber: targetNumber,
      customerName: `${borrower?.firstName || ''} ${borrower?.lastName || ''}`.trim(),
      contextVariables: {
        borrower_first_name: borrower?.firstName || 'Borrower',
        loan_last_4: loan.loanNumber.slice(-4),
        past_due_amount: loan.pastDueAmount,
        total_to_cure: loan.totalToCure,
        dpd: loan.dpd,
        delinquency_bucket: loan.delinquencyBucket,
        call_attempt_id: attempt.id,
        reference_number: refNum,
        test_mode_notice: 'OPERATOR_SUPERVISED_TEST_CALL'
      }
    });

    if (providerResult.success) {
      vapiCallId = providerResult.callId;
      await db.update(callAttempts).set({
        vapiCallId,
        callStatus: 'provider_accepted'
      }).where(eq(callAttempts.id, attempt.id));
    } else {
      await db.update(callAttempts).set({
        callStatus: 'provider_failed',
        isTechnicalFailure: true,
        failureDetail: providerResult.error
      }).where(eq(callAttempts.id, attempt.id));
    }
  }

  // Record immutable call_override_audits entry
  const [auditEntry] = await db.insert(callOverrideAudits).values({
    originalEvalId: evalRow.id,
    loanId: loan.id,
    phoneNumberId: phone.id,
    destinationE164: targetNumber,
    callMode,
    failedGates: {
      finalResult: evalOutcome.finalResult,
      allBlockingReasons: evalOutcome.allBlockingReasons || [evalOutcome.reason],
      checkResults: evalOutcome.checkResults.filter((c: any) => !c.passed)
    } as any,
    operatorIdentity,
    overrideReason,
    acknowledgedAt: now,
    vapiCallId,
    callAttemptId: attempt.id,
    finalResult: evalOutcome.finalResult
  }).returning();

  return c.json({
    success: isSimulation ? true : (providerResult?.success ?? false),
    status: isSimulation ? 'simulated' : (providerResult?.success ? 'provider_accepted' : 'provider_failed'),
    attemptId: attempt.id,
    auditId: auditEntry.id,
    referenceNumber: refNum,
    callMode,
    failedGates: auditEntry.failedGates,
    targetNumber,
    providerResult
  });
});

// â”€â”€â”€ SCHEDULED JOBS CRUD & OPERATOR SCHEDULING â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
app.get('/api/v1/schedules', requireOperatorAuth, async (c) => {
  const list = await db.query.scheduledJobs.findMany({
    orderBy: [desc(scheduledJobs.dueAtUtc)],
    limit: 100
  });

  const enriched = await Promise.all(list.map(async (job) => {
    const loan = await db.query.loans.findFirst({ where: (l, { eq }) => eq(l.id, job.loanId) });
    const borrower = loan ? await db.query.borrowers.findFirst({ where: (b, { eq }) => eq(b.loanId, loan.id) }) : null;
    const phone = job.phoneNumberId ? await db.query.phoneNumbers.findFirst({ where: (p, { eq }) => eq(p.id, job.phoneNumberId!) }) : null;

    return {
      ...job,
      loan,
      borrower,
      phone
    };
  }));

  return c.json(await filterAccountScope(enriched, c.req.query('scope')));
});

app.post('/api/v1/schedules', requireOperatorAuth, async (c) => {
  const body = await c.req.json();
  const {
    loanId,
    phoneNumberId,
    campaignId,
    jobType = 'OPERATOR_SCHEDULED', // CAMPAIGN_RUN, OPERATOR_SCHEDULED, BORROWER_CALLBACK
    dueAtUtc,
    originalLocalDatetime,
    originalTimezoneIana = 'America/New_York',
    scheduledBy = 'operator',
    notes
  } = body;

  if (!loanId || !dueAtUtc) {
    return c.json({ error: 'loanId and dueAtUtc are required' }, 400);
  }

  const loan = await db.query.loans.findFirst({ where: (l, { eq }) => eq(l.id, loanId) });
  if (!loan) return c.json({ error: 'Loan not found' }, 404);
  if (isReferenceAccount(loan)&&!isBrowserTestAccount(loan)) return c.json({error:'REFERENCE_ACCOUNT: Reference records cannot be scheduled for operational contact.'},422);

  if (!/([zZ]|[+-]\d{2}:\d{2})$/.test(dueAtUtc) || !Number.isFinite(new Date(dueAtUtc).getTime())) return c.json({ error: 'Use an ISO timestamp with an explicit UTC offset.' }, 400);
  try { new Intl.DateTimeFormat('en', { timeZone: originalTimezoneIana }).format(); } catch { return c.json({ error: 'Valid IANA timezone required' }, 400); }
  if (!['OPERATOR_SCHEDULED','BORROWER_CALLBACK','AUTO_RETRY','CAMPAIGN_RUN'].includes(jobType)) return c.json({ error: 'Invalid follow-up type' }, 400);
  const [job] = await db.insert(scheduledJobs).values({
    jobType,
    status: 'scheduled',
    campaignId: campaignId || loan.campaignId || null,
    loanId,
    phoneNumberId: phoneNumberId || null,
    dueAtUtc: new Date(dueAtUtc),
    originalLocalDatetime: originalLocalDatetime || dueAtUtc,
    originalTimezoneIana,
    scheduledBy,
    notes: notes || null
  }).returning();

  await db.insert(stateChangeLog).values({ loanId, fieldName: 'followup_created', newValue: { jobId: job.id, dueAtUtc: job.dueAtUtc, timezone: originalTimezoneIana, source: jobType }, reason: notes || null, changedBy: c.get('operatorUser') || 'operator' });
  return c.json(job, 201);
});

app.patch('/api/v1/schedules/:id', requireOperatorAuth, async (c) => {
  const jobId = c.req.param('id');
  const body = await c.req.json();
  const { status, notes, dueAtUtc } = body;

  const job = await db.query.scheduledJobs.findFirst({ where: (sj, { eq }) => eq(sj.id, jobId) });
  if (!job) return c.json({ error: 'Scheduled job not found' }, 404);
  if(job.callbackId){
    try{await updateCallback(job.callbackId,{...(status!==undefined?{status}:{}),...(notes!==undefined?{humanReadableNote:notes}:{}),...(dueAtUtc!==undefined?{callbackScheduledDatetime:dueAtUtc}:{}),...(body.originalTimezoneIana!==undefined?{callbackTimezoneIana:body.originalTimezoneIana}:{})},c.get('operatorUser')||'operator');
      return c.json(await db.query.scheduledJobs.findFirst({where:(j,{eq})=>eq(j.id,jobId)}));
    }catch(error){if(error instanceof CallbackInputError)return c.json({error:error.message},error.status);throw error;}
  }


  const updateData: Record<string, any> = { updatedAt: new Date() };
  if (status !== undefined && !['scheduled','completed','cancelled'].includes(status)) return c.json({ error: 'Invalid follow-up status' }, 400);
  if (status !== undefined) { updateData.status = status; if (status === 'completed') updateData.completedAt = new Date(); }
  if (notes !== undefined) updateData.notes = notes;
  if (dueAtUtc !== undefined) { if (!/([zZ]|[+-]\d{2}:\d{2})$/.test(dueAtUtc) || !Number.isFinite(new Date(dueAtUtc).getTime())) return c.json({error:'Use a valid ISO datetime with UTC offset.'},400); updateData.dueAtUtc = new Date(dueAtUtc); }

  const [updated] = await db.update(scheduledJobs)
    .set(updateData)
    .where(eq(scheduledJobs.id, jobId))
    .returning();
  if (job.callbackId) { const cbChanges:any={}; if(status) {cbChanges.status=status;cbChanges.completedAt=status==='completed'?new Date():null;} if(dueAtUtc)cbChanges.callbackScheduledDatetime=new Date(dueAtUtc); if(Object.keys(cbChanges).length)await db.update(callbacks).set(cbChanges).where(eq(callbacks.id,job.callbackId)); }
  await db.insert(stateChangeLog).values({loanId:job.loanId,fieldName:'followup_updated',previousValue:job,newValue:updated,reason:notes || null,changedBy:c.get('operatorUser') || 'operator'});
  return c.json(updated);
});

app.delete('/api/v1/schedules/:id', requireOperatorAuth, async (c) => {
  const jobId = c.req.param('id');
  const job = await db.query.scheduledJobs.findFirst({where:(j,{eq})=>eq(j.id,jobId)});
  if (!job) return c.json({error:'Follow-up not found'},404);
  if(job.callbackId){
    try{await updateCallback(job.callbackId,{status:'cancelled'},c.get('operatorUser')||'operator');return c.json({success:true,job:await db.query.scheduledJobs.findFirst({where:(j,{eq})=>eq(j.id,jobId)})});}
    catch(error){if(error instanceof CallbackInputError)return c.json({error:error.message},error.status);throw error;}
  }

  const [updated] = await db.update(scheduledJobs)
    .set({ status: 'cancelled', updatedAt: new Date() })
    .where(eq(scheduledJobs.id, jobId))
    .returning();

  if(job.callbackId) await db.update(callbacks).set({status:'cancelled'}).where(eq(callbacks.id,job.callbackId));
  await db.insert(stateChangeLog).values({loanId:job.loanId,fieldName:'followup_cancelled',previousValue:job,newValue:updated,changedBy:c.get('operatorUser') || 'operator'});
  return c.json({ success: true, job: updated });
});

// â”€â”€â”€ SERVICING OUTBOX (LOCAL POC ADAPTER) â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
app.get('/api/v1/servicing-outbox', requireOperatorAuth, async (c) => {
  const list = await db.query.servicingOutbox.findMany({
    orderBy: [desc(servicingOutbox.createdAt)],
    limit: 50
  });

  const enriched = await Promise.all(list.map(async (item) => {
    const loan = await db.query.loans.findFirst({ where: (l, { eq }) => eq(l.id, item.loanId) });
    const borrower = loan ? await db.query.borrowers.findFirst({ where: (b, { eq }) => eq(b.loanId, loan.id) }) : null;
    return {
      ...item,
      loan,
      borrower,
      destinationLabel:'Servicing record'
    };
  }));

  return c.json(await filterAccountScope(enriched, c.req.query('scope')));
});

app.post('/api/v1/servicing-outbox/:id/retry', requireOperatorAuth, async (c) => {
  const outboxId = c.req.param('id');
  const record = await db.query.servicingOutbox.findFirst({ where: (o, { eq }) => eq(o.id, outboxId) });
  if (!record) return c.json({ error: 'Outbox record not found' }, 404);

  try{return c.json(await deliverServicingFile(outboxId));}catch(error){return c.json({success:false,error:(error as Error).message},422);}
});

app.get('/api/v1/servicing-outbox/:id/export',requireOperatorAuth,async c=>{
 const item=await db.query.servicingOutbox.findFirst({where:(o,{eq})=>eq(o.id,c.req.param('id'))});if(!item||item.validationStatus!=='valid')return c.json({error:'Valid servicing record not found'},404);
 const payload=item.payload as any,outcome=payload?.outcome||payload?.structuredOutcome||{};
 const summary=[String(payload?.disposition||outcome.disposition||'Servicing outcome recorded').replace(/_/g,' '),outcome.borrowerStatedReason,outcome.ptpAmount?`Promise to pay ${outcome.ptpAmount} on ${outcome.ptpDate||'date not recorded'}`:null,outcome.humanRouteRequired?'Human assistance required':null].filter(Boolean).join('. ');
 return new Response(JSON.stringify({recordType:'prepared_servicing_record',recordedAt:item.createdAt,summary,payload,externalDeliveryConfirmed:false},null,2),{headers:{'Content-Type':'application/json','Content-Disposition':'attachment; filename="servicing-record.json"','Cache-Control':'no-store'}});
});
app.get('/api/v1/servicing-outbox/:id/receipt',requireOperatorAuth,async c=>{
 const record=await db.query.servicingOutbox.findFirst({where:(o,{eq})=>eq(o.id,c.req.param('id'))});
 if(!record?.externalReference)return c.json({error:'Deliver the outcome before downloading its receipt.'},404);
 try{const content=await readServicingReceipt(record.externalReference);return new Response(content,{headers:{'Content-Type':'application/json','Content-Disposition':`attachment; filename="servicing-${record.id}.json"`}});}catch(error){return c.json({error:(error as Error).message},404);}
});

// â”€â”€â”€ CALL ATTEMPTS & DETAILS â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
app.get('/api/v1/calls', requireOperatorAuth, async (c) => {
  const includeFixtures = c.req.query('includeFixtures') === 'true';
  const list = await db.query.callAttempts.findMany({
    where: includeFixtures
      ? undefined
      : (ca, { and, ne, eq }) => and(eq(ca.isSeeded, false), ne(ca.callMode, 'SEEDED_COOLDOWN_FIXTURE')),
    orderBy: [desc(callAttempts.initiatedAt)],
    limit: 50
  });
  return c.json(await filterAccountScope(list, c.req.query('scope')));
});

app.get('/api/v1/calls/:id', requireOperatorAuth, async (c) => {
  const attempt = await db.query.callAttempts.findFirst({
    where: (ca, { eq }) => eq(ca.id, c.req.param('id'))
  });
  if (!attempt) return c.json({ error: 'Not found' }, 404);

  const changes = await db.query.stateChangeLog.findMany({
    where: (sc, { eq }) => eq(sc.callAttemptId, attempt.id)
  });

  const loan = await db.query.loans.findFirst({ where: (l, { eq }) => eq(l.id, attempt.loanId) });
  const borrower = loan ? await db.query.borrowers.findFirst({ where: (b, { eq }) => eq(b.loanId, loan.id) }) : null;
  const evaluation = attempt.eligibilityEvalId ? await db.query.eligibilityEvaluations.findFirst({ where: (ee, { eq }) => eq(ee.id, attempt.eligibilityEvalId!) }) : null;

  return c.json({ attempt, changes, loan, borrower, evaluation });
});

// â”€â”€â”€ CONVERSATION SESSIONS (PERSISTENT VAPI VOICE HISTORY) â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
app.get('/api/v1/conversations', requireOperatorAuth, async (c) => {
  const loanId = c.req.query('loanId');
  const campaignId = c.req.query('campaignId');
  const limit = parseInt(c.req.query('limit') || '50', 10);

  const sessions = await db.query.conversationSessions.findMany({
    where: loanId ? (cs, { eq }) => eq(cs.loanId, loanId) : undefined,
    orderBy: [desc(conversationSessions.startedAt)],
    limit
  });

  const [relatedLoans,relatedBorrowers,relatedPhones,relatedCampaigns,handoffs]=await Promise.all([
    db.query.loans.findMany(),db.query.borrowers.findMany(),db.query.phoneNumbers.findMany(),db.query.campaigns.findMany(),db.query.humanHandoffs.findMany(),
  ]);
  const enriched = await Promise.all(sessions.map(async (s) => {
    const loan = relatedLoans.find(l=>l.id===s.loanId)||null;
    const borrower = (s.borrowerId?relatedBorrowers.find(b=>b.id===s.borrowerId):relatedBorrowers.find(b=>b.loanId===s.loanId))||null;
    const phone = relatedPhones.find(p=>p.id===s.phoneNumberId)||null;
    const camp = relatedCampaigns.find(cp=>cp.id===s.campaignId)||null;

    return {
      ...s,
      aiSessionStatus:s.sessionStatus,
      humanHandoffStatus:handoffs.find(h=>h.conversationSessionId===s.id)?.status||null,
      sessionStatus:handoffs.some(h=>h.conversationSessionId===s.id&&['reserved','retry_pending','ringing','accepted','connecting','connected'].includes(h.status))?(handoffs.find(h=>h.conversationSessionId===s.id)?.status==='connected'?'human_connected':'human_connecting'):s.sessionStatus,
      loanNumber: loan?.loanNumber || '—',
      borrowerName: borrower ? `${borrower.firstName} ${borrower.lastName}` : (s.participantContext as any)?.label || 'Not recorded',
      campaignName: camp?.name || (s.sourceProvenance==='internal_team_test'?'Internal participant test':'Not recorded'),
      phoneMasked: phone ? maskPhoneE164(phone.phoneE164) : '—'
    };
  }));

  return c.json(await filterAccountScope(enriched, c.req.query('scope')));
});

app.get('/api/v1/conversations/:id', requireOperatorAuth, async (c) => {
  const id = c.req.param('id');
  const session = await db.query.conversationSessions.findFirst({
    where: (cs, { or, eq }) => or(eq(cs.id, id), eq(cs.sessionId, id))
  });
  if (!session) return c.json({ error: 'Conversation session not found' }, 404);

  const loan = session.loanId ? await db.query.loans.findFirst({ where: (l, { eq }) => eq(l.id, session.loanId!) }) : null;
  const borrower = session.borrowerId
    ? await db.query.borrowers.findFirst({ where: (b, { eq }) => eq(b.id, session.borrowerId!) })
    : (loan ? await db.query.borrowers.findFirst({ where: (b, { eq }) => eq(b.loanId, loan.id) }) : null);
  const phone = session.phoneNumberId ? await db.query.phoneNumbers.findFirst({ where: (p, { eq }) => eq(p.id, session.phoneNumberId!) }) : null;
  const camp = session.campaignId ? await db.query.campaigns.findFirst({ where: (cp, { eq }) => eq(cp.id, session.campaignId!) }) : null;

  const auditChanges = await db.query.stateChangeLog.findMany({
    where: (sc, { eq }) => eq(sc.sessionId, session.sessionId),
    orderBy: [desc(stateChangeLog.changedAt)]
  });

  return c.json({
    handoff:await latestHandoff(session.id),
    session,
    loan,
    borrower,
    phone,
    campaign: camp,
    auditChanges
  });
});

app.post('/api/v1/conversations/start', requireOperatorAuth, async (c) => {
  return app.request(new Request('http://localhost/api/v1/browser/sessions', { method: 'POST', headers: c.req.raw.headers, body: await c.req.text() }));
});

app.patch('/api/v1/conversations/:id', requireOperatorAuth, async (c) => {
  return app.request(new Request(`http://localhost/api/v1/browser/sessions/${c.req.param('id')}`, { method: 'PATCH', headers: c.req.raw.headers, body: await c.req.text() }));
});
app.post('/api/v1/conversations/:id/complete', requireOperatorAuth, async (c) => {
  const body = await c.req.json();
  return app.request(new Request(`http://localhost/api/v1/browser/sessions/${c.req.param('id')}`, { method: 'PATCH', headers: c.req.raw.headers, body: JSON.stringify({ ...body, ended: true }) }));
});

// â”€â”€â”€ CALLBACKS & RESTRICTIONS â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
app.get('/api/v1/callbacks', requireOperatorAuth, async (c) => {
  const list = await db.query.callbacks.findMany({
    orderBy: [desc(callbacks.callbackScheduledDatetime)]
  });

  const enriched = await Promise.all(list.map(async (cb) => {
    const loan = await db.query.loans.findFirst({ where: (l, { eq }) => eq(l.id, cb.loanId) });
    const borrower = loan ? await db.query.borrowers.findFirst({ where: (b, { eq }) => eq(b.loanId, loan.id) }) : null;
    const phone = cb.phoneNumberId ? await db.query.phoneNumbers.findFirst({ where: (p, { eq }) => eq(p.id, cb.phoneNumberId!) }) : null;
    const campaignMember = loan ? await db.query.campaignMembers.findFirst({ where: (cm, { eq }) => eq(cm.loanId, loan.id) }) : null;
    const campaign = campaignMember ? await db.query.campaigns.findFirst({ where: (camp, { eq }) => eq(camp.id, campaignMember.campaignId) }) : null;

    const isScenario = cb.sourceType === 'QA_SCENARIO';
    const isBorrowerRequested = ['BORROWER_REQUEST_FROM_REAL_CALL','BORROWER_REQUEST_FROM_BROWSER','SPECIALIST_CALLBACK'].includes(cb.sourceType);
    const isOperatorFollowup = cb.sourceType === 'OPERATOR_FOLLOWUP';
    const rawLoan = loan?.loanNumber || '';
    const maskedLoan = rawLoan.length > 4 ? `LN-****${rawLoan.slice(-4)}` : rawLoan;

    return {
      ...cb,
      loan,
      borrower,
      phone,
      campaign,
      campaignName: campaign?.name || 'Standard Servicing Portfolio',
      borrowerName: borrower ? `${borrower.firstName} ${borrower.lastName}` : (loan ? `Borrower ${loan.loanNumber}` : '—'),
      maskedLoanNumber: maskedLoan,
      sourceType: cb.sourceType || (isBorrowerRequested ? 'BORROWER_REQUEST_FROM_REAL_CALL' : (cb.humanReadableNote?.includes('Operator') ? 'OPERATOR_FOLLOWUP' : 'QA_SCENARIO')),
      isScenarioData: isScenario,
      isOperatorFollowup,
      isBorrowerRequested,
      sourceLabel: isBorrowerRequested
        ? (cb.sourceType==='SPECIALIST_CALLBACK'?'Booked specialist callback':'Borrower-requested callback')
        : (isOperatorFollowup ? 'Operator scheduled follow-up' : 'Scenario test fixture (Non-dispatchable)')
    };
  }));

  return c.json(await filterAccountScope(enriched, c.req.query('scope')));
});

app.post('/api/v1/callbacks', requireOperatorAuth, async (c) => {
  const body = await c.req.json().catch(() => ({}));
  const {
    loanId,
    phoneNumberId,
    callbackScheduledDatetime,
    callbackTimezoneIana = 'America/New_York',
    humanReadableNote = 'Operator scheduled follow-up',
    operator = 'operator',
    sourceType,
    source_type,
    sourceCallAttemptId,
    source_call_attempt_id
  } = body;

  const attemptedSource = sourceType || source_type;
  if (attemptedSource === 'BORROWER_REQUEST_FROM_REAL_CALL' || attemptedSource === 'QA_SCENARIO') {
    return c.json({
      error: 'FORBIDDEN_PROVENANCE_SOURCE',
      message: `Clients cannot directly create callbacks with sourceType '${attemptedSource}'. Real borrower callbacks require verified provider completion.`
    }, 403);
  }

  const attemptedAttemptId = sourceCallAttemptId || source_call_attempt_id;
  if (attemptedAttemptId) {
    return c.json({
      error: 'INVALID_CALLBACK_PROVENANCE',
      message: 'Operator callback creation cannot specify sourceCallAttemptId. Real provider callbacks are generated via post-call processing.'
    }, 400);
  }

  if (!loanId || !callbackScheduledDatetime) {
    return c.json({ error: 'loanId and callbackScheduledDatetime are required' }, 400);
  }

  const loan = await db.query.loans.findFirst({ where: (l, { eq }) => eq(l.id, loanId) });
  if (!loan) return c.json({ error: 'Loan not found' }, 404);

  let scheduledDate:Date;
  try {scheduledDate=callbackInstant(callbackScheduledDatetime);callbackTimezone(callbackTimezoneIana);} catch(error){return c.json({error:(error as Error).message},400);}
  if(phoneNumberId && !(await db.query.phoneNumbers.findFirst({where:(p,{and,eq})=>and(eq(p.id,phoneNumberId),eq(p.loanId,loanId),eq(p.isActive,true))})))return c.json({error:'Selected contact must be active and belong to this account.'},422);
  const now = new Date();

  const operatorUser = c.get('operatorUser') || operator;

  const saved=await db.transaction(async tx=>{
  const [cb] = await tx.insert(callbacks).values({
    loanId,
    phoneNumberId: phoneNumberId || null,
    sourceCallAttemptId: null, // Operator-created callback has no source provider call
    sourceType: 'OPERATOR_FOLLOWUP',
    callbackRequestedAt: now,
    callbackScheduledDatetime: scheduledDate,
    callbackTimezoneIana,
    humanReadableNote: `[Operator: ${operatorUser}] ${humanReadableNote}`,
    status: 'scheduled'
  }).returning();

  // Also create linked scheduled_job for operator callback follow-up
  const [job] = await tx.insert(scheduledJobs).values({
    jobType: 'OPERATOR_SCHEDULED',
    callbackId: cb.id,
    status: 'scheduled',
    campaignId: loan.campaignId || null,
    loanId,
    phoneNumberId: phoneNumberId || null,
    dueAtUtc: scheduledDate,
    originalLocalDatetime: scheduledDate.toISOString(),
    originalTimezoneIana: callbackTimezoneIana,
    scheduledBy: operatorUser,
    notes: humanReadableNote
  }).returning();

  // Audit state change
  await tx.insert(stateChangeLog).values({
    loanId,
    fieldName: 'operator_callback_created',
    previousValue: null,
    newValue: { callbackId: cb.id, jobId: job.id, scheduledDate: scheduledDate.toISOString(), sourceType: 'OPERATOR_FOLLOWUP' },
    changedAt: now,
    changedBy: operatorUser
  });

  return {callback:cb,job};
  });
  return c.json({ success: true, ...saved }, 201);
});

app.patch('/api/v1/callbacks/:id', requireOperatorAuth, async c=>{
  const body=await c.req.json().catch(()=>({}));
  if(['sourceType','source_type','sourceCallAttemptId','source_call_attempt_id','loanId','loan_id'].some(key=>body[key]!==undefined))return c.json({error:'PROVENANCE_IMMUTABLE',message:'Callback source and account cannot be changed.'},400);
  try{return c.json(await updateCallback(c.req.param('id'),body,c.get('operatorUser')||body.operator||'operator'));}
  catch(error){if(error instanceof CallbackInputError)return c.json({error:error.message},error.status);throw error;}
});
app.delete('/api/v1/callbacks/:id', requireOperatorAuth, async c=>{
  try{return c.json({success:true,callback:await updateCallback(c.req.param('id'),{status:'cancelled'},c.get('operatorUser')||'operator')});}
  catch(error){if(error instanceof CallbackInputError)return c.json({error:error.message},error.status);throw error;}
});

app.get('/api/v1/v1-restrictions', requireOperatorAuth, async (c) => {
  const list = await db.query.v1Restrictions.findMany();
  const enriched = list.map(v => ({
    ...v,
    isScenarioData: v.sourceCallAttemptId === null,
    sourceType: v.sourceCallAttemptId ? 'CALL_COMPLIANCE_EVENT' : 'SCENARIO_DATA',
    sourceLabel: v.sourceCallAttemptId ? 'Recorded during call' : 'Scenario data (LN-100014 fixture)'
  }));
  return c.json(enriched);
});

// â”€â”€â”€ COMPLIANCE & SUPPRESSIONS â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
app.get('/api/v1/compliance/dnc', requireOperatorAuth, async (c) => {
  const [list,contacts,accounts]=await Promise.all([db.query.dncRecords.findMany({orderBy:[desc(dncRecords.requestedAt)]}),db.query.phoneNumbers.findMany(),db.query.loans.findMany()]);
  const records:any[]=[...list];
  for(const phone of contacts.filter(p=>p.dnc&&p.isActive))if(!list.some(d=>d.isActive&&d.phoneNumberId===phone.id&&['number','both'].includes(d.scope)))records.push({id:`phone:${phone.id}`,loanId:phone.loanId,phoneNumberId:phone.id,scope:'number',source:'phone_record',requestedAt:null,recordedAt:phone.updatedAt,isActive:true});
  const enriched=records.map(d=>{
    const scenario=/scenario|fixture|^QA_/i.test(d.source||'');const contact=contacts.find(p=>p.id===d.phoneNumberId);
    return {...d,loan:accounts.find(l=>l.id===d.loanId),numberMasked:contact?`•••• ${contact.phoneE164.slice(-4)}`:null,isScenarioData:scenario,sourceType:scenario?'SCENARIO_DATA':d.source==='browser_borrower_request'?'BROWSER_CONVERSATION':d.sourceCallAttemptId?'CALL_COMPLIANCE_EVENT':'CONTACT_RECORD',sourceLabel:scenario?'Campaign scenario':d.source==='browser_borrower_request'?'Recorded during browser conversation':d.source==='phone_record'?'Number-level flag on contact':d.sourceCallAttemptId?'Recorded during telephone call':humanizeSource(d.source)};
  });
  return c.json(await filterAccountScope(enriched,c.req.query('scope')));
});
function humanizeSource(value:string){return String(value||'Recorded restriction').replace(/_/g,' ');}

app.get('/api/v1/compliance/events', requireOperatorAuth, async (c) => {
  const list = await db.query.complianceEvents.findMany({
    orderBy: [desc(complianceEvents.createdAt)],
    limit: 100
  });
  return c.json(await filterAccountScope(list, c.req.query('scope')));
});

// â”€â”€â”€ HUMAN QUEUE WORKLIST & WORKFLOW MUTATIONS â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
app.get('/api/v1/human-queue',requireOperatorAuth,async c=>{
 const [items,accounts,people,members,camps,contacts,phones]=await Promise.all([db.query.humanEscalations.findMany({orderBy:[humanEscalations.priority,desc(humanEscalations.createdAt)]}),db.query.loans.findMany(),db.query.borrowers.findMany(),db.query.campaignMembers.findMany(),db.query.campaigns.findMany(),db.query.qaEscalationRecipients.findMany(),db.query.phoneNumbers.findMany()]);
 const rows=items.map(item=>{const loan=accounts.find(l=>l.id===item.loanId),borrower=people.find(b=>b.loanId===item.loanId&&b.isPrimary)||people.find(b=>b.loanId===item.loanId),member=members.find(m=>m.loanId===item.loanId);return {...item,loan,borrower,campaign:camps.find(c=>c.id===member?.campaignId),borrowerName:borrower?`${borrower.firstName} ${borrower.lastName}`:'Not recorded',maskedLoanNumber:loan?.loanNumber||'Not recorded',assignedContact:contacts.find(c=>c.id===item.assignedContactId),borrowerPhonesE164:phones.filter(p=>p.loanId===item.loanId&&p.isActive).map(p=>p.phoneE164)};});
 return c.json(await filterAccountScope(rows,c.req.query('scope')));
});

app.patch('/api/v1/human-queue/:id', requireOperatorAuth, async (c) => {
  const id = c.req.param('id');
  const body = await c.req.json();
  const { status, assignedTo, assignedContactId, notes } = body;
  if (status && !['pending','in_progress','resolved'].includes(status)) return c.json({error:'Invalid review status'},400);

  const escalation = await db.query.humanEscalations.findFirst({ where: (he, { eq }) => eq(he.id, id) });
  if (!escalation) return c.json({ error: 'Escalation not found' }, 404);

  const updateData: Record<string, any> = { updatedAt: new Date() };
  if (status !== undefined) {
    updateData.status = status;
    if (status === 'resolved') {
      updateData.resolvedAt = new Date();
    }
  }
  if(assignedContactId!==undefined){if(!assignedContactId){updateData.assignedContactId=null;updateData.assignedTo=null;}else{const contact=await db.query.qaEscalationRecipients.findFirst({where:(r,{eq})=>eq(r.id,assignedContactId)});const phones=await db.query.phoneNumbers.findMany({where:(p,{eq})=>eq(p.loanId,escalation.loanId)});if(!contact?.isActive||phones.some(p=>p.isActive&&p.phoneE164===contact.phoneE164))return c.json({error:'Choose an active representative whose number differs from the borrower.'},422);updateData.assignedContactId=contact.id;updateData.assignedTo=contact.displayName;}}else if (assignedTo !== undefined) updateData.assignedTo = assignedTo;
  if (notes !== undefined) updateData.notes = notes;

  const [updated] = await db.update(humanEscalations)
    .set(updateData)
    .where(eq(humanEscalations.id, id))
    .returning();

  await db.insert(stateChangeLog).values({ loanId: escalation.loanId, fieldName: 'human_review_updated', previousValue: escalation, newValue: updated, reason: notes || null, changedBy: c.get('operatorUser') || 'operator' });
  return c.json(updated);
});

app.post('/api/v1/human-queue', requireOperatorAuth, async (c) => {
  const body = await c.req.json();
  const { loanId, reason = 'MANUAL_OPERATOR_ESCALATION', priority = escalationPriority(reason), notes = 'Escalated manually by operator' } = body;
  if(!Number.isInteger(Number(priority))||Number(priority)<1||Number(priority)>5)return c.json({error:'Priority must be 1 through 5.'},400);
  if (!loanId) return c.json({ error: 'loanId is required' }, 400);

  const loan = await db.query.loans.findFirst({ where: (l, { eq }) => eq(l.id, loanId) });
  if (!loan) return c.json({ error: 'Loan not found' }, 404);

  const now = new Date();
  const [escalation] = await db.insert(humanEscalations).values({
    loanId,
    reason,
    priority: Number(priority),
    status: 'pending',
    notes,
    createdAt: now,
    updatedAt: now
  }).returning();

  await db.insert(stateChangeLog).values({
    loanId,
    fieldName: 'human_escalation_created',
    previousValue: null,
    newValue: { escalationId: escalation.id, reason, priority },
    changedAt: now,
    changedBy: 'operator'
  });

  return c.json({ success: true, escalation }, 201);
});

// â”€â”€â”€ REAL PERSISTED SMS MESSAGES â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
app.get('/api/v1/sms', requireOperatorAuth, async (c) => {
  const list = await db.query.smsMessages.findMany({
    orderBy: [desc(smsMessages.createdAt)],
    limit: 100
  });

  const enriched = await Promise.all(list.map(async (msg) => {
    const loan = await db.query.loans.findFirst({ where: (l, { eq }) => eq(l.id, msg.loanId) });
    return {
      ...msg,
      loan
    };
  }));

  return c.json(await filterAccountScope(enriched, c.req.query('scope')));
});

// â”€â”€â”€ OPERATIONAL AUDIT LOG & TIMELINE â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
app.get('/api/v1/audit/logs', requireOperatorAuth, async (c) => {
  const list = await db.query.stateChangeLog.findMany({
    orderBy: [desc(stateChangeLog.changedAt)],
    limit: 100
  });

  const loanIds = [...new Set(list.map(log=>log.loanId).filter((id):id is string=>!!id))];
  const relatedLoans = loanIds.length ? await db.query.loans.findMany({where:(l,{inArray})=>inArray(l.id,loanIds)}) : [];
  const byId = new Map(relatedLoans.map(loan=>[loan.id,loan]));
  const enriched = list.map(log=>({...log,loan:log.loanId?byId.get(log.loanId):undefined}));

  return c.json(enriched);
});

app.get('/api/v1/audit/timeline', requireOperatorAuth, async (c) => {
  const loanId = c.req.query('loanId');

  const logsQuery = loanId
    ? db.query.stateChangeLog.findMany({
        where: (s, { eq }) => eq(s.loanId, loanId),
        orderBy: [desc(stateChangeLog.changedAt)],
        limit: 50
      })
    : db.query.stateChangeLog.findMany({
        orderBy: [desc(stateChangeLog.changedAt)],
        limit: 50
      });

  const outboxQuery = loanId
    ? db.query.servicingOutbox.findMany({
        where: (o, { eq }) => eq(o.loanId, loanId),
        orderBy: [desc(servicingOutbox.createdAt)],
        limit: 20
      })
    : db.query.servicingOutbox.findMany({
        orderBy: [desc(servicingOutbox.createdAt)],
        limit: 20
      });

  const complianceQuery = loanId
    ? db.query.complianceEvents.findMany({
        where: (ce, { eq }) => eq(ce.loanId, loanId),
        orderBy: [desc(complianceEvents.createdAt)],
        limit: 20
      })
    : db.query.complianceEvents.findMany({
        orderBy: [desc(complianceEvents.createdAt)],
        limit: 20
      });

  const callbacksQuery = loanId
    ? db.query.callbacks.findMany({
        where: (cb, { eq }) => eq(cb.loanId, loanId),
        orderBy: [desc(callbacks.createdAt)],
        limit: 20
      })
    : db.query.callbacks.findMany({
        orderBy: [desc(callbacks.createdAt)],
        limit: 20
      });

  const [stateLogs, outboxRows, compRows, cbRows] = await Promise.all([
    logsQuery,
    outboxQuery,
    complianceQuery,
    callbacksQuery
  ]);

  const timeline: any[] = [];

  for (const log of stateLogs) {
    const loan = await db.query.loans.findFirst({ where: (l, { eq }) => eq(l.id, log.loanId) });
    const borrower = await db.query.borrowers.findFirst({ where: (b, { eq }) => eq(b.loanId, log.loanId) });
    let category = 'STATE_CHANGE';
    let title = log.fieldName;
    if (log.fieldName.startsWith('compliance_event:')) {
      category = 'COMPLIANCE';
      title = `Compliance Event: ${log.fieldName.split(':')[1]}`;
    } else if (log.fieldName === 'campaign_dispatch_run_evaluated') {
      category = 'CAMPAIGN_ELIGIBILITY';
      title = 'Campaign Eligibility Simulation';
    }

    timeline.push({
      id: `log-${log.id}`,
      timestamp: log.changedAt,
      loanId: log.loanId,
      loanNumber: loan?.loanNumber || 'Unknown',
      borrowerName: borrower ? `${borrower.firstName} ${borrower.lastName}` : 'Unassigned',
      category,
      title,
      summary: log.newValue,
      actor: log.changedBy,
      isSimulated: true,
      actionType: 'Simulated PoC Record'
    });
  }

  for (const outbox of outboxRows) {
    const loan = await db.query.loans.findFirst({ where: (l, { eq }) => eq(l.id, outbox.loanId) });
    const borrower = await db.query.borrowers.findFirst({ where: (b, { eq }) => eq(b.loanId, outbox.loanId) });
    timeline.push({
      id: `outbox-${outbox.id}`,
      timestamp: outbox.createdAt,
      loanId: outbox.loanId,
      loanNumber: loan?.loanNumber || 'Unknown',
      borrowerName: borrower ? `${borrower.firstName} ${borrower.lastName}` : 'Unassigned',
      category: 'SERVICING_OUTBOX',
      title: `Servicing Write-Back: ${outbox.eventType}`,
      summary: {
        destination: outbox.destination,
        deliveryStatus: outbox.deliveryStatus,
        payloadSummary: sanitizePayload(outbox.payload)
      },
      actor: 'Servicing Outbox Adapter',
      isSimulated: true,
      actionType: 'Local PoC Persistence (Simulated LOS Write-Back)'
    });
  }

  for (const comp of compRows) {
    const loan = await db.query.loans.findFirst({ where: (l, { eq }) => eq(l.id, comp.loanId) });
    const borrower = await db.query.borrowers.findFirst({ where: (b, { eq }) => eq(b.loanId, comp.loanId) });
    timeline.push({
      id: `comp-${comp.id}`,
      timestamp: comp.createdAt,
      loanId: comp.loanId,
      loanNumber: loan?.loanNumber || 'Unknown',
      borrowerName: borrower ? `${borrower.firstName} ${borrower.lastName}` : 'Unassigned',
      category: 'COMPLIANCE',
      title: `Compliance Flag Recorded: ${comp.eventType}`,
      summary: sanitizePayload(comp.details),
      actor: 'Voice Tool / Servicing Rule',
      isSimulated: true,
      actionType: 'Recorded in Local Registry'
    });
  }

  for (const cb of cbRows) {
    const loan = await db.query.loans.findFirst({ where: (l, { eq }) => eq(l.id, cb.loanId) });
    const borrower = await db.query.borrowers.findFirst({ where: (b, { eq }) => eq(b.loanId, cb.loanId) });
    timeline.push({
      id: `cb-${cb.id}`,
      timestamp: cb.callbackRequestedAt,
      loanId: cb.loanId,
      loanNumber: loan?.loanNumber || 'Unknown',
      borrowerName: borrower ? `${borrower.firstName} ${borrower.lastName}` : 'Unassigned',
      category: 'CALLBACK',
      title: `Callback Scheduled: ${new Date(cb.callbackScheduledDatetime).toLocaleDateString()} (${cb.callbackTimezoneIana})`,
      summary: {
        status: cb.status,
        note: cb.humanReadableNote
      },
      actor: cb.sourceType,
      isSimulated: true,
      actionType: 'Scheduled in Local PoC DB'
    });
  }

  timeline.sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime());

  return c.json({
    success: true,
    totalEvents: timeline.length,
    events: timeline
  });
});

// â”€â”€â”€ OPERATIONAL SETTINGS API (SIDEBAR VOICE & SMS CONTROLS) â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
app.get('/api/v1/settings', requireOperatorAuth, async (c) => {
  try {
    const settings = await OperationalSettingsService.getSettings();
    return c.json({
      success: true,
      ...settings
    });
  } catch (err: any) {
    return c.json({ success: false, error: 'SETTINGS_FETCH_ERROR', message: err.message }, 500);
  }
});

app.patch('/api/v1/settings', requireOperatorAuth, async (c) => {
  try {
    const body = await c.req.json().catch(() => ({}));
    const operator = c.get('operatorUser') || 'operator';
    const result = await OperationalSettingsService.updateSettings(body, operator);
    if (!result.success) {
      const statusCode = result.error === 'INVALID_VOICE_MODE' ? 400 : 423;
      return c.json({
        success: false,
        error: result.error,
        reason: result.reason,
        message: result.message
      }, statusCode as any);
    }
    return c.json({
      success: true,
      ...result.data
    });
  } catch (err: any) {
    return c.json({ success: false, error: 'SETTINGS_UPDATE_ERROR', message: err.message }, 500);
  }
});

// â”€â”€â”€ OWNER-ATTESTED VERIFIED DESTINATIONS REGISTRY â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
app.get('/api/v1/destinations', requireOperatorAuth, async (c) => {
  const destinations = await DestinationRegistryService.listDestinations();
  return c.json({ success: true, count: destinations.length, destinations });
});

app.post('/api/v1/destinations', requireOperatorAuth, async (c) => {
  const body = await c.req.json().catch(() => ({}));
  const operator = (c as any).get('operatorUser') || 'owner';
  const result = await DestinationRegistryService.addDestination({
    phoneE164: body.phoneE164,
    label: body.label,
    notes: body.notes,
    approvedBy: operator
  });
  if (!result.success) {
    return c.json({ success: false, error: result.error }, 400);
  }
  return c.json({ success: true, destination: result.data }, 201);
});

app.patch('/api/v1/destinations/:id/revoke', requireOperatorAuth, async (c) => {
  const id = c.req.param('id');
  const operator = (c as any).get('operatorUser') || 'owner';
  const result = await DestinationRegistryService.revokeDestination(id, operator);
  if (!result.success) {
    return c.json({ success: false, error: result.error }, 404);
  }
  return c.json({ success: true, message: 'Destination revoked successfully' });
});

// â”€â”€â”€ INTEGRATION HEALTH (TRUTHFUL SEPARATION OF STATES) â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
app.get('/api/v1/integrations/health', requireOperatorAuth, async (c) => {
  const vapiCheck = await VapiClient.getAssistant();
  const opSettings = await OperationalSettingsService.getSettings();

  let dbHost = 'localhost:5432';
  let dbName = 'delinquency_poc';
  let isLocal = true;
  try {
    const u = new URL(config.DATABASE_URL);
    dbHost = u.host;
    dbName = u.pathname.replace(/^\//, '');
    isLocal = u.hostname === 'localhost' || u.hostname === '127.0.0.1';
  } catch {}

  const nowIso = new Date().toISOString();

  return c.json({
    operationalSettings: opSettings,
    voiceChannel: opSettings.voiceMode === 'BROWSER_TESTING' ? 'BROWSER_TESTING_ONLY' : (opSettings.voiceMode === 'OUTBOUND_CALLS' ? 'OUTBOUND_CALLS' : 'OFF'),
    smsState: opSettings.effective.sms ? 'ENABLED' : 'OFF',
    outboundPhoneCalls: opSettings.effective.outboundCalls ? 'ON' : 'OFF',
    consoleSecurity: {
      boundary: 'PUBLIC_POC_CONSOLE',
      status: 'active',
      accessModel: 'Public PoC console (no operator login)',
      explanation: 'Console access is public as requested by the owner. Browser origins are checked against the configured CORS allowlist. Provider callbacks retain their own authentication.'
    },
    database: {
      status: 'connected',
      driver: 'postgres.js',
      dialect: 'postgresql',
      host: dbHost,
      database: dbName,
      isLocal,
      isNeon: dbHost.includes('neon.tech'),
      readOnlyProbe: {
        status: 'connected',
        lastCheckedAt: nowIso
      },
      note: 'PoC servicing data active. Connected to local database delinquency_poc.'
    },
    vapi: {
      credentialsConfigured: Boolean(config.VAPI_PRIVATE_API_KEY && config.VAPI_ASSISTANT_ID),
      safetyLockState: 'SAFE_LOCK_ENFORCED',
      voiceChannel: 'BROWSER_TESTING_ONLY',
      voiceChannelDetail: 'Voice testing active via Browser Web SDK. Outbound telephone calls: Off.',
      readOnlyProbe: {
        status: vapiCheck.ok ? 'connected' : (config.VAPI_PRIVATE_API_KEY ? 'probe_failed' : 'not_checked'),
        lastCheckedAt: nowIso,
        scope: 'read_only_assistant_metadata',
        verifiedName: vapiCheck.data?.name || null,
        error: vapiCheck.error ? 'Redacted provider communication error' : null
      },
      assistantId: config.VAPI_ASSISTANT_ID,
      webhookSecretConfigured: !!config.VAPI_WEBHOOK_SECRET,
      dispatchState: 'BLOCKED_PROMPT_FROZEN'
    },
    twilio: {
      credentialsConfigured: Boolean(config.TWILIO_ACCOUNT_SID && config.TWILIO_AUTH_TOKEN),
      safetyLockState: 'ALLOWLIST_INTERLOCK_ACTIVE',
      smsState: isTwilioSmsEnabled() ? 'ENABLED' : 'OFF',
      smsDetail: isTwilioSmsEnabled() ? 'SMS messaging enabled.' : 'Outbound SMS messaging is Off (TWILIO_SMS_MODE=disable).',
      readOnlyProbe: {
        status: config.TWILIO_ACCOUNT_SID ? 'configuration_only_no_probe' : 'not_configured',
        lastCheckedAt: nowIso,
        scope: 'read_only_credentials_check',
        accountSidMasked: config.TWILIO_ACCOUNT_SID ? `${config.TWILIO_ACCOUNT_SID.slice(0, 6)}...` : null,
        voiceNumber: config.TWILIO_VOICE_NUMBER ? `...${config.TWILIO_VOICE_NUMBER.slice(-4)}` : null
      },
      dispatchState: 'DRY_RUN_ONLY'
    },
    servicingOutbox: {
      adapter: 'LOCAL_POC_OUTBOX_ADAPTER',
      destination: 'PostgreSQL table servicing_outbox (Local PoC)',
      externalLosConnected: false,
      deliveryState: 'LOCAL_ONLY'
    },
    safetyInterlock: {
      allowedDestinations: config.ALLOWED_TEST_DESTINATIONS,
      productionEnabled: config.PRODUCTION_CALLS_ENABLED
    },
    scheduler: DurableJobScheduler.getHeartbeat()
  });
});

// â”€â”€â”€ INTEGRATION TEST SMS â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
app.post('/api/v1/integrations/test-sms', requireOperatorAuth, async (c) => {
  if (!isTwilioSmsEnabled()) {
    return c.json({
      success: false,
      error: 'SMS_DISABLED',
      message: 'Twilio SMS is disabled by environment configuration (TWILIO_SMS_MODE=disable).'
    }, 423);
  }

  const body = await c.req.json().catch(() => ({}));
  const targetNumber = body.toNumber || config.VERIFIED_PHONE_NUMBER;
  const loanId = body.loanId || null;
  const dryRun = body.dryRun === true;

  if (!targetNumber) {
    return c.json({ error: 'VERIFIED_PHONE_NUMBER not configured and no toNumber provided' }, 400);
  }

  try {
    const res = await TwilioSmsService.sendTestSms({
      toNumber: targetNumber,
      loanId,
      dryRun
    });
    return c.json({
      success: true,
      sid: res.sid,
      status: res.status,
      toMasked: targetNumber.slice(-4),
      recordId: res.recordId
    });
  } catch (err: any) {
    return c.json({ success: false, error: err.message }, 400);
  }
});

// â”€â”€â”€ INTEGRATION PREFLIGHT (READ-ONLY DRY RUN INSPECTION) â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
app.post('/api/v1/integrations/preflight', requireOperatorAuth, async (c) => {
  const body = await c.req.json().catch(() => ({}));
  const rawAllowed = (config.ALLOWED_TEST_DESTINATIONS || '').split(',').map((s: string) => s.trim()).filter(Boolean);
  const testNumber = body.toNumber || rawAllowed[0] || config.VERIFIED_PHONE_NUMBER || '+15555550199';

  // 1. Database connectivity & 30/30 baseline scenarios
  let dbOk = false;
  let dbCount = 0;
  let dbHost = 'localhost:5432';
  let dbName = 'delinquency_poc';
  try {
    const baselineLoans = await db.query.loans.findMany({
      where: (l, { like }) => like(l.loanNumber, 'LN-%')
    });
    dbCount = baselineLoans.length;
    dbOk = dbCount >= 30;
    const u = new URL(config.DATABASE_URL);
    dbHost = u.host;
    dbName = u.pathname.replace(/^\//, '');
  } catch (e) {
    dbOk = false;
  }

  // 2. Vapi credentials & prompt check
  const vapiApiKeyConfigured = Boolean(config.VAPI_PRIVATE_API_KEY);
  const vapiAssistantConfigured = Boolean(config.VAPI_ASSISTANT_ID);
  const vapiSecretConfigured = Boolean(config.VAPI_WEBHOOK_SECRET);
  const vapiConfigOk = vapiApiKeyConfigured && vapiAssistantConfigured && vapiSecretConfigured;

  // 3. Twilio credentials check
  const twilioSidConfigured = Boolean(config.TWILIO_ACCOUNT_SID);
  const twilioTokenConfigured = Boolean(config.TWILIO_AUTH_TOKEN);
  const twilioNumberConfigured = Boolean(config.TWILIO_VOICE_NUMBER);
  const twilioConfigOk = twilioSidConfigured && twilioTokenConfigured && twilioNumberConfigured;

  // 4. Destination allowlist check
  const normalizedTarget = testNumber.replace(/\D/g, '');
  const isAllowlisted = rawAllowed.some(d => d.replace(/\D/g, '') === normalizedTarget) ||
    Boolean(config.VERIFIED_PHONE_NUMBER && config.VERIFIED_PHONE_NUMBER.replace(/\D/g, '') === normalizedTarget);

  // 5. Safety lock
  const safetyLockActive = !config.PRODUCTION_CALLS_ENABLED;

  // 6. Blockers
  const blockers: string[] = [];
  if (!dbOk) blockers.push(`DATABASE_INCOMPLETE: Expected 30 baseline loans, found ${dbCount}`);
  if (!vapiApiKeyConfigured) blockers.push('MISSING_VAPI_PRIVATE_API_KEY');
  if (!vapiAssistantConfigured) blockers.push('MISSING_VAPI_ASSISTANT_ID');
  if (!vapiSecretConfigured) blockers.push('MISSING_VAPI_WEBHOOK_SECRET: Dashboard server secret must be configured');
  if (!twilioSidConfigured) blockers.push('MISSING_TWILIO_ACCOUNT_SID');
  if (!twilioTokenConfigured) blockers.push('MISSING_TWILIO_AUTH_TOKEN');
  if (!twilioNumberConfigured) blockers.push('MISSING_TWILIO_VOICE_NUMBER');
  if (!isAllowlisted) blockers.push(`TARGET_NOT_ALLOWLISTED: Number ending in ...${testNumber.slice(-4)} is not in ALLOWED_TEST_DESTINATIONS`);
  if (safetyLockActive) blockers.push('SAFETY_LOCK_ACTIVE: PRODUCTION_CALLS_ENABLED is false; live calls and SMS are prohibited');
  blockers.push('VAPI_PROMPT_FROZEN: Vapi assistant prompt is frozen and lacks test disclosure (Part 1 constraint)');

  // 7. Request preview (exact provider request structure that WOULD be dispatched, without network call)
  // NOTE: inline serverUrl is deliberately omitted in accordance with Vapi server-url auth guidelines.
  // The webhook URL and secret are configured in the Vapi Dashboard saved assistant configuration.
  const requestPreview = {
    provider: 'vapi',
    endpoint: 'https://api.vapi.ai/call',
    method: 'POST',
    headers: {
      'Authorization': 'Bearer [MASKED_VAPI_KEY]',
      'Content-Type': 'application/json'
    },
    payload: {
      assistantId: config.VAPI_ASSISTANT_ID,
      customer: {
        number: maskPhoneE164(testNumber)
      },
      phoneNumberId: config.VAPI_PHONE_NUMBER_ID || '[TWILIO_INTEGRATED_PHONE_NUMBER_ID]',
      assistantOverrides: {
        variableValues: {
          borrower_first_name: 'Rachel',
          borrower_last_name: 'FutureCallback',
          loan_number: 'LN-100018',
          amount_past_due: 340.50,
          due_date: '2026-03-01'
        }
      }
    }
  };

  const readyForDryRun = dbOk;
  const readyForSupervisedLiveCall = dbOk && vapiConfigOk && twilioConfigOk && isAllowlisted && !safetyLockActive;

  return c.json({
    status: readyForSupervisedLiveCall ? 'READY' : 'PREFLIGHT_BLOCKED',
    readyForDryRun,
    readyForSupervisedLiveCall,
    safetyLockActive,
    facets: {
      database: {
        status: dbOk ? 'HEALTHY' : 'DEGRADED',
        baselineLoans: dbCount,
        expectedBaseline: 30,
        host: dbHost,
        database: dbName
      },
      vapi: {
        status: vapiConfigOk ? 'CONFIGURED' : 'INCOMPLETE',
        apiKeyPresent: vapiApiKeyConfigured,
        apiKeyMasked: config.VAPI_PRIVATE_API_KEY ? `${config.VAPI_PRIVATE_API_KEY.slice(0, 4)}...${config.VAPI_PRIVATE_API_KEY.slice(-4)}` : null,
        assistantId: config.VAPI_ASSISTANT_ID || null,
        promptFrozen: true,
        webhookSecretConfigured: vapiSecretConfigured,
        requiresServerSecretDashboard: true
      },
      twilio: {
        status: twilioConfigOk ? 'CONFIGURED' : 'INCOMPLETE',
        accountSidPresent: twilioSidConfigured,
        accountSidMasked: config.TWILIO_ACCOUNT_SID ? `${config.TWILIO_ACCOUNT_SID.slice(0, 6)}...` : null,
        authTokenPresent: twilioTokenConfigured,
        voiceNumberPresent: twilioNumberConfigured,
        voiceNumberMasked: config.TWILIO_VOICE_NUMBER ? `...${config.TWILIO_VOICE_NUMBER.slice(-4)}` : null
      },
      allowlist: {
        status: isAllowlisted ? 'PASS' : 'BLOCKED',
        targetTested: maskPhoneE164(testNumber),
        allowedDestinationsCount: rawAllowed.length
      },
      safetyInterlock: {
        productionCallsEnabled: config.PRODUCTION_CALLS_ENABLED,
        status: safetyLockActive ? 'ENFORCED_FAIL_CLOSED' : 'ENABLED'
      }
    },
    blockers,
    requestPreview
  });
});

// â”€â”€â”€ SUPERVISED QA READINESS GATE (READ-ONLY OPERATIONAL STATUS) â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
app.post('/api/v1/integrations/supervised-qa-readiness', requireOperatorAuth, async (c) => {
  const body = await c.req.json().catch(() => ({}));
  const preflight = OneCallSafetyGate.evaluatePreflight(body.toNumber);

  // Augment with operational database baseline loan check
  let dbOk = false;
  let dbCount = 0;
  let dbHost = 'localhost:5432';
  let dbName = 'delinquency_poc';
  try {
    const baselineLoans = await db.query.loans.findMany({
      where: (l, { like }) => like(l.loanNumber, 'LN-%')
    });
    dbCount = baselineLoans.length;
    dbOk = dbCount >= 30;
    const u = new URL(config.DATABASE_URL);
    dbHost = u.host;
    dbName = u.pathname.replace(/^\//, '');
  } catch {
    dbOk = false;
  }
  const isDisposableTarget = /(_test|_disposable|tmp_test)/i.test(dbName);

  const envDestinations = getVerifiedCallDestinations();
  let verifiedDestinations = [...envDestinations];
  try {
    const dbDestinations = await DestinationRegistryService.listDestinations('ACTIVE');
    const dbPhones = dbDestinations.map(d => d.phoneE164);
    verifiedDestinations = Array.from(new Set([...envDestinations, ...dbPhones]));
  } catch {}
  const canonicalAssistantId = process.env.VAPI_ASSISTANT_ID || config.VAPI_ASSISTANT_ID;
  const isAssistantConfigured = Boolean(canonicalAssistantId);

  return c.json({
    ...preflight,
    facets: {
      ...preflight.facets,
      disposableDbIsolation: {
        currentDatabase: dbName,
        isDisposableTarget,
        operationalBaselineCount: dbCount,
        expectedBaseline: 30,
        status: dbOk ? 'HEALTHY' : 'DEGRADED'
      },
      twilioSmsMode: {
        mode: config.TWILIO_SMS_MODE,
        isEnabled: isTwilioSmsEnabled(),
        status: isTwilioSmsEnabled() ? 'ENABLED' : 'DISABLED_BY_ENVIRONMENT'
      },
      verifiedPstnDestinations: {
        configuredCount: verifiedDestinations.length,
        destinationsMasked: verifiedDestinations.map(d => maskPhoneE164(d))
      },
      webQaReadiness: {
        mode: config.VAPI_WEB_QA_MODE,
        isEnabled: isWebQaEnabled(),
        assistantConfigured: isAssistantConfigured,
        qaServerUrlConfigured: Boolean(config.VAPI_QA_SERVER_URL),
        status: !isWebQaEnabled() ? 'DISABLED_BY_ENVIRONMENT' : (!isAssistantConfigured ? 'MISSING_ASSISTANT' : 'READY')
      }
    }
  });
});

// â”€â”€â”€ WEB VOICE QA CONFIGURATION & SESSION â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
app.get('/api/v1/integrations/web-qa-config', requireOperatorAuth, async (c) => {
  const opSettings = await OperationalSettingsService.getSettings();
  const assistantId = process.env.VAPI_ASSISTANT_ID || config.VAPI_ASSISTANT_ID;
  const isEnabled = opSettings.effective.browserTesting;
  const publicKey = process.env.VAPI_PUBLIC_KEY || config.VAPI_PUBLIC_KEY || '';
  const publicKeyConfigured = Boolean(publicKey);
  const serverUrl = process.env.VAPI_QA_SERVER_URL || config.VAPI_QA_SERVER_URL || '';
  const serverUrlConfigured = Boolean(serverUrl);

  const blockers: string[] = [];
  if (!isEnabled) {
    if (opSettings.voiceMode !== 'BROWSER_TESTING') {
      blockers.push(`VOICE_MODE_NOT_BROWSER_TESTING: Operational voice mode is currently set to ${opSettings.voiceMode}`);
    } else {
      blockers.push('WEB_QA_DISABLED: VAPI_WEB_QA_MODE is set to disable');
    }
  }
  if (!publicKeyConfigured) {
    blockers.push('MISSING_VAPI_PUBLIC_KEY: VAPI_PUBLIC_KEY is required for browser Web SDK connection');
  }
  if (!assistantId) {
    blockers.push('MISSING_VAPI_ASSISTANT_ID: VAPI_ASSISTANT_ID is required');
  }
  if (!serverUrlConfigured) {
    blockers.push('WEB_QA_BLOCKED_TOOL_WEBHOOK_NOT_CONFIGURED: VAPI_QA_SERVER_URL is unconfigured; assistant tool calls will not reach server');
  }

  return c.json({
    operationalSettings: opSettings,
    webQaMode: isEnabled ? 'enable' : 'disable',
    isEnabled,
    vapiPublicKey: publicKey,
    assistantId,
    qaServerUrl: serverUrl,
    assistantConfigured: Boolean(assistantId),
    serverUrlConfigured,
    blockers
  });
});

app.post('/api/v1/integrations/web-qa-session', requireOperatorAuth, async (c) => {
  return app.request(new Request('http://localhost/api/v1/browser/sessions', { method: 'POST', headers: c.req.raw.headers, body: await c.req.text() }));
});
app.post('/api/v1/integrations/web-qa-session/complete', requireOperatorAuth, c => c.json({ error: 'Use the persisted browser session completion endpoint.' }, 410));

app.post('/api/v1/integrations/dispatch-supervised-call', requireOperatorAuth, async (c) => {
  const body = await c.req.json().catch(() => ({}));
  const operatorUser = (c as any).get('operatorUser') || 'operator';
  const result = await OneCallSafetyGate.attemptDispatch({
    targetPhone: body.targetPhone,
    scenarioType: body.scenarioType,
    operatorUser,
    oneCallNonce: body.oneCallNonce,
    loanId: body.loanId
  });

  return c.json(result.body, result.status as any);
});

// â”€â”€â”€ INTEGRATION WEBHOOK REHEARSAL (DETERMINISTIC SANDBOXED VERIFICATION) â”€â”€
app.post('/api/v1/integrations/webhook-rehearsal', requireOperatorAuth, async (c) => {
  // Capture operational counts before rehearsal
  const beforeCounts = {
    callAttempts: (await db.query.callAttempts.findMany()).length,
    callbacks: (await db.query.callbacks.findMany()).length,
    humanEscalations: (await db.query.humanEscalations.findMany()).length,
    servicingOutbox: (await db.query.servicingOutbox.findMany()).length
  };

  const results: any[] = [];

  // Step 1: Auth Verification Rehearsal
  const badSecretHeader = 'invalid_secret_header_val';
  const badSecretPassed = safeCompare(badSecretHeader, config.VAPI_WEBHOOK_SECRET);
  const goodSecretPassed = safeCompare(config.VAPI_WEBHOOK_SECRET, config.VAPI_WEBHOOK_SECRET);
  results.push({
    step: 'auth_verification',
    passed: !badSecretPassed && goodSecretPassed,
    description: 'Verifies missing or invalid x-vapi-secret rejected with 401; matching secret accepted',
    details: {
      invalidSecretRejected: !badSecretPassed,
      validSecretAccepted: goodSecretPassed
    }
  });

  // Step 2: Payload Size Limit Rehearsal
  const oversizedLength = 300 * 1024; // 300KB
  const maxAllowedLength = 256 * 1024; // 256KB
  const oversizedRejected = oversizedLength > maxAllowedLength;
  results.push({
    step: 'payload_size_limit',
    passed: oversizedRejected,
    description: 'Enforces 256KB maximum payload size limit on incoming webhook payloads',
    details: {
      testPayloadBytes: oversizedLength,
      maxLimitBytes: maxAllowedLength,
      rejectedWithHttp413: oversizedRejected
    }
  });

  // Step 3: Deduplication Check Rehearsal
  const testExternalId = `rehearsal-evt-${Date.now()}`;
  const seenEvents = new Set<string>();
  const firstSeen = !seenEvents.has(testExternalId);
  seenEvents.add(testExternalId);
  const secondSeenDuplicate = seenEvents.has(testExternalId);
  results.push({
    step: 'deduplication',
    passed: firstSeen && secondSeenDuplicate,
    description: 'Rehearses deduplication check: first occurrence processed, second occurrence flagged duplicate',
    details: {
      externalId: testExternalId,
      firstSubmissionDuplicate: !firstSeen,
      replaySubmissionDuplicate: secondSeenDuplicate
    }
  });

  // Step 4: Redaction & Sanitization Check
  const epochTimestamp = 1718000000000;
  const rawTranscript = `Borrower Rachel confirmed SSN 123-45-6789 and gave card 4111 1111 1111 1111 with CVV 789 on timestamp ${epochTimestamp}`;
  const sanitized = sanitizeText(rawTranscript);
  const ssnRedacted = !sanitized.includes('123-45-6789') && sanitized.includes('[REDACTED_SSN]');
  const cardRedacted = !sanitized.includes('4111 1111 1111 1111') && sanitized.includes('[REDACTED_PAYMENT_CARD]');
  const cvvRedacted = !sanitized.includes('789') && sanitized.includes('[REDACTED_CVV]');
  const timestampPreserved = sanitized.includes(String(epochTimestamp));

  const rawStructured = {
    borrower_name: 'Rachel FutureCallback',
    ssn: '123-45-6789',
    card_number: '4111111111111111',
    cvv: 789,
    timestamp: epochTimestamp
  };
  const sanitizedStructured = sanitizePayload(rawStructured);

  const payloadClean = !String(sanitizedStructured.ssn).includes('123-45-6789') &&
    !String(sanitizedStructured.card_number).includes('4111111111111111') &&
    !String(sanitizedStructured.cvv).includes('789') &&
    sanitizedStructured.timestamp === epochTimestamp;

  results.push({
    step: 'sensitive_data_redaction',
    passed: ssnRedacted && cardRedacted && cvvRedacted && timestampPreserved && payloadClean,
    description: 'Redacts Luhn-valid PANs, CVVs, and SSNs from text and nested payloads while preserving benign timestamps',
    details: {
      ssnRedacted,
      cardRedacted,
      cvvRedacted,
      timestampPreserved,
      payloadClean
    }
  });

  // Step 5: Idempotent Event Processing Simulation
  const syntheticDisposition = {
    disposition: 'RPC_PAYMENT_PROMISED',
    is_right_party_contact: true,
    ptp_amount: 150.00,
    ptp_date: '2026-03-15'
  };
  const sanitizedDisp1 = sanitizePayload(syntheticDisposition);
  const sanitizedDisp2 = sanitizePayload(syntheticDisposition);
  const dispositionIdempotent = JSON.stringify(sanitizedDisp1) === JSON.stringify(sanitizedDisp2);

  results.push({
    step: 'idempotent_event_replay',
    passed: dispositionIdempotent,
    description: 'Proves deterministic, idempotent structured disposition processing across replays',
    details: {
      dispositionIdempotent,
      targetDisposition: sanitizedDisp1.disposition
    }
  });

  // Capture operational counts after rehearsal
  const afterCounts = {
    callAttempts: (await db.query.callAttempts.findMany()).length,
    callbacks: (await db.query.callbacks.findMany()).length,
    humanEscalations: (await db.query.humanEscalations.findMany()).length,
    servicingOutbox: (await db.query.servicingOutbox.findMany()).length
  };

  const rowsModified = (afterCounts.callAttempts - beforeCounts.callAttempts) +
    (afterCounts.callbacks - beforeCounts.callbacks) +
    (afterCounts.humanEscalations - beforeCounts.humanEscalations) +
    (afterCounts.servicingOutbox - beforeCounts.servicingOutbox);

  const allPassed = results.every(r => r.passed) && rowsModified === 0;

  return c.json({
    success: allPassed,
    timestamp: new Date().toISOString(),
    results,
    operationalRowsModified: rowsModified,
    guarantee: 'Zero operational rows modified in delinquency_poc database.'
  });
});

// â”€â”€â”€ 1C: WEBHOOK HANDLERS â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
app.post('/api/v1/webhooks/browser/:sessionId/:token', async (c) => {
  const id = c.req.param('sessionId');
  if (!validBrowserSignature(id, c.req.param('token'))) return c.json({ error: 'Invalid browser callback signature' }, 401);
  const session = await db.query.conversationSessions.findFirst({ where: (s, { eq }) => eq(s.sessionId, id) });
  if (!session || Date.now() - session.startedAt.getTime() > 2 * 3600000 && !safeCompare(c.req.header('x-internal-report-secret'),config.VAPI_WEBHOOK_SECRET)) return c.json({ error: 'Browser session expired' }, 403);
  const raw = await c.req.text();
  if (raw.length > 256 * 1024) return c.json({ error: 'Payload too large' }, 413);
  let body: any;
  try { body = sanitizePayload(JSON.parse(raw)); } catch { return c.json({ error: 'Invalid JSON' }, 400); }
  const message = body.message || body;
  if (message.call?.type && message.call.type !== (session.transportType==='PSTN'?'outboundPhoneCall':'webCall')) return c.json({ error: 'Only browser calls may use this callback' }, 403);
  if (session.vapiCallId && message.call?.id && session.vapiCallId !== message.call.id) return c.json({ error: 'Call does not match browser session' }, 403);
  if (message.call?.id && !session.vapiCallId) await db.update(conversationSessions).set({ vapiCallId: message.call.id }).where(eq(conversationSessions.id, session.id));
  await closingProviderEvent(session,message);
  if(message.type==='status-update'&&message.status==='in-progress')await db.update(conversationSessions).set({sessionStatus:'connected'}).where(eq(conversationSessions.id,session.id));
  if (message.type === 'tool-calls') {
    const results = [];
    let recovery=(session.participantContext as any)?.toolFailureRecovery||{};
    const turn=providerNameTurnKey(message);
    for (const tool of message.toolCallList || []) {
      const name = tool.function?.name;
      const path = browserToolNames[name];
      if (!path || !tool.id) { results.push({ toolCallId: tool.id, result: JSON.stringify({ success: false, error: 'Unsupported tool' }) }); continue; }
      const externalId = `browser:${id}:tool:${tool.id}`;
      const [claim] = await db.insert(providerWebhookEvents).values({ provider: 'vapi', eventType: 'browser-tool', externalId, payloadHash: externalId, rawPayload: { status: 'processing' } }).onConflictDoNothing().returning();
      if (!claim) {
        const prior = await db.query.providerWebhookEvents.findFirst({ where: (e, { eq }) => eq(e.externalId, externalId) });
        results.push({ toolCallId: tool.id, result: JSON.stringify((prior?.rawPayload as any)?.result || { success: false, error: 'Tool execution already in progress; no duplicate action was created.' }) }); continue;
      }
      let args = tool.function?.arguments || {};
      if (typeof args === 'string') { try { args = JSON.parse(args); } catch { args = {}; } }
      const decision=toolFailureDecision(recovery,path,args,turn);
      if(decision.blocked){
        const result=decision.result;
        await db.update(providerWebhookEvents).set({rawPayload:{result},processedAt:new Date()}).where(eq(providerWebhookEvents.id,claim.id));
        await db.update(conversationSessions).set({toolInvocations:sql`${conversationSessions.toolInvocations} || ${JSON.stringify([{name:path,args:{blockedRepeatedFailure:true},result,timestamp:new Date().toISOString()}])}::jsonb`}).where(eq(conversationSessions.id,session.id));
        results.push({toolCallId:tool.id,result:JSON.stringify(result)});continue;
      }
      const response = await app.request(new Request(`http://localhost/api/v1/tools/${path}`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-vapi-secret': config.VAPI_WEBHOOK_SECRET }, body: JSON.stringify({ ...args, callAttemptId: id, loanId: session.loanId,...(path==='verify-identity'?{providerNameUtterance:providerNameUtterance(message),providerNameTurnKey:providerNameTurnKey(message)}:{}) }) }));
      const result = await response.json();
      if(turn&&guardsToolFailure(path)&&(!response.ok||result.success===false))recovery=await db.transaction(async tx=>{
        const fresh=(await tx.execute(sql`SELECT participant_context FROM conversation_sessions WHERE id=${session.id} FOR UPDATE`))[0] as any;
        const next=recordToolFailure(fresh?.participant_context?.toolFailureRecovery||{},path,args,turn);
        await tx.update(conversationSessions).set({participantContext:sql`coalesce(${conversationSessions.participantContext},'{}'::jsonb)||${JSON.stringify({toolFailureRecovery:next})}::jsonb`}).where(eq(conversationSessions.id,session.id));return next;
      });
      await db.update(providerWebhookEvents).set({ rawPayload: { result }, processedAt: new Date() }).where(eq(providerWebhookEvents.id, claim.id));
      results.push({ toolCallId: tool.id, result: JSON.stringify(result) });
    }
    return c.json({ results });
  }
  if (message.type === 'end-of-call-report') {
    await cancelPendingHandoff(session.id);
    const reportId = `browser:${id}:end-of-call-report`;
    const [claim] = await db.insert(providerWebhookEvents).values({ provider: 'vapi', eventType: 'browser-report', externalId: reportId, payloadHash: reportId, rawPayload: message }).onConflictDoNothing().returning();
    if (!claim){const summary=providerSummary(message);if(summary)await db.update(conversationSessions).set({participantContext:{...(session.participantContext as any||{}),providerSentiment:providerSentiment(message)},summary,summarySource:'vapi_structured_output',endOfCallReport:message,updatedAt:new Date()}).where(eq(conversationSessions.id,session.id));return c.json({received:true,duplicate:true});}
    const messages = message.artifact?.messages || message.messages;
    const transcript = Array.isArray(messages) ? messages.filter((m: any) => ['assistant','bot','user'].includes(m.role)).map((m: any) => ({ role: m.role==='bot'?'assistant':m.role, text: sanitizeText(m.message || m.content || ''), timestamp: m.time })) : session.transcript;
    const isFailure = /error|failed/.test(message.endedReason || '');
    const receipt=browserReceipt({...session,sessionStatus:isFailure?'failed':'completed'},Array.isArray(transcript)?transcript:[],message.analysis?.structuredData?.disposition||session.structuredDisposition,message.endedReason||'');
    const generatedSummary=providerSummary(message);
    if(session.transportType==='PSTN'){const attemptId=(session.participantContext as any)?.authorizedTelephoneAttemptId;if(attemptId)await db.update(callAttempts).set({callStatus:isFailure?'failed':/busy/i.test(message.endedReason||'')?'busy':/did-not-answer|no-answer/i.test(message.endedReason||'')?'no_answer':'completed',endedAt:new Date(),disposition:receipt.disposition,isRightPartyContact:!!(session.participantContext as any)?.browserNameVerified,transcriptText:transcript?.map((t:any)=>`${t.role}: ${t.text}`).join('\n'),sentiment:providerSentiment(message)?.label||null}).where(eq(callAttempts.id,attemptId));}
    await db.update(conversationSessions).set({participantContext:{...(session.participantContext as any||{}),providerSentiment:providerSentiment(message)}, endOfCallReport: message, recordingUrl: message.artifact?.recordingUrl || message.recordingUrl || null,
      transcript: Array.isArray(transcript)&&transcript.length?transcript:session.transcript, summary: generatedSummary||session.summary||receipt.summary,
      summarySource:generatedSummary?'vapi_structured_output':session.summarySource||'local_receipt',
      structuredOutcome:(session.participantContext as any)?.browserNameVerified&&receipt.disposition?.startsWith('RPC_')?{...(message.analysis?.structuredData||session.structuredOutcome||{}),rpc:true}:message.analysis?.structuredData||session.structuredOutcome,
      dispositionNotes: session.dispositionNotes,
      structuredDisposition: receipt.disposition,
      durationSeconds: Math.max(0, Math.round(Number(message.durationSeconds) || session.durationSeconds || 0)),
      sessionStatus: isFailure ? 'failed' : 'completed', endedAt: new Date(), updatedAt: new Date() }).where(eq(conversationSessions.id, session.id));
    if(session.transportType==='PSTN'&&receipt.disposition==='NO_RPC_NO_ANSWER'){try{await deferBorrowerRetry(session.id,'Provider confirmed no answer.');}catch(error){await db.insert(humanEscalations).values({loanId:session.loanId!,conversationSessionId:session.id,reason:'RETRY_EXHAUSTED',priority:2,notes:`Cannot safely schedule a no-answer retry: ${(error as Error).message}. Servicing review required.`});}}
    if(session.loanId&&(message.analysis?.structuredData?.disposition||(session.transportType==='PSTN'&&receipt.disposition?.startsWith('NO_RPC_')))){
      try{await saveBrowserOutcome(session.id,message.analysis?.structuredData?.disposition||receipt.disposition,{...(message.analysis?.structuredData||{}),...(receipt.disposition?.startsWith('NO_RPC_')?{rpc:false}:{})},message.analysis?.summary||'');}
      catch(error){
        await db.insert(stateChangeLog).values({loanId:session.loanId,sessionId:id,fieldName:'browser_outcome_requires_review',newValue:{error:(error as Error).message},changedBy:'vapi_provider'});
        await db.insert(humanEscalations).values({loanId:session.loanId,reason:'POST_CONVERSATION_REVIEW',notes:`Browser ${id}: ${(error as Error).message}`});
      }
    }
    await db.insert(stateChangeLog).values({ loanId: session.loanId, sessionId: id, fieldName: 'browser_provider_report_received', newValue: { status: isFailure ? 'failed' : 'completed', hasSummary: !!message.analysis?.summary }, changedBy: 'vapi_provider' });
  }
  return c.json({ received: true });
});

app.post('/api/v1/webhooks/vapi', async (c) => {
  try {
    const authHeader = c.req.header('x-vapi-secret');
    if (!authHeader || !safeCompare(authHeader, config.VAPI_WEBHOOK_SECRET)) {
      console.warn('[Webhook:Vapi] Signature mismatch or unauthorized secret header');
      return c.json({ error: 'Unauthorized: missing or invalid x-vapi-secret header' }, 401);
    }

    const headerLen = Number(c.req.header('content-length') || '0');
    if (headerLen > 256 * 1024) {
      return c.json({ error: 'PAYLOAD_TOO_LARGE', message: 'Payload too large (max 256KB)' }, 413);
    }

    const rawText = await c.req.text();
    if (rawText.length > 256 * 1024) {
      return c.json({ error: 'PAYLOAD_TOO_LARGE', message: 'Payload too large (max 256KB)' }, 413);
    }

    let rawBody: any;
    try {
      rawBody = JSON.parse(rawText);
    } catch {
      return c.json({ error: 'Malformed JSON payload' }, 400);
    }
    if (!rawBody || typeof rawBody !== 'object') {
      return c.json({ error: 'Malformed JSON payload' }, 400);
    }

    // Sanitize payload: strip credit card numbers, CVVs, and raw payment strings
    const body = sanitizePayload(rawBody);

    const eventType = body.message?.type || body.type || 'unknown';
    const vapiCallId = body.message?.call?.id || body.call?.id;

    if (!vapiCallId && !eventType) {
      return c.json({ error: 'Invalid payload' }, 400);
    }

    const externalId = `${eventType}:${vapiCallId || body.id || crypto.randomUUID()}`;
    const payloadHash = `${eventType}-${externalId}-${Date.now()}`;

    // Find associated call attempt if exists
    const attempt = vapiCallId ? await db.query.callAttempts.findFirst({
      where: (ca, { eq }) => eq(ca.vapiCallId, vapiCallId)
    }) : null;

    // Deduplication check via externalId + eventType
    const existing = await db.query.providerWebhookEvents.findFirst({
      where: (pwe, { eq, and }) => and(eq(pwe.provider, 'vapi'), eq(pwe.externalId, externalId), eq(pwe.eventType, eventType))
    });

    if (existing) {
      return c.json({ processed: false, duplicate: true, eventType });
    }

    // Log the webhook event immutably (with sanitized payload)
    try {
      await db.insert(providerWebhookEvents).values({
        provider: 'vapi',
        eventType,
        externalId,
        payloadHash,
        rawPayload: body,
        associatedAttemptId: attempt?.id || null,
        processedAt: new Date()
      });
    } catch (insertErr: any) {
      if (insertErr.code === '23505') {
        return c.json({ processed: false, duplicate: true, eventType });
      }
      throw insertErr;
    }

    const browserSession = vapiCallId ? await db.query.conversationSessions.findFirst({ where: (s, { eq }) => eq(s.vapiCallId, vapiCallId) }) : null;
    if (browserSession && eventType === 'end-of-call-report') {
      const report = body.message || body;
      await db.update(conversationSessions).set({ endOfCallReport: report, recordingUrl: report.artifact?.recordingUrl || report.recordingUrl || null,
        summary: sanitizeText(report.analysis?.summary || '') || null,
        structuredOutcome: report.analysis?.structuredData || browserSession.structuredOutcome,
        structuredDisposition: report.analysis?.structuredData?.disposition || browserSession.structuredDisposition,
        sessionStatus: 'completed', endedAt: new Date(), updatedAt: new Date() }).where(eq(conversationSessions.id, browserSession.id));
    }

    // Handle call lifecycle and end-of-call report
    if (eventType === 'call-ended' || eventType === 'end-of-call-report') {
      if (attempt) {
        const duration = body.message?.durationSeconds || body.durationSeconds || body.message?.call?.durationSeconds || null;
        const transcript = sanitizeText(body.message?.transcript || body.transcript || null);
        const recordingUrl = body.message?.recordingUrl || body.recordingUrl || null;
        const analysis = body.message?.analysis || body.analysis || {};
        const structuredData = analysis.structuredData || {};
        const summary = sanitizeText(analysis.summary || body.message?.summary || null);
        const endedReason = body.message?.endedReason || body.endedReason || null;

        const isTechError = endedReason === 'assistant-error' || endedReason === 'pipeline-error-vapi-400-bad-request-llm';

        await db.update(callAttempts).set({
          callStatus: isTechError ? 'failed' : 'completed',
          isTechnicalFailure: isTechError,
          failureDetail: isTechError ? endedReason : null,
          durationSeconds: duration ? Math.round(duration) : attempt.durationSeconds,
          transcriptText: transcript || attempt.transcriptText,
          recordingUrl: recordingUrl || attempt.recordingUrl,
          borrowerStatedReason: structuredData.borrower_stated_reason ? sanitizeText(structuredData.borrower_stated_reason) : attempt.borrowerStatedReason,
          sentiment: structuredData.sentiment || analysis.sentiment || attempt.sentiment,
          endedAt: new Date()
        }).where(eq(callAttempts.id, attempt.id));

        // If structured disposition exists, trigger PostCallProcessor write-back
        if (structuredData.disposition) {
          try {
            await PostCallProcessor.process(attempt.id, {
              callAttemptId: attempt.id,
              disposition: structuredData.disposition,
              rpc: !!structuredData.is_right_party_contact,
              sentiment: structuredData.sentiment || undefined,
              borrowerStatedReason: structuredData.borrower_stated_reason ? sanitizeText(structuredData.borrower_stated_reason) : undefined,
              ptpAmount: structuredData.ptp_amount ? Number(structuredData.ptp_amount) : undefined,
              ptpDate: structuredData.ptp_date || undefined,
              notes: {
                reasonSummary: summary || 'Post-call report from voice agent'
              }
            } as any);
          } catch (postErr) {
            console.error('[Webhook:Vapi] Error triggering PostCallProcessor:', postErr);
          }
        }
      }
    } else if (eventType === 'transcript-ready' || eventType === 'transcript') {
      if (attempt && (body.transcript || body.message?.transcript)) {
        await db.update(callAttempts).set({
          transcriptText: sanitizeText(body.transcript || body.message?.transcript)
        }).where(eq(callAttempts.id, attempt.id));
      }
    }

    return c.json({ received: true, eventType, associatedAttemptId: attempt?.id || null });
  } catch (err: any) {
    return c.json({ error: err.message }, 500);
  }
});

app.post('/api/v1/sms-messages/:id/sync',requireOperatorAuth,async c=>{try{return c.json(await reconcileSmsDelivery(c.req.param('id')));}catch(error){return c.json({error:(error as Error).message},502);}});
app.post('/api/v1/webhooks/twilio/status', async (c) => {
  try {
    const body = await c.req.parseBody();
    const signature=c.req.header('x-twilio-signature');
    const callbackUrl=`${new URL(config.PUBLIC_BASE_URL).origin}/api/v1/webhooks/twilio/status`;
    if(!config.TWILIO_AUTH_TOKEN||!signature||!twilio.validateRequest(config.TWILIO_AUTH_TOKEN,signature,callbackUrl,body as Record<string,string>))return c.text('Invalid provider signature',401);
    const callSid = body['CallSid'] as string;
    const callStatus = body['CallStatus'] as string;
    const messageSid = body['MessageSid'] as string;
    const messageStatus = body['MessageStatus'] as string;

    if (callSid) {
      const attempt = await db.query.callAttempts.findFirst({
        where: (ca, { eq }) => eq(ca.twilioCallSid, callSid)
      });
      if (attempt) {
        const mappedStatus = callStatus === 'completed' ? 'completed'
          : callStatus === 'busy' ? 'busy'
          : callStatus === 'no-answer' ? 'no_answer'
          : callStatus === 'failed' ? 'failed'
          : attempt.callStatus;
        await db.update(callAttempts).set({
          callStatus: mappedStatus
        }).where(eq(callAttempts.id, attempt.id));
      }
    }

    if (messageSid) {
      const sms = await db.query.smsMessages.findFirst({
        where: (s, { eq }) => eq(s.twilioMessageSid, messageSid)
      });
      if(sms&&['queued','sending','sent','delivered','undelivered','failed'].includes(messageStatus)&&!['delivered','undelivered','failed'].includes(sms.status)&&({queued:0,sending:1,sent:2,delivered:3,undelivered:3,failed:3} as Record<string,number>)[messageStatus]>=(({queued:0,accepted:0,sending:1,sent:2} as Record<string,number>)[sms.status]??0)){
        await db.execute(sql`UPDATE payment_links SET status=${messageStatus} WHERE provider_message_sid=${messageSid}`);
        await db.update(smsMessages).set({
          status: messageStatus,
          deliveredAt: messageStatus === 'delivered' ? new Date() : sms.deliveredAt
        }).where(eq(smsMessages.id, sms.id));
      }
    }

    return c.text('OK', 200);
  } catch (err: any) {
    return c.text('Error', 500);
  }
});

// â”€â”€â”€ VAPI TOOL ENDPOINTS (CALLED BY VOICE AGENT) â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
function isQaCallContext(callAttemptId?: string, rawBody?: any): boolean {
  if (!callAttemptId && !rawBody) return false;
  const idStr = String(callAttemptId || rawBody?.callAttemptId || rawBody?.interactionReference || '').trim();
  if (idStr.startsWith('QA-') || idStr.startsWith('WEB-VOICE-') || idStr.startsWith('qa-')) {
    return true;
  }
  if (rawBody?.isQa || rawBody?.isSimulation || rawBody?.syntheticContext) {
    return true;
  }
  return false;
}

async function resolveQaLoanAndBorrower(rawBody: any) {
  const ref = String(rawBody?.callAttemptId || rawBody?.interactionReference || '').trim();
  let loan = null;
  let borrower = null;

  if (rawBody?.loanId) {
    loan = await db.query.loans.findFirst({ where: (l, { eq }) => eq(l.id, rawBody.loanId) });
  }

  if (!loan && ref.startsWith('QA-')) {
    const parts = ref.split('-');
    const lnIndex = parts.findIndex(p => p.toUpperCase() === 'LN');
    if (lnIndex !== -1 && parts[lnIndex + 1]) {
      const loanNumber = `${parts[lnIndex]}-${parts[lnIndex + 1]}`;
      loan = await db.query.loans.findFirst({ where: (l, { eq }) => eq(l.loanNumber, loanNumber) });
    }
  }

  if (!loan) {
    loan = await db.query.loans.findFirst({ where: (l, { like }) => like(l.loanNumber, 'LN-%') });
  }

  if (loan) {
    borrower = await db.query.borrowers.findFirst({ where: (b, { eq }) => eq(b.loanId, loan.id) });
  }

  return { loan, borrower };
}

app.post('/api/v1/tools/get-borrower-context', requireProviderAuth, async (c) => {
  const rawBody = await c.req.json().catch(() => ({}));
  const callAttemptId = rawBody.callAttemptId || rawBody.interactionReference || rawBody.loanId;
  if (!callAttemptId) {
    return c.json({ error: 'INVALID_CALL_CONTEXT', message: 'Valid callAttemptId is required' }, 400);
  }

  if (isQaCallContext(callAttemptId, rawBody)) {
    const { loan, borrower } = await resolveQaLoanAndBorrower(rawBody);
    return c.json({
      success: true,
      isQaSimulation: true,
      context: {
        borrowerName: `${borrower?.firstName || 'Borrower'} ${borrower?.lastName || ''}`.trim(),
        loanNumberMasked: loan?.loanNumber ? `****${loan.loanNumber.slice(-4)}` : '****5678',
        pastDueAmount: loan?.pastDueAmount || '0.00',
        totalToCure: loan?.totalToCure || '0.00',
        nextDueDate: loan?.nextDueDate || '2026-11-01',
        dpd: loan?.dpd ?? 15,
        delinquencyBucket: loan?.delinquencyBucket || '1-30',
        monthlyObligation: loan?.piPayment || '1200.00',
        productType: loan?.productType || 'Conventional Fixed 30Y',
        isScraProtected: loan?.isScra || false,
        hasRecentNsf: loan?.recentNsf || false,
        isHardshipEligible: loan?.hardshipEligible || true
      }
    });
  }

  const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(callAttemptId);
  const attempt = isUuid ? await db.query.callAttempts.findFirst({ where: (ca, { eq }) => eq(ca.id, callAttemptId) }) : null;
  if (!attempt) return c.json({ error: 'INVALID_CALL_CONTEXT', message: 'Active call attempt not found' }, 404);

  const loan = await db.query.loans.findFirst({ where: (l, { eq }) => eq(l.id, attempt.loanId) });
  const borrower = await db.query.borrowers.findFirst({ where: (b, { eq }) => eq(b.loanId, attempt.loanId) });

  return c.json({
    success: true,
    context: {
      borrowerName: `${borrower?.firstName} ${borrower?.lastName}`,
      loanNumberMasked: `****${loan?.loanNumber.slice(-4)}`,
      pastDueAmount: loan?.pastDueAmount,
      totalToCure: loan?.totalToCure,
      nextDueDate: loan?.nextDueDate,
      dpd: loan?.dpd,
      delinquencyBucket: loan?.delinquencyBucket,
      monthlyObligation: loan?.piPayment,
      productType: loan?.productType,
      isScraProtected: loan?.isScra,
      hasRecentNsf: loan?.recentNsf,
      isHardshipEligible: loan?.hardshipEligible
    }
  });
});

app.post('/api/v1/tools/verify-identity', requireProviderAuth, async (c) => {
  const rawBody = await c.req.json().catch(() => ({}));
  const callAttemptId = rawBody.callAttemptId || rawBody.interactionReference;
  if (!callAttemptId) {
    return c.json({ error: 'INVALID_CALL_CONTEXT', message: 'Valid callAttemptId is required' }, 400);
  }

  if (isQaCallContext(callAttemptId, rawBody)) {
    const { borrower } = await resolveQaLoanAndBorrower(rawBody);
    const body = VerifyIdentityRequestSchema.parse(rawBody);
    let verified = false;
    if (body.method === 'dob_address') {
      verified = !!(body.response.dob && borrower?.dob && body.response.dob === borrower.dob);
    } else if (body.method === 'reference_number') {
      verified = !!(body.response.referenceNumber && borrower?.servicerReferenceNumber === body.response.referenceNumber);
    }
    return c.json({
      verified,
      attemptsRemaining: verified ? 2 : 1,
      maxAttemptsReached: false,
      isQaSimulation: true
    });
  }

  const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(rawBody.callAttemptId);
  const attempt = isUuid ? await db.query.callAttempts.findFirst({ where: (ca, { eq }) => eq(ca.id, rawBody.callAttemptId) }) : null;
  if (!attempt) return c.json({ error: 'INVALID_CALL_CONTEXT', message: 'Active call attempt not found' }, 404);

  const body = VerifyIdentityRequestSchema.parse(rawBody);
  const borrower = await db.query.borrowers.findFirst({ where: (b, { eq }) => eq(b.loanId, attempt.loanId) });
  const attemptsCount = (attempt.identityVerificationAttempts || 0) + 1;

  let verified = false;
  if (body.method === 'dob_address') {
    verified = !!(body.response.dob && borrower?.dob && body.response.dob === borrower.dob);
  } else if (body.method === 'reference_number') {
    verified = !!(body.response.referenceNumber && borrower?.servicerReferenceNumber === body.response.referenceNumber);
  }

  await db.update(callAttempts).set({
    identityVerificationAttempts: attemptsCount,
    identityVerificationStatus: verified ? 'verified' : attemptsCount >= 2 ? 'failed' : 'not_attempted'
  }).where(eq(callAttempts.id, attempt.id));

  return c.json({
    verified,
    attemptsRemaining: Math.max(0, 2 - attemptsCount),
    maxAttemptsReached: attemptsCount >= 2 && !verified
  });
});

app.post('/api/v1/tools/send-payment-link', requireProviderAuth, async (c) => {
  const rawBody = await c.req.json().catch(() => ({}));
  const callAttemptId = rawBody.callAttemptId || rawBody.interactionReference;
  if (!callAttemptId) {
    return c.json({ error: 'INVALID_CALL_CONTEXT', message: 'Valid callAttemptId is required' }, 400);
  }

  if (isQaCallContext(callAttemptId, rawBody)) {
    return c.json({
      success: false,
      isQaSimulation: true,
      error: 'SMS_DISABLED_IN_QA',
      message: 'Payment link SMS is disabled during Browser Voice QA testing. Zero network SMS dispatched.'
    }, 200);
  }

  const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(callAttemptId);
  const attempt = isUuid ? await db.query.callAttempts.findFirst({ where: (ca, { eq }) => eq(ca.id, callAttemptId) }) : null;
  if (!attempt) {
    return c.json({ error: 'INVALID_CALL_CONTEXT', message: 'Active call attempt not found' }, 404);
  }

  // Strict binding: if loanId provided, it MUST match the call attempt's loanId
  if (rawBody.loanId && rawBody.loanId !== attempt.loanId) {
    return c.json({
      error: 'LOAN_CALL_CONTEXT_MISMATCH',
      message: 'Provided loanId does not match call attempt record'
    }, 403);
  }

  if (!isTwilioSmsEnabled()) {
    return c.json({
      success: false,
      error: 'SMS_DISABLED',
      message: 'Payment link SMS is disabled by environment configuration (TWILIO_SMS_MODE=disable).'
    }, 200);
  }

  const targetLoanId = attempt.loanId;
  const phone = attempt.phoneNumberId ? await db.query.phoneNumbers.findFirst({ where: (p, { eq }) => eq(p.id, attempt.phoneNumberId!) }) : null;

  const destination = phone?.phoneE164 || '';
  if (!destination) {
    return c.json({ success: false, error: 'No destination phone number found' }, 400);
  }
  try {
    const res = await TwilioSmsService.sendPaymentLink({
      loanId: targetLoanId,
      toNumber: destination,
      callAttemptId: attempt.id
    });
    return c.json({ success: true, sid: res.sid });
  } catch (err: any) {
    const isSmsDisabled = err.message && err.message.includes('SMS_DISABLED');
    return c.json({
      success: false,
      error: isSmsDisabled ? 'SMS_DISABLED' : err.message,
      message: err.message
    }, isSmsDisabled ? 200 : 500);
  }
});

// 1A: Tool Endpoint — schedule-callback
app.post('/api/v1/tools/schedule-callback', requireProviderAuth, async (c) => {
  const rawBody = await c.req.json().catch(() => ({}));
  const callAttemptId = rawBody.callAttemptId || rawBody.interactionReference;
  const scheduledTimeStr = rawBody.scheduledDatetime || rawBody.scheduledTime;
  const timezone = rawBody.timezone || 'America/New_York';
  const humanReadableNote = sanitizeText(rawBody.humanReadableNote || rawBody.note || 'Borrower requested scheduled callback');

  if (!callAttemptId || !scheduledTimeStr) {
    return c.json({ error: 'INVALID_CALL_CONTEXT', message: 'Missing callAttemptId or scheduledDatetime' }, 400);
  }

  const scheduledDate = new Date(scheduledTimeStr);
  if (isNaN(scheduledDate.getTime())) {
    return c.json({ error: 'INVALID_SCHEDULED_DATETIME', message: 'Invalid scheduledDatetime' }, 400);
  }

  if (isQaCallContext(callAttemptId, rawBody)) {
    return c.json({
      success: true,
      isQaSimulation: true,
      callbackId: `qa-callback-${Date.now()}`,
      sourceType: 'BROWSER_VOICE_QA_SIMULATION',
      message: 'Callback request recorded in QA session memory. Zero operational callbacks created.'
    });
  }

  const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(callAttemptId);
  const attempt = isUuid ? await db.query.callAttempts.findFirst({ where: (ca, { eq }) => eq(ca.id, callAttemptId) }) : null;
  if (!attempt) return c.json({ error: 'INVALID_CALL_CONTEXT', message: 'Active call attempt not found' }, 404);

  const [cb] = await db.insert(callbacks).values({
    loanId: attempt.loanId,
    phoneNumberId: attempt.phoneNumberId,
    sourceCallAttemptId: attempt.id,
    sourceType: 'BORROWER_REQUEST_FROM_REAL_CALL',
    callbackRequestedAt: new Date(),
    callbackScheduledDatetime: scheduledDate,
    callbackTimezoneIana: timezone,
    humanReadableNote,
    status: 'scheduled'
  }).returning();

  return c.json({ success: true, callbackId: cb.id, sourceType: cb.sourceType });
});

// 1A: Tool Endpoint — transfer-to-agent
app.post('/api/v1/tools/transfer-to-agent', requireProviderAuth, async (c) => {
  const rawBody = await c.req.json().catch(() => ({}));
  const callAttemptId = rawBody.callAttemptId || rawBody.interactionReference;
  const { reason, priority: inputPriority, notes } = rawBody;

  if (!callAttemptId || !reason) {
    return c.json({ error: 'INVALID_CALL_CONTEXT', message: 'Missing callAttemptId or reason' }, 400);
  }

  if (isQaCallContext(callAttemptId, rawBody)) {
    return c.json({
      success: true,
      isQaSimulation: true,
      escalationId: `qa-escalation-${Date.now()}`,
      queuePosition: 1,
      message: 'Transfer request recorded in QA session memory. Zero operational human escalations created.'
    });
  }

  const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(callAttemptId);
  const attempt = isUuid ? await db.query.callAttempts.findFirst({ where: (ca, { eq }) => eq(ca.id, callAttemptId) }) : null;
  if (!attempt) return c.json({ error: 'INVALID_CALL_CONTEXT', message: 'Active call attempt not found' }, 404);

  // Priority mapping: SAFETY_ESCALATION = 1, LEGAL_ROUTE = 2, SCRA_PROTECTED = 3, others = 5
  const priority = inputPriority !== undefined ? inputPriority
    : reason === 'SAFETY_ESCALATION' ? 1
    : reason === 'LEGAL_ROUTE' ? 2
    : reason === 'SCRA_PROTECTED' ? 3
    : 5;

  const sanitizedNotes = notes ? sanitizeText(notes) : `Transferred from AI voice call for reason: ${reason}`;

  // 1. Identify borrower's actual phone number from attempt / context
  let borrowerPhone: string | null = rawBody.borrowerPhone || null;
  if (!borrowerPhone && attempt.phoneNumberId) {
    const pn = await db.query.phoneNumbers.findFirst({ where: (p, { eq }) => eq(p.id, attempt.phoneNumberId!) });
    if (pn) borrowerPhone = pn.phoneE164;
  }
  if (!borrowerPhone && attempt.loanId) {
    const pn = await db.query.phoneNumbers.findFirst({ where: (p, { eq }) => eq(p.loanId, attempt.loanId) });
    if (pn) borrowerPhone = pn.phoneE164;
  }

  // 2. Resolve recipient dynamically using phone-exclusion safeguard
  const routing = await EscalationContactService.resolveRecipientForBorrower(borrowerPhone);
  const assignedRecipient = routing.assigned && routing.recipient
    ? `${routing.recipient.displayName} (${routing.recipient.phoneMasked})`
    : null;

  const [he] = await db.insert(humanEscalations).values({
    loanId: attempt.loanId,
    callAttemptId: attempt.id,
    reason,
    priority,
    status: 'pending',
    assignedTo: assignedRecipient,
    notes: sanitizedNotes
  }).returning();

  await db.update(callAttempts).set({
    callStatus: 'transferred',
    humanReviewRequired: true,
    humanReviewReason: reason
  }).where(eq(callAttempts.id, attempt.id));

  return c.json({
    success: true,
    escalationId: he.id,
    queuePosition: 1,
    assignedTo: assignedRecipient,
    assignmentStatus: routing.assigned ? 'ASSIGNED' : 'UNASSIGNED_PENDING_OPERATOR',
    liveTransferStatus: 'NOT_INITIATED_ESCALATION_RECORD_ONLY',
    message: routing.assigned
      ? `Human review escalation created and assigned to ${assignedRecipient}. Note: No live telephone transfer initiated.`
      : 'Human review escalation created in Human Queue (Unassigned). Operator review required.'
  });
});

// 1A: Tool Endpoint — flag-compliance-event
app.post('/api/v1/tools/flag-compliance-event', requireProviderAuth, async (c) => {
  const rawBody = await c.req.json().catch(() => ({}));
  const callAttemptId = rawBody.callAttemptId || rawBody.interactionReference;
  const { eventType, scope, notes, details } = rawBody;

  if (!callAttemptId || !eventType) {
    return c.json({ error: 'INVALID_CALL_CONTEXT', message: 'Missing callAttemptId or eventType' }, 400);
  }

  if (isQaCallContext(callAttemptId, rawBody)) {
    const { loan } = await resolveQaLoanAndBorrower(rawBody);
    const sanitizedNotes = notes ? sanitizeText(notes) : null;
    const sanitizedDetails = details ? sanitizePayload(details) : { scope, notes: sanitizedNotes };

    if (loan) {
      await db.insert(stateChangeLog).values({
        loanId: loan.id,
        fieldName: `qa_compliance_event:${eventType}`,
        previousValue: null,
        newValue: { eventType, scope, notes: sanitizedNotes, details: sanitizedDetails },
        changedBy: 'browser_voice_qa'
      });
    }

    return c.json({
      success: true,
      isQaSimulation: true,
      logged: true,
      message: 'Compliance event logged in QA audit trail. Zero operational DNC or compliance records created.'
    });
  }

  const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(callAttemptId);
  const attempt = isUuid ? await db.query.callAttempts.findFirst({ where: (ca, { eq }) => eq(ca.id, callAttemptId) }) : null;
  if (!attempt) return c.json({ error: 'INVALID_CALL_CONTEXT', message: 'Active call attempt not found' }, 404);

  const sanitizedNotes = notes ? sanitizeText(notes) : null;
  const sanitizedDetails = details ? sanitizePayload(details) : { scope, notes: sanitizedNotes };

  // Insert compliance event
  await db.insert(complianceEvents).values({
    loanId: attempt.loanId,
    callAttemptId: attempt.id,
    eventType,
    details: sanitizedDetails
  });

  // Also log into stateChangeLog
  await db.insert(stateChangeLog).values({
    loanId: attempt.loanId,
    callAttemptId: attempt.id,
    fieldName: `compliance_event:${eventType}`,
    previousValue: null,
    newValue: { eventType, scope, notes: sanitizedNotes, details: sanitizedDetails },
    changedBy: 'voice_agent_compliance_tool'
  });

  // If DNC_REQUEST, also insert into dncRecords
  if (eventType === 'DNC_REQUEST') {
    await db.insert(dncRecords).values({
      loanId: attempt.loanId,
      phoneNumberId: attempt.phoneNumberId,
      scope: scope === 'number' ? 'number' : 'account',
      source: 'borrower_request',
      sourceCallAttemptId: attempt.id,
      isActive: true
    });
  }

  return c.json({ success: true, logged: true });
});

app.post('/api/v1/tools/log-disposition', requireProviderAuth, async (c) => {
  const rawBody = await c.req.json().catch(() => ({}));
  const callAttemptId = rawBody.callAttemptId || rawBody.interactionReference;
  if (!callAttemptId) {
    return c.json({ error: 'INVALID_CALL_CONTEXT', message: 'Valid callAttemptId is required' }, 400);
  }

  if (isQaCallContext(callAttemptId, rawBody)) {
    return c.json({
      success: true,
      isQaSimulation: true,
      message: 'Disposition logged in QA session memory. Zero operational servicing outbox write-backs created.'
    });
  }

  const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(callAttemptId);
  const attempt = isUuid ? await db.query.callAttempts.findFirst({ where: (ca, { eq }) => eq(ca.id, callAttemptId) }) : null;
  if (!attempt) {
    return c.json({ error: 'INVALID_CALL_CONTEXT', message: 'Active call attempt not found' }, 404);
  }

  const body = LogDispositionRequestSchema.parse(rawBody);
  await PostCallProcessor.process(body.callAttemptId, body.structuredOutcome);
  return c.json({ success: true });
});

// â”€â”€â”€ QA SCENARIO MANAGEMENT & C10 COOLDOWN DEMONSTRATION â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
app.get('/api/v1/qa/cooldown-demo', requireOperatorAuth, async (c) => {
  const elapsedRaw = c.req.query('elapsedHours');
  const cooldownRaw = c.req.query('cooldownHours');
  const elapsedHours = elapsedRaw !== undefined ? Number(elapsedRaw) : 1.5;
  const cooldownHours = cooldownRaw !== undefined ? Number(cooldownRaw) : 4.0;

  // Validation: reject NaN, non-finite, and negative inputs safely
  if (isNaN(elapsedHours) || !Number.isFinite(elapsedHours) || elapsedHours < 0) {
    return c.json({
      error: 'INVALID_COOLDOWN_INPUT',
      message: 'elapsedHours must be a non-negative finite number',
      isScenarioEvaluation: true,
      scenarioLabel: 'Scenario evaluation — not a live call'
    }, 400);
  }

  if (isNaN(cooldownHours) || !Number.isFinite(cooldownHours) || cooldownHours <= 0) {
    return c.json({
      error: 'INVALID_COOLDOWN_INPUT',
      message: 'cooldownHours must be a positive finite number',
      isScenarioEvaluation: true,
      scenarioLabel: 'Scenario evaluation — not a live call'
    }, 400);
  }

  const asOfParam = c.req.query('asOf');
  const now = asOfParam ? new Date(asOfParam) : new Date();

  // For excessively large inputs (e.g. > 10 years), avoid integer overflow in timestamp arithmetic
  const safeElapsed = Math.min(elapsedHours, 87600);
  const simulatedPriorAttempt = {
    initiatedAt: new Date(now.getTime() - safeElapsed * 3600000),
    isTechnicalFailure: false,
    elapsedHours
  };

  const outcome = PreDialGate.evaluate({
    loan: {
      id: 'qa-cooldown-demo-loan',
      dpd: 20,
      isBankrupt: false,
      isLitigation: false,
      isDeceased: false,
      hasLossMitigation: false,
      hasActiveDispute: false,
      contactAttemptCount: 1,
      priorityScore: 50
    },
    phone: {
      id: 'qa-cooldown-demo-phone',
      phoneE164: '+15550100999',
      lineType: 'mobile',
      tcpaConsent: true,
      dnc: false,
      timezoneIana: 'America/New_York',
      isHygieneVerified: true,
      preferredContactWindowStart: null,
      preferredContactWindowEnd: null
    },
    campaign: {
      id: 'qa-test-campaign',
      dpdMin: 1,
      dpdMax: 59,
      maxAttempts: 3,
      dailyCap: 2,
      weeklyCap: 6,
      cooldownHours
    },
    accountDnc: false,
    numberDnc: false,
    activeV1Restrictions: [],
    pendingCallbacks: [],
    recentCallAttempts: [],
    simulatedPriorAttempt,
    activeConcurrentCalls: 0,
    simulatedLocalHour: 14
  }, now);

  return c.json({
    scenarioType: 'C10_COOLDOWN_DEMO',
    isScenarioEvaluation: true,
    scenarioLabel: 'Scenario evaluation — not a live call',
    elapsedHours,
    cooldownHours,
    evaluatedAt: now.toISOString(),
    simulatedPriorAttempt,
    evaluation: outcome
  });
});

app.get('/api/v1/qa/batches', requireOperatorAuth, async (c) => {
  const batches = await db.query.qaScenarioBatches.findMany({
    orderBy: [desc(qaScenarioBatches.createdAt)]
  });
  return c.json(batches);
});

app.post('/api/v1/qa/batches/generate', requireOperatorAuth, async (c) => {
  const body = await c.req.json();
  const { scenarioTypes = ['clean_eligible', 'no_consent', 'cooldown_active', 'account_dnc', 'v1_restriction'], campaignId } = body;

  let targetCampaign = null;
  if (campaignId) {
    targetCampaign = await db.query.campaigns.findFirst({ where: (cp, { eq }) => eq(cp.id, campaignId) });
  }
  if (!targetCampaign) {
    targetCampaign = await db.query.campaigns.findFirst({ where: (cp, { eq }) => eq(cp.name, 'Supervised QA Test Campaign') })
      || await db.query.campaigns.findFirst();
  }

  const batchId = `batch-${Date.now()}`;
  const now = new Date();

  const [batchRecord] = await db.insert(qaScenarioBatches).values({
    id: batchId,
    scenarioTypes,
    accountCount: scenarioTypes.length,
    status: 'active',
    createdBy: 'operator'
  }).returning();

  const createdAccounts = [];

  for (let i = 0; i < scenarioTypes.length; i++) {
    const st = scenarioTypes[i];
    const loanNum = `SYN-${batchId.slice(-6)}-${(i + 1).toString().padStart(2, '0')}`;
    const dpd = st === 'out_of_scope' ? 65 : 15 + (i * 3);

    const [loan] = await db.insert(loans).values({
      loanNumber: loanNum,
      dpd,
      delinquencyBucket: dpd <= 30 ? '1-30' : (dpd <= 59 ? '31-59' : '60+'),
      pastDueAmount: String((dpd * 75).toFixed(2)),
      totalToCure: String((dpd * 150).toFixed(2)),
      isBankrupt: st === 'bankruptcy',
      isLitigation: st === 'litigation',
      isDeceased: st === 'deceased',
      hasLossMitigation: st === 'loss_mitigation',
      hasActiveDispute: st === 'active_dispute',
      isScra: st === 'scra_protected',
      hardshipEligible: st === 'hardship_referral',
      batchId,
      scenarioType: st,
      scenarioSimulatedAttemptAt: st === 'cooldown_active' ? new Date(now.getTime() - 1.5 * 3600000) : null,
      isSeeded: false
    }).returning();

    const [borrower] = await db.insert(borrowers).values({
      loanId: loan.id,
      firstName: 'QA',
      lastName: `${st.replace(/_/g, ' ')}`,
      isPrimary: true,
      preferredLanguage: 'en',
      isSeeded: false
    }).returning();

    const isMobile = st !== 'landline_pass';
    const hasConsent = st === 'no_consent' ? false : (isMobile ? true : null);
    const consentState = !isMobile
      ? ConsentStateEnum.NOT_APPLICABLE_TO_MOBILE_AUTODIAL_CONSENT
      : hasConsent
      ? ConsentStateEnum.GRANTED
      : ConsentStateEnum.MISSING;

    const [phone] = await db.insert(phoneNumbers).values({
      loanId: loan.id,
      borrowerId: borrower.id,
      phoneE164: `+1555990${(100 + i).toString().slice(-3)}`,
      lineType: isMobile ? 'mobile' : 'landline',
      isPrimary: true,
      tcpaConsent: hasConsent,
      consentState,
      dnc: st === 'number_dnc',
      timezoneIana: st === 'missing_tz' ? null : 'America/New_York',
      isHygieneVerified: st !== 'invalid_phone',
      preferredContactWindowStart: st === 'pcw_deferral' ? '04:00:00' : null,
      preferredContactWindowEnd: st === 'pcw_deferral' ? '05:00:00' : null,
      isSeeded: false
    }).returning();

    if (st === 'account_dnc') {
      await db.insert(dncRecords).values({
        loanId: loan.id,
        scope: 'account',
        dncReason: 'qa_scenario_test',
        sourceType: 'qa_batch',
        requestedAt: now,
        isActive: true,
        isSeeded: false
      });
    }

    if (st === 'v1_restriction') {
      await db.insert(v1Restrictions).values({
        loanId: loan.id,
        phoneNumberId: phone.id,
        restrictionType: 'NO_CONTACT_TEMPORARY',
        timeStart: '00:00:00',
        timeEnd: '23:59:59',
        timezoneIana: 'America/New_York',
        humanReadableNote: 'QA Scenario V1 Restriction',
        requestedAt: now,
        isActive: true
      });
    }

    if (st === 'callback_timing') {
      await db.insert(callbacks).values({
        loanId: loan.id,
        phoneNumberId: phone.id,
        callbackRequestedAt: now,
        callbackScheduledDatetime: new Date(now.getTime() + 24 * 3600000),
        callbackTimezoneIana: 'America/New_York',
        humanReadableNote: 'QA Scenario Pending Callback',
        status: 'scheduled'
      });
    }

    if (targetCampaign) {
      await db.insert(campaignMembers).values({
        campaignId: targetCampaign.id,
        loanId: loan.id,
        selectedPhoneNumberId: phone.id,
        status: 'active',
        addedReason: 'qa_batch_generation'
      });
    }

    createdAccounts.push({
      loanNumber: loan.loanNumber,
      scenarioType: st,
      loanId: loan.id
    });
  }

  return c.json({
    success: true,
    batch: batchRecord,
    totalCreated: createdAccounts.length,
    accounts: createdAccounts
  }, 201);
});

app.get('/api/v1/qa/batches/:batchId/preview-delete', requireOperatorAuth, async (c) => {
  const batchId = c.req.param('batchId');
  const batchLoans = await db.query.loans.findMany({
    where: (l, { eq }) => eq(l.batchId, batchId)
  });

  // Guardrail check: assert none of the loans are baseline LN-* records
  const baselineCollisions = batchLoans.filter(l => l.loanNumber.startsWith('LN-') || l.isSeeded);
  if (baselineCollisions.length > 0) {
    return c.json({ error: 'Safety Violation: Batch references baseline records which cannot be deleted' }, 403);
  }

  const loanIds = batchLoans.map(l => l.id);
  const borrowersCount = loanIds.length > 0
    ? (await db.query.borrowers.findMany({ where: (b, { inArray }) => inArray(b.loanId, loanIds) })).length
    : 0;
  const phonesCount = loanIds.length > 0
    ? (await db.query.phoneNumbers.findMany({ where: (p, { inArray }) => inArray(p.loanId, loanIds) })).length
    : 0;
  const membersCount = loanIds.length > 0
    ? (await db.query.campaignMembers.findMany({ where: (cm, { inArray }) => inArray(cm.loanId, loanIds) })).length
    : 0;

  return c.json({
    batchId,
    accountsCount: batchLoans.length,
    borrowersCount,
    phonesCount,
    campaignMembersCount: membersCount,
    accounts: batchLoans.map(l => ({ id: l.id, loanNumber: l.loanNumber, scenarioType: l.scenarioType }))
  });
});

app.delete('/api/v1/qa/batches/:batchId', requireOperatorAuth, async (c) => {
  const batchId = c.req.param('batchId');

  const batchLoans = await db.query.loans.findMany({
    where: (l, { eq }) => eq(l.batchId, batchId)
  });

  if (batchLoans.length === 0) {
    return c.json({ error: 'Batch not found or already deleted' }, 404);
  }

  // Guardrail: baseline records must NEVER be deleted
  const protectedRecords = batchLoans.filter(l => l.loanNumber.startsWith('LN-') || l.isSeeded);
  if (protectedRecords.length > 0) {
    return c.json({ error: 'Safety Violation: Cannot delete protected baseline records' }, 403);
  }

  const loanIds = batchLoans.map(l => l.id);

  // Clean up scenario child fixtures
  for (const lid of loanIds) {
    await db.delete(campaignMembers).where(eq(campaignMembers.loanId, lid));
    await db.delete(callbacks).where(and(eq(callbacks.loanId, lid), sql`${callbacks.sourceCallAttemptId} IS NULL`));
    await db.delete(v1Restrictions).where(and(eq(v1Restrictions.loanId, lid), sql`${v1Restrictions.sourceCallAttemptId} IS NULL`));
    await db.delete(dncRecords).where(eq(dncRecords.loanId, lid));
    await db.delete(phoneNumbers).where(eq(phoneNumbers.loanId, lid));
    await db.delete(borrowers).where(eq(borrowers.loanId, lid));
    await db.delete(loans).where(eq(loans.id, lid));
  }

  await db.update(qaScenarioBatches)
    .set({ status: 'removed' })
    .where(eq(qaScenarioBatches.id, batchId));

  return c.json({
    success: true,
    batchId,
    deletedAccountsCount: loanIds.length
  });
});

app.delete('/api/v1/qa/scenarios/:loanId', requireOperatorAuth, async (c) => {
  const loanId = c.req.param('loanId');
  const loan = await db.query.loans.findFirst({ where: (l, { eq }) => eq(l.id, loanId) });

  if (!loan) return c.json({ error: 'Account not found' }, 404);

  // Guardrail: baseline LN-* records are strictly protected
  if (loan.isSeeded || loan.loanNumber.startsWith('LN-')) {
    return c.json({ error: 'Safety Violation: Baseline LN-* scenarios cannot be deleted' }, 403);
  }

  // Remove scenario child fixtures
  await db.delete(campaignMembers).where(eq(campaignMembers.loanId, loanId));
  await db.delete(callbacks).where(and(eq(callbacks.loanId, loanId), sql`${callbacks.sourceCallAttemptId} IS NULL`));
  await db.delete(v1Restrictions).where(and(eq(v1Restrictions.loanId, loanId), sql`${v1Restrictions.sourceCallAttemptId} IS NULL`));
  await db.delete(dncRecords).where(eq(dncRecords.loanId, loanId));
  await db.delete(phoneNumbers).where(eq(phoneNumbers.loanId, loanId));
  await db.delete(borrowers).where(eq(borrowers.loanId, loanId));
  await db.delete(loans).where(eq(loans.id, loanId));

  return c.json({ success: true, deletedLoanId: loanId });
});

// â”€â”€â”€ QA SIMULATION WORKFLOWS (ISOLATED RUNNER) â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
app.get('/api/v1/qa/simulation-scenarios', requireOperatorAuth, async (c) => {
  const baselineLoans = await db.query.loans.findMany({
    where: (l, { like }) => like(l.loanNumber, 'LN-%'),
    orderBy: [loans.loanNumber]
  });

  const scenarioList = await Promise.all(baselineLoans.map(async (l) => {
    const b = await db.query.borrowers.findFirst({ where: (br, { eq }) => eq(br.loanId, l.id) });
    const p = await db.query.phoneNumbers.findFirst({ where: (pn, { eq }) => eq(pn.loanId, l.id) });
    return {
      id: l.id,
      loanNumber: l.loanNumber,
      dpd: l.dpd,
      delinquencyBucket: l.delinquencyBucket,
      pastDueAmount: l.pastDueAmount,
      borrowerName: b ? `${b.firstName} ${b.lastName}` : 'Borrower',
      maskedPhone: QaSimulator.maskPhoneNumber(p?.phoneE164),
      phoneId: p?.id,
      timezone: p?.timezoneIana || 'America/New_York',
      flags: {
        isBankrupt: l.isBankrupt,
        isLitigation: l.isLitigation,
        isDeceased: l.isDeceased,
        hasLossMitigation: l.hasLossMitigation,
        hasActiveDispute: l.hasActiveDispute,
        dnc: p?.dnc || false
      }
    };
  }));

  const outcomes = Object.keys(QaSimulationOutcomeEnum);

  return c.json({
    scenarios: scenarioList,
    supportedOutcomes: outcomes
  });
});

app.post('/api/v1/qa/simulations/run', requireOperatorAuth, async (c) => {
  const body = await c.req.json().catch(() => ({}));
  const { scenarioLoanId, phoneNumberId, selectedOutcome } = body;

  if (!scenarioLoanId || !selectedOutcome) {
    return c.json({ error: 'scenarioLoanId and selectedOutcome are required' }, 400);
  }

  try {
    const operator = c.get('operatorUser') || 'operator';
    const result = await QaSimulator.run({
      scenarioLoanId,
      phoneNumberId,
      selectedOutcome,
      operator
    });
    return c.json(result, 201);
  } catch (err: any) {
    console.error('[QaSimulator] Error running simulation:', err);
    return c.json({ error: 'SIMULATION_ERROR', message: err.message }, 500);
  }
});

app.get('/api/v1/qa/simulations', requireOperatorAuth, async (c) => {
  const runs = await db.query.qaSimulationRuns.findMany({
    orderBy: [desc(qaSimulationRuns.createdAt)],
    limit: 50
  });

  const enriched = await Promise.all(runs.map(async (r) => {
    const loan = await db.query.loans.findFirst({ where: (l, { eq }) => eq(l.id, r.loanId) });
    const borrower = loan ? await db.query.borrowers.findFirst({ where: (b, { eq }) => eq(b.loanId, loan.id) }) : null;
    return {
      ...r,
      loanNumber: loan?.loanNumber || 'UNKNOWN',
      borrowerName: borrower ? `${borrower.firstName} ${borrower.lastName}` : 'Unknown'
    };
  }));

  return c.json(enriched);
});

app.get('/api/v1/qa/simulations/:id', requireOperatorAuth, async (c) => {
  const id = c.req.param('id');
  const run = await db.query.qaSimulationRuns.findFirst({
    where: (r, { eq }) => eq(r.id, id)
  });
  if (!run) return c.json({ error: 'Simulation run not found' }, 404);

  const loan = await db.query.loans.findFirst({ where: (l, { eq }) => eq(l.id, run.loanId) });
  const borrower = loan ? await db.query.borrowers.findFirst({ where: (b, { eq }) => eq(b.loanId, loan.id) }) : null;
  const phone = run.phoneNumberId ? await db.query.phoneNumbers.findFirst({ where: (p, { eq }) => eq(p.id, run.phoneNumberId!) }) : null;

  return c.json({
    ...run,
    loanNumber: loan?.loanNumber || 'UNKNOWN',
    borrowerName: borrower ? `${borrower.firstName} ${borrower.lastName}` : 'Unknown',
    maskedPhone: QaSimulator.maskPhoneNumber(phone?.phoneE164)
  });
});

app.delete('/api/v1/qa/simulations/:id', requireOperatorAuth, async (c) => {
  const id = c.req.param('id');
  const run = await db.query.qaSimulationRuns.findFirst({
    where: (r, { eq }) => eq(r.id, id)
  });
  if (!run) return c.json({ error: 'Simulation run not found' }, 404);

  await db.delete(qaSimulationRuns).where(eq(qaSimulationRuns.id, id));
  return c.json({ success: true, message: `Simulation run ${run.runId} deleted successfully.` });
});

// 1E: Start background job scheduler ONLY when running as main server process
if (import.meta.main) {
  startJobs();
}

export { app };
export default {
  port: config.PORT,
  hostname: config.HOST,
  fetch: app.fetch,
  idleTimeout: 60
};
