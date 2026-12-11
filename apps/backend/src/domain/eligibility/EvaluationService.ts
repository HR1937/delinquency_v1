import {config} from '../../config';
import {isAutomaticBorrowerCallback} from '../campaigns/CallbackKind';
import {authorizedTelephoneContact} from '../accounts/AuthorizedTelephone';
import { db } from '../../db/client';
import {currentDpd,delinquencyBucket} from '../accounts/ServicingClock';
import { PreDialGate } from './PreDialGate';
import { desc } from 'drizzle-orm';
import { callAttempts } from '../../db/schema';
import { isReferenceAccount,isBrowserTestAccount } from '../accounts/RecordProvenance';

/** One read per source table for a campaign view, rather than repeating every query for each member. */
export async function loadEligibilitySnapshot() {
  const [loans,campaigns,phones,borrowers,dnc,restrictions,callbacks,attempts,sessions,resets]=await Promise.all([
    db.query.loans.findMany(),db.query.campaigns.findMany(),db.query.phoneNumbers.findMany(),db.query.borrowers.findMany(),db.query.dncRecords.findMany(),db.query.v1Restrictions.findMany(),db.query.callbacks.findMany(),db.query.callAttempts.findMany(),db.query.conversationSessions.findMany(),db.query.stateChangeLog.findMany({where:(s,{eq})=>eq(s.fieldName,'test_contact_frequency_reset')}),
  ]);
  return {loans,campaigns,phones,borrowers,dnc,restrictions,callbacks,attempts,sessions,resets};
}
export type EligibilitySnapshot=Awaited<ReturnType<typeof loadEligibilitySnapshot>>;

export async function evaluateContact(loanId: string, campaignId?: string, phoneId?: string, channel: 'browser' | 'telephone' = 'telephone', now = new Date(), excludeAttemptId?: string, snapshot?:EligibilitySnapshot) {
  const loan = snapshot?snapshot.loans.find(l=>l.id===loanId):await db.query.loans.findFirst({ where: (l, { eq }) => eq(l.id, loanId) });
  if (!loan) throw new Error('Account not found');
  loan.dpd=currentDpd(loan,now);loan.delinquencyBucket=delinquencyBucket(loan.dpd);
  const browserTest=isBrowserTestAccount(loan);
  if (isReferenceAccount(loan)&&!browserTest) throw new Error('REFERENCE_ACCOUNT: Seeded and generated accounts are retained for reference and cannot enter live operations.');
  const campaign = campaignId ? (snapshot?snapshot.campaigns.find(c=>c.id===campaignId):await db.query.campaigns.findFirst({ where: (c, { eq }) => eq(c.id, campaignId) })) : null;
  if (campaignId && !campaign) throw new Error('Campaign not found');
  const phones = snapshot?snapshot.phones.filter(p=>p.loanId===loanId):await db.query.phoneNumbers.findMany({ where: (p, { eq }) => eq(p.loanId, loanId) });
  const phone = phoneId ? phones.find(p => p.id === phoneId) : phones.find(p => p.isPrimary && p.isActive) || phones.find(p => p.isActive);
  if (!phone) throw new Error('An active contact belonging to this account is required');
  const authorizedTelephone=browserTest&&channel==='telephone'?!!(await authorizedTelephoneContact(loan,phone,campaign)):false;
  const [dnc, restrictions, callbacks, attempts, sessions, activeTelephone] = snapshot? [snapshot.dnc.filter(d=>d.loanId===loanId&&d.isActive),snapshot.restrictions.filter(r=>r.loanId===loanId&&r.isActive),snapshot.callbacks.filter(c=>c.loanId===loanId&&c.status==='scheduled'),snapshot.attempts.filter(a=>a.loanId===loanId).sort((a,b)=>b.initiatedAt.getTime()-a.initiatedAt.getTime()),snapshot.sessions,snapshot.attempts.filter(a=>['initiated','dispatch_requested','dispatch_unconfirmed','provider_accepted','queued','ringing','answered','in-progress'].includes(a.callStatus))] : await Promise.all([
    db.query.dncRecords.findMany({ where: (d, { and, eq }) => and(eq(d.loanId, loanId), eq(d.isActive, true)) }),
    db.query.v1Restrictions.findMany({ where: (v, { and, eq }) => and(eq(v.loanId, loanId), eq(v.isActive, true)) }),
    db.query.callbacks.findMany({ where: (c, { and, eq }) => and(eq(c.loanId, loanId), eq(c.status, 'scheduled')) }),
    db.query.callAttempts.findMany({ where: (a, { eq }) => eq(a.loanId, loanId), orderBy: [desc(callAttempts.initiatedAt)] }),
    db.query.conversationSessions.findMany(),
    db.query.callAttempts.findMany({ where: (a, { inArray }) => inArray(a.callStatus, ['initiated','dispatch_requested','dispatch_unconfirmed','provider_accepted','queued','ringing','answered','in-progress']) }),
  ]);
  const resets=browserTest?(snapshot?.resets||await db.query.stateChangeLog.findMany({where:(s,{and,eq})=>and(eq(s.loanId,loanId),eq(s.fieldName,'test_contact_frequency_reset'))})):[];
  const resetAt=browserTest?Math.max(0,...resets.filter(r=>r.loanId===loanId).map(r=>Date.parse((r.newValue as any)?.resetAt||'' )||0)):0;
  const reset=resets.filter(r=>r.loanId===loanId).sort((a,b)=>Date.parse((b.newValue as any)?.resetAt||'')-Date.parse((a.newValue as any)?.resetAt||''))[0];
  const excludedIds=(reset?.newValue as any)?.excludedAttemptIds;
  const countedAttempts=resetAt?attempts.filter(a=>Array.isArray(excludedIds)?!excludedIds.includes(a.id):a.initiatedAt.getTime()>resetAt):attempts;
  const evaluation = PreDialGate.evaluate({
    channel, loan:resetAt?{...loan,contactAttemptCount:countedAttempts.filter(a=>!a.isTechnicalFailure).length}:loan, phone,maxConcurrentAllowed:channel==='telephone'?config.DIALER_MAX_CONCURRENT_CALLS:undefined,isBrowserTest:browserTest,isOwnerAuthorizedTelephoneTest:authorizedTelephone,
    ...(browserTest&&loan.scenarioType==='browser_demo:LN-100017'?{simulatedPriorAttempt:{initiatedAt:new Date(now.getTime()-3600000)}}:{}),
    campaign: campaign || { id: 'account-preview', dpdMin: 1, dpdMax: 59, maxAttempts: 3, dailyCap: 2, weeklyCap: 6, cooldownHours: 4 },
    accountDnc: dnc.some(d => d.scope === 'account' || d.scope === 'both'),
    numberDnc: dnc.some(d => d.phoneNumberId === phone.id && ['number', 'both'].includes(d.scope)),
    activeV1Restrictions: restrictions.filter(r => (!r.phoneNumberId || r.phoneNumberId === phone.id) && (!r.restrictionStart || r.restrictionStart <= now) && (!r.restrictionEnd || r.restrictionEnd > now)),
    pendingCallbacks: callbacks,
    requestedCallbackDue:channel==='telephone'&&callbacks.some(c=>isAutomaticBorrowerCallback(c)&&c.sourceType.startsWith('BORROWER_REQUEST')&&(!c.phoneNumberId||c.phoneNumberId===phone.id)&&c.callbackScheduledDatetime<=now),
    recentCallAttempts: countedAttempts.filter(a => a.id !== excludeAttemptId && !(channel==='browser'&&browserTest&&a.callMode==='OWNER_AUTHORIZED_TEST')),
    activeConcurrentCalls: channel === 'browser' ? sessions.filter(s => ['connecting', 'connected', 'in_progress'].includes(s.sessionStatus) && !s.endedAt && now.getTime() - s.startedAt.getTime() < 3600000).length : activeTelephone.filter(a => a.id !== excludeAttemptId && !a.endedAt).length,
  }, now);
  if(browserTest&&channel==='telephone'&&!authorizedTelephone){evaluation.eligible=false;evaluation.reason='This account permits browser audio. Telephone calls require separate explicit owner authorization.';evaluation.finalResult='BLOCKED_OTHER' as any;}
  const borrower = snapshot?snapshot.borrowers.find(b=>b.loanId===loanId&&b.id===phone.borrowerId):await db.query.borrowers.findFirst({ where: (b, { and, eq }) => and(eq(b.loanId, loanId), eq(b.id, phone.borrowerId)) });
  return { loan, campaign, phone, borrower, evaluation, dnc, restrictions, callbacks };
}
