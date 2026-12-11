import {isAutomaticBorrowerCallback} from '../domain/campaigns/CallbackKind';
import {resolveMembershipContact} from '../domain/campaigns/MembershipContact';
import {currentDpd} from '../domain/accounts/ServicingClock';
import {sql} from 'drizzle-orm';
import {campaignQueueOrder,queueRank} from '../domain/campaigns/QueueOrder';
import {urgentServicingRequests,readUrgentServicingRequest} from '../domain/servicing/UrgentServicing';
import {CampaignDialer,startAutomaticCampaign} from '../jobs/CampaignDialer';
import {localDate,calendarDays} from '../domain/accounts/ServicingClock';
import {refreshServicingDates} from '../domain/accounts/ServicingClockService';
import { TelephoneDestinationPolicy } from '../providers/twilio/TelephoneDestinationPolicy';
import { Hono } from 'hono';
import { db } from '../db/client';
import { requireOperatorAuth } from '../utils/security';
import { config } from '../config';
import { eq } from 'drizzle-orm';
import { stateChangeLog, campaigns, scheduledJobs, campaignMembers, campaignMembershipAudit, borrowers } from '../db/schema';
import { evaluateContact,loadEligibilitySnapshot } from '../domain/eligibility/EvaluationService';
import { VapiClient } from '../providers/vapi/VapiClient';
import twilio from 'twilio';
import { isReferenceAccount,isBrowserTestAccount,matchesAccountScope } from '../domain/accounts/RecordProvenance';

export const operationsRoutes = new Hono();
operationsRoutes.use('*', requireOperatorAuth);
operationsRoutes.post('/accounts/:id/reset-test-frequency',async c=>{const loan=await db.query.loans.findFirst({where:(l,{eq})=>eq(l.id,c.req.param('id'))});if(!loan||loan.recordPurpose!=='browser_test')return c.json({error:'This reset is available only for synthetic test accounts.'},422);await db.insert(stateChangeLog).values({loanId:loan.id,fieldName:'test_contact_frequency_reset',newValue:{resetAt:new Date().toISOString(),excludedAttemptIds:(await db.query.callAttempts.findMany({where:(a,{eq})=>eq(a.loanId,loan.id)})).map(a=>a.id)},reason:'Operator explicitly reset test attempt limits and cooldown; call history preserved.',changedBy:'operator'});return c.json({success:true,message:'Test frequency reset. Call history retained; no call placed.'});});
operationsRoutes.post('/accounts/:id/campaign',async c=>{
 const body=await c.req.json(),id=c.req.param('id');
 if(!body.toCampaignId||body.toCampaignId===body.fromCampaignId)return c.json({error:'Choose a different matching campaign.'},422);
 try{await db.transaction(async tx=>{
  await tx.execute(sql`SELECT id FROM loans WHERE id=${id} FOR UPDATE`);
  const loan=await tx.query.loans.findFirst({where:(l,{eq})=>eq(l.id,id)}),target=await tx.query.campaigns.findFirst({where:(p,{eq})=>eq(p.id,body.toCampaignId)});
  if(!loan||!target||['archived','completed'].includes(target.status))throw new Error('Account or destination campaign unavailable.');
  const phones=await tx.query.phoneNumbers.findMany({where:(p,{eq})=>eq(p.loanId,id)});
  const existing=await tx.query.campaignMembers.findFirst({where:(m,{and,eq})=>and(eq(m.loanId,id),eq(m.campaignId,target.id))});
  const phoneId=resolveMembershipContact({...loan,dpd:currentDpd(loan)},target,phones,body.phoneId,existing?.selectedPhoneNumberId);
  if(existing)await tx.execute(sql`UPDATE campaign_members SET status='active',selected_phone_number_id=${phoneId},updated_at=now() WHERE id=${existing.id}`);
  else await tx.insert(campaignMembers).values({campaignId:target.id,loanId:id,selectedPhoneNumberId:phoneId,status:'active',addedReason:'operator_campaign_move'});
  if(body.fromCampaignId)await tx.execute(sql`UPDATE campaign_members SET status='removed',updated_at=now() WHERE loan_id=${id} AND campaign_id=${body.fromCampaignId}`);
  await tx.insert(campaignMembershipAudit).values({campaignId:target.id,loanId:id,action:'moved',newStatus:'active',reason:'Operator moved account to its current DPD campaign.',performedBy:'operator',details:{fromCampaignId:body.fromCampaignId,phoneId}});
 });return c.json({success:true});}catch(e){return c.json({error:(e as Error).message},422);}
});
operationsRoutes.get('/servicing-urgent',async c=>c.json((await urgentServicingRequests()).filter(n=>n.loan&&matchesAccountScope(n.loan,c.req.query('scope')))));
operationsRoutes.post('/servicing-urgent/:id/read',async c=>(await readUrgentServicingRequest(c.req.param('id')))?c.json({success:true}):c.json({error:'Urgent request not found'},404));
operationsRoutes.post('/campaigns/:id/start',async c=>{const result=await startAutomaticCampaign(c.req.param('id'));return c.json(result,result.success?200:423);});
operationsRoutes.get('/dialer',async c=>c.json({heartbeat:CampaignDialer.heartbeat,maxConcurrentCalls:config.DIALER_MAX_CONCURRENT_CALLS,minIntervalSeconds:config.DIALER_MIN_INTERVAL_SECONDS}));
operationsRoutes.post('/campaigns/:id/queue-order',async c=>{const id=c.req.param('id');const body=await c.req.json();const members=await db.query.campaignMembers.findMany({where:(m,{and,eq})=>and(eq(m.campaignId,id),eq(m.status,'active'))});const ids=body.memberIds;if(!Array.isArray(ids)||new Set(ids).size!==ids.length||ids.length!==members.length||ids.some((v:string)=>!members.some(m=>m.id===v)))return c.json({error:'Queue order must contain every active membership exactly once. Refresh and retry.'},409);await db.insert(stateChangeLog).values({fieldName:`campaign_queue_order:${id}`,newValue:{memberIds:ids},changedBy:'operator_queue_order'});return c.json({success:true});});
operationsRoutes.get('/handoff-history',async c=>{const [rows,staff]=await Promise.all([db.query.humanHandoffs.findMany({orderBy:(h,{desc})=>[desc(h.createdAt)],limit:100}),db.query.qaEscalationRecipients.findMany()]);return c.json(rows.map(h=>({...h,staffName:staff.find(s=>s.id===h.contactId)?.displayName,attemptedStaff:(h.attemptedContactIds as string[]||[]).map(id=>{const p=staff.find(s=>s.id===id);return p?`${p.displayName} (ending ${p.phoneE164.slice(-4)})`:'Unknown representative';})})));});
operationsRoutes.get('/summary', async c => {
  const [allAccounts, allContacts, camps, allMembers, allSessions, allCalls, allJobs, allEscalations, allOutbox, allDnc, allHandoffs] = await Promise.all([
    // Keep every summary input, without transferring transcripts, provider payloads or other unused fields.
    db.query.loans.findMany({columns:{id:true,recordPurpose:true,isSeeded:true,batchId:true,scenarioType:true}}),
    db.query.phoneNumbers.findMany({columns:{loanId:true,isActive:true,isVerified:true}}),
    db.query.campaigns.findMany({columns:{id:true,status:true,recordPurpose:true,name:true}}),
    db.query.campaignMembers.findMany({columns:{loanId:true,campaignId:true,status:true}}),
    db.query.conversationSessions.findMany({columns:{id:true,loanId:true,endedAt:true,sessionStatus:true}}),
    db.query.callAttempts.findMany({columns:{loanId:true,isRightPartyContact:true,callStatus:true}}),
    db.query.scheduledJobs.findMany({columns:{loanId:true,jobType:true,status:true,dueAtUtc:true}}),
    db.query.humanEscalations.findMany({columns:{loanId:true,status:true}}),
    db.query.servicingOutbox.findMany({columns:{loanId:true,deliveryStatus:true}}),
    db.query.dncRecords.findMany({columns:{loanId:true,isActive:true,scope:true}}),
    db.query.humanHandoffs.findMany({columns:{conversationSessionId:true,status:true}}),
  ]);
  const accounts = allAccounts.filter(a => matchesAccountScope(a,c.req.query('scope')));
  const ids = new Set(accounts.map(a => a.id));
  const current = <T extends {loanId: string | null}>(rows: T[]) => rows.filter(r => r.loanId !== null && ids.has(r.loanId));
  const contacts = current(allContacts), members = current(allMembers), sessions = current(allSessions), calls = current(allCalls);
  const jobs = current(allJobs), escalations = current(allEscalations), outbox = current(allOutbox), dnc = current(allDnc);
  const activeSessionIds=new Set(sessions.filter(s=>!s.endedAt&&['connecting','connected','in_progress'].includes(s.sessionStatus)).map(s=>s.id));
  for(const h of allHandoffs)if(['reserved','retry_pending','ringing','accepted','connecting','connected'].includes(h.status)&&sessions.some(s=>s.id===h.conversationSessionId))activeSessionIds.add(h.conversationSessionId);
  const now = new Date();
  const operationalCampaigns = camps.filter(camp => camp.status !== 'archived' && (c.req.query('scope')==='browser_test'?camp.recordPurpose==='browser_test':camp.recordPurpose!=='browser_test'));
  const operationalCampaignIds = new Set(operationalCampaigns.map(camp => camp.id));
  return c.json({ referenceAccounts: allAccounts.filter(a=>isReferenceAccount(a)&&!isBrowserTestAccount(a)).length,browserTestAccounts:allAccounts.filter(isBrowserTestAccount).length, accounts: accounts.length, contacts: contacts.filter(p => p.isActive).length,
    verifiedContacts: contacts.filter(p => p.isActive && p.isVerified === true).length,
    totalCampaigns:operationalCampaigns.length,
    activeCampaigns: operationalCampaigns.filter(p => ['active', 'ready', 'running'].includes(p.status)).length,
    waitingMembers: members.filter(m => m.status === 'active' && operationalCampaignIds.has(m.campaignId)).length,
    activeConversations: activeSessionIds.size,
    completedConversations: sessions.filter(s => s.sessionStatus === 'completed').length,
    reached: calls.filter(s => s.isRightPartyContact === true).length,
    unsuccessfulAttempts: calls.filter(s => ['failed','no_answer','busy','tech_failure'].includes(s.callStatus)).length,
    dueFollowups: jobs.filter(j => !['CAMPAIGN_RUN','BROWSER_TEST'].includes(j.jobType) && ['scheduled','awaiting_dispatch','awaiting_operator','awaiting_staff','blocked_at_execution'].includes(j.status) && j.dueAtUtc <= now).length,
    humanAttention: escalations.filter(e => e.status !== 'resolved' && e.status !== 'closed').length,
    servicingRecords: outbox.length,
    pendingDelivery: outbox.filter(o => !['synced_external','delivered_file'].includes(o.deliveryStatus)).length,
    suppressedAccounts: new Set(dnc.filter(d => d.isActive && ['account','both'].includes(d.scope)).map(d => d.loanId)).size,
    campaignIntegrity: operationalCampaigns.map(camp => {
      const cm = members.filter(m => m.campaignId === camp.id && m.status === 'active');
      const verified = cm.filter(m => contacts.some(p => p.loanId === m.loanId && p.isActive && p.isVerified));
      return { name: camp.name, activeMembers: cm.length, membersWithVerifiedContact: verified.length, verificationMismatch: /verified contacts/i.test(camp.name) ? cm.length - verified.length : 0 };
    }), evaluatedAt: now.toISOString() });
});
operationsRoutes.get('/campaigns/:id/workspace',async c=>{
  const id=c.req.param('id'),channel=c.req.query('channel')==='telephone'?'telephone':'browser';
  await refreshServicingDates();
  const [snapshot,stored,ptps]=await Promise.all([loadEligibilitySnapshot(),db.query.campaignMembers.findMany({where:(m,{eq})=>eq(m.campaignId,id)}),db.query.ptpCommitments.findMany()]);
  const campaign=snapshot.campaigns.find(p=>p.id===id);if(!campaign)return c.json({error:'Campaign not found'},404);
  const now=new Date();
  const members=await Promise.all(stored.filter(m=>snapshot.loans.some(l=>l.id===m.loanId&&matchesAccountScope(l,c.req.query('scope')))).map(async m=>{
    const loan=snapshot.loans.find(l=>l.id===m.loanId)!;
    const phones=snapshot.phones.filter(p=>p.loanId===m.loanId);
    const selectedPhone=phones.find(p=>p.id===m.selectedPhoneNumberId)||phones.find(p=>p.isPrimary&&p.isActive)||phones.find(p=>p.isActive);
    const borrower=snapshot.borrowers.find(b=>b.id===selectedPhone?.borrowerId)||snapshot.borrowers.find(b=>b.loanId===loan.id);
    let eligibility:any;
    try{eligibility=(await evaluateContact(loan.id,id,selectedPhone?.id,channel,now,undefined,snapshot)).evaluation;}catch(error){eligibility={eligible:false,reason:(error as Error).message};}
    const callback=snapshot.callbacks.filter(cb=>cb.loanId===loan.id&&cb.status==='scheduled'&&isAutomaticBorrowerCallback(cb)&&(!cb.phoneNumberId||cb.phoneNumberId===selectedPhone?.id)).sort((a,b)=>a.callbackScheduledDatetime.getTime()-b.callbackScheduledDatetime.getTime())[0];
    return {...m,nextContactAt:callback?.callbackScheduledDatetime||m.nextContactAt,nextContactSource:callback?(callback.sourceType==='BORROWER_RETRY_PLAN'?'varied_retry':'saved_callback'):'ordinary_campaign_cadence',loan,borrower,borrowerName:borrower?`${borrower.firstName} ${borrower.lastName}`:'Not recorded',selectedPhone,phoneCount:phones.length,eligibility};
  }));
  const savedOrder=await campaignQueueOrder(id);
  const queue=members.filter(m=>m.status==='active').map(m=>{
    const last=m.lastContactAt||m.loan.lastContactDate;
    return {callbackDue:snapshot.callbacks.some(cb=>cb.loanId===m.loanId&&cb.status==='scheduled'&&isAutomaticBorrowerCallback(cb)&&cb.callbackScheduledDatetime<=now&&(!cb.phoneNumberId||cb.phoneNumberId===m.selectedPhone?.id)),memberId:m.id,loanId:m.loanId,borrowerName:m.borrowerName,rollRateRisk:m.loan.priorityScore==null?null:Number(m.loan.priorityScore),daysSinceLastContact:last&&m.loan.servicingTimezone?Math.max(0,calendarDays(localDate(new Date(last),m.loan.servicingTimezone),localDate(now,m.loan.servicingTimezone))):null,ptpDueToday:ptps.some(p=>p.loanId===m.loanId&&p.status==='pending'&&String(p.promisedDate).slice(0,10)===((p.promisedTimezoneIana||m.loan.servicingTimezone)?localDate(now,(p.promisedTimezoneIana||m.loan.servicingTimezone)!):null)),eligibility:m.eligibility};
  }).sort((a,b)=>Number(b.callbackDue)-Number(a.callbackDue)||queueRank(savedOrder,a.memberId)-queueRank(savedOrder,b.memberId)||(b.rollRateRisk??-1)-(a.rollRateRisk??-1)||(b.daysSinceLastContact??Number.MAX_SAFE_INTEGER)-(a.daysSinceLastContact??Number.MAX_SAFE_INTEGER)||Number(b.ptpDueToday)-Number(a.ptpDueToday)).map((m,i)=>({...m,priorityRank:i+1}));
  return c.json({campaignId:id,members,queue,evaluatedAt:now.toISOString(),channel});
});
operationsRoutes.get('/readiness', async c => c.json({
  voice: { configured: !!(config.VAPI_PUBLIC_KEY && config.VAPI_ASSISTANT_ID), status: config.VAPI_PUBLIC_KEY && config.VAPI_ASSISTANT_ID ? 'configured' : 'not_configured', assistantId: config.VAPI_ASSISTANT_ID || null, callbackConfigured: !!config.VAPI_QA_SERVER_URL },
  sms: { configured: !!(config.TWILIO_ACCOUNT_SID && config.TWILIO_AUTH_TOKEN && config.TWILIO_SMS_FROM_NUMBER), status: config.TWILIO_ACCOUNT_SID ? 'configured' : 'not_configured' },
  servicing: {configured:true,status:'records_available',message:'Prepared servicing records can be reviewed and downloaded. No external delivery is performed.'},
  payment:{configured:true,status:'information_links_available',message:'Expiring SMS payment-information pages are available. They show the requested amount and collect no funds. An external payment processor is not connected.'},
}));
operationsRoutes.post('/check-integrations', async c => {
  const result: Record<string,unknown> = {};
  const voice = await VapiClient.getAssistant();
  result.voice = {status:voice.ok?'connected':config.VAPI_PRIVATE_API_KEY?'unavailable':'not_configured',message:voice.ok?'Configured canonical assistant retrieved successfully. No call placed.':'Vapi read-only connectivity check failed or configuration is missing.'};
  if (!config.TWILIO_ACCOUNT_SID || !config.TWILIO_AUTH_TOKEN) result.sms = {status:'not_configured',message:'Twilio credentials are missing.'};
  else {
    try {
      const account = await twilio(config.TWILIO_ACCOUNT_SID,config.TWILIO_AUTH_TOKEN,{timeout:8000}).api.accounts(config.TWILIO_ACCOUNT_SID).fetch();
      result.sms = {status:account.status === 'active'?'connected':'unavailable',message:`Twilio account status: ${account.status}. No call or SMS sent.`};
    } catch { result.sms = {status:'unavailable',message:'Twilio account could not be read with the configured credentials. No message sent.'}; }
  }
  return c.json({checkedAt:new Date().toISOString(),services:result});
});
operationsRoutes.post('/campaigns/:id/prepare', async c => {
  const id = c.req.param('id');
  const camp = await db.query.campaigns.findFirst({ where: (p, { eq }) => eq(p.id, id) });
  if (!camp || ['completed','archived'].includes(camp.status)) return c.json({ error: 'Campaign is unavailable for queue preparation' }, 400);
  const members = await db.query.campaignMembers.findMany({ where: (m, { and, eq }) => and(eq(m.campaignId, id), eq(m.status, 'active')) });
  let created = 0;
  for (const m of members) {
    const loan = await db.query.loans.findFirst({where:(l,{eq})=>eq(l.id,m.loanId)});
    if (!loan || isReferenceAccount(loan)&&!isBrowserTestAccount(loan) || isBrowserTestAccount(loan)!==(camp.recordPurpose==='browser_test')) continue;
    const existing = await db.query.scheduledJobs.findFirst({ where: (j, { and, eq, inArray }) => and(eq(j.campaignId, id), eq(j.loanId, m.loanId), inArray(j.status, ['scheduled','awaiting_operator','claimed','running','blocked_at_execution'])) });
    if (existing) continue;
    const phone = m.selectedPhoneNumberId ? await db.query.phoneNumbers.findFirst({where:(p,{eq})=>eq(p.id,m.selectedPhoneNumberId!)}) : await db.query.phoneNumbers.findFirst({where:(p,{and,eq})=>and(eq(p.loanId,m.loanId),eq(p.isPrimary,true))});
    await db.insert(scheduledJobs).values({ jobType: 'CAMPAIGN_RUN', campaignId: id, loanId: m.loanId, phoneNumberId: phone?.id || null, dueAtUtc: m.nextContactAt || new Date(), originalTimezoneIana: phone?.timezoneIana || null, scheduledBy: 'operator', notes: 'Prepared campaign contact. Eligibility will be checked again at execution.' });
    created++;
  }
  await db.update(campaigns).set({ status: camp.status==='running'?'running':'ready', updatedAt: new Date() }).where(eq(campaigns.id, id));
  await db.insert(stateChangeLog).values({ fieldName: 'campaign_queue_prepared', newValue: { campaignId: id, created }, changedBy: 'operator' });
  return c.json({ success: true, created, message: 'Queue prepared. No calls were placed.' });
});
operationsRoutes.post('/campaigns/:id/reconcile', async c => {
  const id = c.req.param('id');
  const camp = await db.query.campaigns.findFirst({ where: (p, { eq }) => eq(p.id, id) });
  if (!camp || !/verified contacts/i.test(camp.name)) return c.json({ error: 'Only the Verified Contacts category supports verification reconciliation.' }, 400);
  const members = await db.query.campaignMembers.findMany({ where: (m, { and, eq }) => and(eq(m.campaignId, id), eq(m.status, 'active')) });
  let paused = 0;
  await db.transaction(async tx => {
    for (const m of members) {
      const valid = await tx.query.phoneNumbers.findFirst({ where: (p, { and, eq }) => and(eq(p.loanId, m.loanId), eq(p.isVerified, true), eq(p.isActive, true)) });
      if (!valid) {
        await tx.update(campaignMembers).set({ status: 'paused', updatedAt: new Date() }).where(eq(campaignMembers.id, m.id));
        await tx.insert(campaignMembershipAudit).values({campaignId:id,loanId:m.loanId,action:'verification_paused',previousStatus:m.status,newStatus:'paused',reason:'No internally verified active contact. Historical relationship preserved.',performedBy:'operator'});
        await tx.insert(stateChangeLog).values({ loanId: m.loanId, fieldName: 'campaign_membership_paused', previousValue: m, newValue: { campaignId: id, status: 'paused' }, reason: 'No internally verified active contact. Historical membership preserved.', changedBy: 'operator' });
        paused++;
      }
    }
  });
  return c.json({ success: true, paused, message: `${paused} memberships paused. No contacts were marked verified and no history was deleted.` });
});
operationsRoutes.on(['GET','POST'],'/eligibility', async c => {
  const channel = c.req.query('channel') === 'browser' ? 'browser' : 'telephone';
  try {
    const x = await evaluateContact(c.req.query('loanId')!, c.req.query('campaignId') || undefined, c.req.query('phoneId') || undefined, channel);
    const now = new Date();
    const timezone = x.phone.timezoneIana;
    let localTime = 'Unknown';
    try { localTime = new Intl.DateTimeFormat('en-US', { timeZone: timezone!, dateStyle: 'medium', timeStyle: 'medium' }).format(now); } catch {}
    const inputs: Record<string, any> = {
      C1_CAMPAIGN_SCOPE: { dpd: x.loan.dpd, range: [x.campaign?.dpdMin || 1, x.campaign?.dpdMax || 59] },
      C2a_HARD_EXCLUSION: { bankruptcy: x.loan.isBankrupt, litigation: x.loan.isLitigation, deceased: x.loan.isDeceased, servicemember: x.loan.isScra, legalTrigger: x.loan.hasLegalTrigger },
      C2b_LOSS_MITIGATION: { activeLossMitigation: x.loan.hasLossMitigation }, C2c_ACTIVE_DISPUTE: { activeDispute: x.loan.hasActiveDispute },
      C3_DNC: { phoneDnc: x.phone.dnc, records: x.dnc.map(d => ({ scope: d.scope, source: d.source, requestedAt: d.requestedAt, phoneNumberId: d.phoneNumberId })) },
      C4_PHONE_HYGIENE: { teamVerified: x.phone.isVerified, verifiedBy: x.phone.verifiedBy, verifiedAt: x.phone.verifiedAt, active: x.phone.isActive, carrierHygiene: x.phone.isHygieneVerified, lineType: x.phone.lineType },
      C5_TCPA_CONSENT: { consent: x.phone.tcpaConsent, consentState: x.phone.consentState, evidence: x.phone.consentEvidence, channel },
      C6_TIMEZONE: { timezone }, C7_CALLING_WINDOW: { localTime, timezone, configuredWindow: '08:00–21:00 borrower local time', policy: 'Current application policy; narrower state policies need compliance configuration.' },
      C8_PREFERRED_CONTACT_WINDOW: { start: x.phone.preferredContactWindowStart, end: x.phone.preferredContactWindowEnd },
      C9_V1_RESTRICTION: x.restrictions.map(r => ({ type: r.restrictionType, note: r.humanReadableNote, start: r.restrictionStart, end: r.restrictionEnd })),
      C10_COOLDOWN_CAPS: { attempts: x.loan.contactAttemptCount, dailyCap: x.campaign?.dailyCap || 2, weeklyCap: x.campaign?.weeklyCap || 6, cooldownHours: x.campaign?.cooldownHours || 4 },
      C11_CALLBACK: x.callbacks.map(b => ({ due: b.callbackScheduledDatetime, timezone: b.callbackTimezoneIana, source: b.sourceType })), C12_CAPACITY: { maximum: 5 },
    };
    const expected: Record<string,string> = {
      C1_CAMPAIGN_SCOPE:'DPD must fall inside the selected campaign range.',C2a_HARD_EXCLUSION:'No bankruptcy, litigation, deceased, legal trigger, or protected handling requiring a specialist.',
      C2b_LOSS_MITIGATION:'No active loss-mitigation case in the early-stage contact queue.',C2c_ACTIVE_DISPUTE:'No unresolved active servicing dispute.',C3_DNC:'No account suppression and no restriction on the selected number.',
      C4_PHONE_HYGIENE:channel==='browser'?'Active E.164 contact with explicit internal team verification.':'Active E.164 contact with carrier readiness and known line type.',
      C5_TCPA_CONSENT:channel==='browser'?'No telephone dispatch occurs; telephone consent is not granted by browser testing.':'Documented express consent for mobile autodial.',C6_TIMEZONE:'A valid borrower IANA timezone must be recorded.',
      C7_CALLING_WINDOW:'Borrower-local time must be 08:00 or later and earlier than 21:00 under the current configured policy.',C8_PREFERRED_CONTACT_WINDOW:'Respect any borrower-recorded preferred contact hours.',
      C9_V1_RESTRICTION:'No temporary or recurring contact restriction applies at this instant.',C10_COOLDOWN_CAPS:'Daily, weekly, cycle attempt limits and minimum cooldown must all pass.',C11_CALLBACK:'No borrower callback scheduled for a future instant.',C12_CAPACITY:'Active work must be below the channel capacity limit.',
    };
    if(isBrowserTestAccount(x.loan)&&channel==='browser'){expected.C4_PHONE_HYGIENE='Browser-only test uses this device microphone. Phone ownership/carrier verification is not required or granted.';expected.C7_CALLING_WINDOW='Voluntary browser practice does not dial a borrower; outbound calling hours do not apply to this test.';}
    if(c.req.method==='POST') await db.insert(stateChangeLog).values({loanId:x.loan.id,phoneNumberId:x.phone.id,fieldName:'eligibility_evaluated',newValue:{channel,evaluation:x.evaluation},changedBy:'operator'});
    return c.json({ ...x.evaluation, channel, timezone, localTime, checks: x.evaluation.checkResults.map(r => ({ ...r, expectedCondition:expected[r.check], input: inputs[r.check], source: { loanId: x.loan.id, phoneId: x.phone.id }, nextAction: r.result === 'fail' ? r.reason : null })) });
  } catch (e: any) { return c.json({ error: e.message }, 400); }
});
operationsRoutes.patch('/borrowers/:id', async c => {
  const body = await c.req.json();
  const old = await db.query.borrowers.findFirst({ where: (b, { eq }) => eq(b.id, c.req.param('id')) });
  if (!old) return c.json({ error: 'Borrower not found' }, 404);
  const allowed = ['firstName','lastName','preferredLanguage','dob','addressLine1','addressCity','addressState','addressZip','servicerReferenceNumber'];
  const changes = Object.fromEntries(allowed.filter(k => body[k] !== undefined).map(k => [k, body[k] || null]));
  if (['firstName','lastName'].some(k => k in changes && !changes[k])) return c.json({ error: 'Borrower name cannot be blank' }, 400);
  const [updated] = await db.update(borrowers).set(changes).where(eq(borrowers.id, old.id)).returning();
  await db.insert(stateChangeLog).values({ loanId: old.loanId, borrowerId: old.id, fieldName: 'borrower_updated', previousValue: old, newValue: updated, changedBy: 'operator' });
  return c.json(updated);
});

operationsRoutes.post('/telephone-destination-check',async c=>{
  const body=await c.req.json();
  const phone=await db.query.phoneNumbers.findFirst({where:(p,{eq})=>eq(p.id,body.phoneId)});
  if(!phone)return c.json({error:'Select a recorded contact number.'},404);
  return c.json({...await TelephoneDestinationPolicy.check(phone.phoneE164),scope:'telephone_provider_rule_only',messageNote:'This is a read-only provider check, not complete contact eligibility or permission to dispatch.'});
});

operationsRoutes.get('/commitments',async c=>{
  const accounts=(await db.query.loans.findMany()).filter(l=>matchesAccountScope(l,c.req.query('scope')));
  const ids=new Set(accounts.map(l=>l.id));
  const commitments=(await db.query.ptpCommitments.findMany()).filter(p=>ids.has(p.loanId));
  return c.json(await Promise.all(commitments.map(async commitment=>{
    const borrower=await db.query.borrowers.findFirst({where:(b,{eq})=>eq(b.loanId,commitment.loanId)});
    return {...commitment,loan:accounts.find(l=>l.id===commitment.loanId),borrower};
  })));
});
