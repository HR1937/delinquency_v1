import {deferBorrowerRetry} from '../domain/retry/DeferredBorrowerRetry';
import {humanAudioMode} from '../domain/escalation/HumanHandoff';
import {cancelSessionCallbacks,sameCallbackTimezone} from '../domain/campaigns/CallbackLifecycle';
import {browserBridgeConfigured} from '../domain/escalation/BrowserVoiceBridge';
import {startHumanHandoff,latestHandoff,escalationPriority,cancelPendingHandoff,servicingClock,specialistAvailability,cancelHandoff} from '../domain/escalation/HumanHandoff';
import {sendPaymentInformationLink} from '../domain/servicing/PaymentLinks';
import {checkC7CallingWindow} from '../domain/eligibility/PreDialChecks';
import {callbackInstant,callbackTimezone} from '../domain/campaigns/CallbackLifecycle';
import {localDate,calendarDays,currentDpd} from '../domain/accounts/ServicingClock';
import {assessBrowserName} from '../domain/accounts/BrowserNameVerification';
import {browserReceipt} from '../domain/disposition/BrowserConversationReceipt';
import {browserPracticePolicy} from '../providers/vapi/BrowserCallPolicy';
import { saveBrowserOutcome } from '../domain/disposition/BrowserOutcomeService';
import { internalBrowserParticipants } from '../domain/accounts/InternalBrowserParticipants';
import { Hono } from 'hono';
import { db } from '../db/client';
import { conversationSessions, stateChangeLog, callbacks, scheduledJobs, humanEscalations, complianceEvents, dncRecords, loans, v1Restrictions } from '../db/schema';
import { eq, sql } from 'drizzle-orm';
import { config } from '../config';
import { requireOperatorAuth, requireProviderAuth } from '../utils/security';
import { OperationalSettingsService } from '../domain/settings/OperationalSettingsService';
import { evaluateContact } from '../domain/eligibility/EvaluationService';
import { sanitizePayload, sanitizeText } from '../utils/sanitizer';
import { browserTools, signBrowserSession } from '../providers/vapi/BrowserTools';
import { VapiClient } from '../providers/vapi/VapiClient';

export const browserRoutes = new Hono();
browserRoutes.use('*', requireOperatorAuth);
browserRoutes.get('/config', async c => {
  const settings = await OperationalSettingsService.getSettings();
  const blockers = [];
  if (!settings.effective.browserTesting) blockers.push('Browser Testing is switched off.');
  if (!config.VAPI_PUBLIC_KEY) blockers.push('Vapi public key is missing.');
  if (!config.VAPI_ASSISTANT_ID) blockers.push('Canonical Vapi assistant ID is not configured.');
  if (!config.VAPI_QA_SERVER_URL) blockers.push('Public tool callback URL is not configured.');
  return c.json({ isEnabled: settings.effective.browserTesting, ready: blockers.length === 0, assistantId: config.VAPI_ASSISTANT_ID, internalParticipants: await internalBrowserParticipants(), blockers });
});
browserRoutes.get('/eligibility', async c => {
  const loanId = c.req.query('loanId');
  if (!loanId) return c.json({ error: 'Select an account' }, 400);
  try {
    const result = await evaluateContact(loanId, c.req.query('campaignId'), c.req.query('phoneId'), 'browser');
    return c.json({ ...result.evaluation, channel: 'browser', timezone: result.phone.timezoneIana, evaluatedAt: new Date().toISOString() });
  } catch (e: any) { return c.json({ error: e.message }, 400); }
});
browserRoutes.post('/sessions', async c => {
  const settings = await OperationalSettingsService.getSettings();
  if (!settings.effective.browserTesting) return c.json({ error: 'BROWSER_DISABLED', message: 'Browser Testing is switched off.' }, 423);
  const body = await c.req.json();
  if (body.internalParticipantId) {
    const participant = (await internalBrowserParticipants()).find(p => p.id === body.internalParticipantId);
    if (!participant) return c.json({error:'INTERNAL_PARTICIPANT_NOT_CONFIRMED',message:'Choose an owner-confirmed internal participant.'},422);
    if (!config.VAPI_PUBLIC_KEY || !config.VAPI_ASSISTANT_ID || !config.VAPI_QA_SERVER_URL) return c.json({error:'VAPI_NOT_CONFIGURED'},503);
    const canonical = await VapiClient.getAssistant();
    if (!canonical.ok || canonical.data?.id !== config.VAPI_ASSISTANT_ID || !canonical.data.model?.provider || !canonical.data.model?.model) return c.json({error:'CANONICAL_ASSISTANT_UNAVAILABLE'},503);
    const sessionId = `BROWSER-${crypto.randomUUID()}`;
    const callbackUrl = `${new URL(config.VAPI_QA_SERVER_URL).origin}/api/v1/webhooks/browser/${sessionId}/${signBrowserSession(sessionId)}`;
    const [session] = await db.insert(conversationSessions).values({sessionId,loanId:null,sourceProvenance:'internal_team_test',participantContext:participant,sessionStatus:'connecting',transportType:'BROWSER_WEBRTC'}).returning();
    await db.insert(stateChangeLog).values({sessionId,fieldName:'internal_browser_session_started',newValue:{participantId:participant.id,purpose:'internal_team_test',timezone:participant.timezone},changedBy:'operator'});
    return c.json({success:true,sessionId,conversationId:session.id,publicKey:config.VAPI_PUBLIC_KEY,assistantId:config.VAPI_ASSISTANT_ID,serverUrl:callbackUrl,
      variableValues:{browser_session_id:sessionId,callAttemptId:sessionId,interaction_reference:sessionId,interaction_purpose:'internal_team_test',borrower_first_name:'Team participant',borrower_last_name:'',preferred_language:'en'},
      modelOverrides:{provider:canonical.data.model.provider,model:canonical.data.model.model,tools:browserTools(callbackUrl)},sourceProvenance:'internal_team_test'},201);
  }
  if (!body.loanId || !body.campaignId) return c.json({ error: 'Select a campaign and an enrolled borrower.' }, 400);
  const member = await db.query.campaignMembers.findFirst({ where: (m, { and, eq }) => and(eq(m.campaignId, body.campaignId), eq(m.loanId, body.loanId), eq(m.status, 'active')) });
  if (!member) return c.json({ error: 'An active campaign membership is required.' }, 400);
  let ctx;
  try { ctx = await evaluateContact(body.loanId, body.campaignId, body.phoneNumberId || member.selectedPhoneNumberId, 'browser'); }
  catch (e: any) { return c.json({ error: e.message }, 400); }
  if (!['ready','active','running'].includes(ctx.campaign!.status)) return c.json({ error: 'Prepare or resume this campaign before starting a conversation.' }, 422);
  await db.insert(stateChangeLog).values({loanId:ctx.loan.id,phoneNumberId:ctx.phone.id,fieldName:'browser_eligibility_evaluated',newValue:ctx.evaluation,changedBy:'operator'});
  if (!ctx.evaluation.eligible) return c.json({ error: 'CONTACT_BLOCKED', message: ctx.evaluation.reason, evaluation: ctx.evaluation }, 422);
  if (!ctx.borrower) return c.json({ error: 'Borrower information is missing.' }, 422);
  if (!config.VAPI_PUBLIC_KEY || !config.VAPI_ASSISTANT_ID || !config.VAPI_QA_SERVER_URL) return c.json({ error: 'VAPI_NOT_CONFIGURED', message: 'Configure the Vapi public key, canonical assistant ID, and public tool callback URL.' }, 503);
  const canonical = await VapiClient.getAssistant();
  if (!canonical.ok || canonical.data?.id !== config.VAPI_ASSISTANT_ID) return c.json({ error: 'CANONICAL_ASSISTANT_UNAVAILABLE', message: 'The configured canonical assistant could not be verified with Vapi.' }, 503);
  if (!canonical.data.model?.provider || !canonical.data.model?.model) return c.json({ error: 'Canonical assistant model configuration is missing.' }, 503);
  const sessionId = `BROWSER-${crypto.randomUUID()}`;
  const callbackUrl = `${new URL(config.VAPI_QA_SERVER_URL).origin}/api/v1/webhooks/browser/${sessionId}/${signBrowserSession(sessionId)}`;
  const [session] = await db.insert(conversationSessions).values({ sessionId, loanId: ctx.loan.id, borrowerId: ctx.borrower.id,
    campaignId: ctx.campaign!.id, phoneNumberId: ctx.phone.id, transportType: 'BROWSER_WEBRTC', participantContext:{requireHumanAudioChoice:true}, sourceProvenance:ctx.loan.recordPurpose==='browser_test'?'browser_account_test':'live_browser', sessionStatus: 'connecting' }).returning();
  await db.insert(stateChangeLog).values({ loanId: ctx.loan.id, sessionId, fieldName: 'conversation_session_started', newValue: { channel: 'browser', campaignId: ctx.campaign!.id }, changedBy: c.get('operatorUser' as never) || 'operator' });
  const policy=ctx.loan.recordPurpose==='browser_test'?browserPracticePolicy(canonical.data.model):null;
  return c.json({ ...(policy?{callPolicy:{firstMessage:policy.firstMessage,firstMessageMode:policy.firstMessageMode,startSpeakingPlan:policy.startSpeakingPlan,artifactPlan:policy.artifactPlan}}:{}),success: true, sessionId, conversationId: session.id, publicKey: config.VAPI_PUBLIC_KEY, assistantId: config.VAPI_ASSISTANT_ID,
    // Per-call variables and callback routing only. Never override the saved prompt, voice, or first message.
    variableValues: { ...(policy?{servicer_legal_name:'Mortgage Servicing',assistant_display_name:'Mortgage Servicing Assistant',recording_disclosure_text:'This conversation is being recorded.',recording_consent_required:'true',required_disclosures:'Identify as an automated assistant and give the recording notice before the name check. Do not discuss account details until verification succeeds.',approved_knowledge_context:'Use verified backend facts. Human review and local servicing records are supported. Check get_borrower_context humanHandoff.available before offering a live connection. Do not promise a browser handoff when audio setup is missing; callbacks can still be booked through schedule_callback. External payment processing is unavailable. SMS requires an explicit request, enabled messaging and authorized recipient. Never claim an external action succeeded without tool confirmation.'}:{}),loan_id: ctx.loan.id, campaign_id: ctx.campaign!.id, borrower_id: ctx.borrower.id, phone_number_id: ctx.phone.id,
      callAttemptId: sessionId, interaction_reference: sessionId, browser_session_id: sessionId,interaction_purpose:ctx.loan.recordPurpose==='browser_test'?'browser_test':'servicing',
      borrower_first_name: ctx.borrower.firstName, borrower_last_name: ctx.borrower.lastName,
      loan_last4: ctx.loan.loanNumber.slice(-4), amount_past_due: ctx.loan.pastDueAmount, past_due_amount: ctx.loan.pastDueAmount,
      total_to_cure: ctx.loan.totalToCure, next_due_date: ctx.loan.nextDueDate || '', days_past_due: String(ctx.loan.dpd), preferred_language: ctx.borrower.preferredLanguage },
    serverUrl: callbackUrl,
    // Tools are attached for this call only; saved system messages, first message, voice, and persona are untouched.
    modelOverrides: { provider: canonical.data.model.provider, model: canonical.data.model.model, ...(policy?{messages:policy.modelMessages}:{}),tools: browserTools(callbackUrl) },
    eligibility: ctx.evaluation }, 201);
});
browserRoutes.post('/sessions/:id/sync',async c=>{
 const options=await c.req.json().catch(()=>({}));
 const session=await db.query.conversationSessions.findFirst({where:(s,{eq})=>eq(s.id,c.req.param('id'))});
 if(!session)return c.json({error:'Conversation not found'},404);
 if(!session.vapiCallId)return c.json({session,pending:false});
 const result=await VapiClient.getCall(session.vapiCallId);
 if(!result.ok)return c.json({session,pending:true,message:result.error},202);
 const call=result.data;
 if(call.id!==session.vapiCallId||call.type!==(session.transportType==='PSTN'?'outboundPhoneCall':'webCall'))return c.json({error:'Provider call does not match the browser session.'},422);
 if(call.status!=='ended')return c.json({session,pending:true},202);
 if(options.generateSummary===true&&!session.summarySource?.startsWith('vapi_')){const analysis=await VapiClient.generateCallSummary(call.id);if(analysis.ok){call.artifact=call.artifact||{};call.artifact.structuredOutputs={...(call.artifact.structuredOutputs||{}),on_demand_summary:{name:'servicing_call_summary',result:{summary:analysis.summary,...('sentiment' in analysis?{sentiment:analysis.sentiment,sentimentReason:analysis.sentimentReason}:{})}}};}}
 const {app}=await import('../index');
 const report={type:'end-of-call-report',call:{id:call.id,type:call.type},artifact:call.artifact||{messages:call.messages},messages:call.messages,analysis:call.analysis,endedReason:call.endedReason,durationSeconds:call.startedAt&&call.endedAt?(Date.parse(call.endedAt)-Date.parse(call.startedAt))/1000:session.durationSeconds,reportSource:'vapi_get_call'};
 const response=await app.request(new Request(`http://localhost/api/v1/webhooks/browser/${session.sessionId}/${signBrowserSession(session.sessionId)}`,{method:'POST',headers:{'Content-Type':'application/json','x-internal-report-secret':config.VAPI_WEBHOOK_SECRET},body:JSON.stringify({message:report})}));
 if(!response.ok)return c.json({error:'Provider report could not be reconciled.'},502);
 const saved=await db.query.conversationSessions.findFirst({where:(s,{eq})=>eq(s.id,session.id)});
 return c.json({session:saved,pending:!saved?.summary||saved.summarySource==='local_receipt'});
});
browserRoutes.get('/sessions/:id/closing',async c=>{const s=await db.query.conversationSessions.findFirst({where:(s,{eq})=>eq(s.id,c.req.param('id'))});return s?c.json({armed:!!(s.participantContext as any)?.closingArmedAt&&!s.endedAt}):c.json({error:'Not found'},404);});
browserRoutes.patch('/sessions/:id', async c => {
  const body = sanitizePayload(await c.req.json());
  const session = await db.query.conversationSessions.findFirst({ where: (s, { eq }) => eq(s.id, c.req.param('id')) });
  if (!session) return c.json({ error: 'Session not found' }, 404);
  if (session.endedAt) return c.json({ success: true, session, stopRequired: true });
  const settings = await OperationalSettingsService.getSettings();
  const stopRequired = !settings.effective.browserTesting || session.sessionStatus === 'stopping';
  if(body.cancelClosing===true)await db.update(conversationSessions).set({participantContext:{...(session.participantContext as any||{}),closingArmedAt:null}}).where(eq(conversationSessions.id,session.id));
  const ended = body.ended === true || stopRequired || body.failed === true;
  const lines=Array.isArray(body.transcript)&&body.transcript.length?body.transcript:session.transcript;
  const receipt=ended?browserReceipt({...session,sessionStatus:body.failed?'failed':session.sessionStatus},Array.isArray(lines)?lines:[]):null;
  const [updated] = await db.update(conversationSessions).set({
    sessionStatus: ended ? (body.failed ? 'failed' : body.cancelled === true ? 'cancelled' : 'completed') : body.connected === true ? 'connected' : session.sessionStatus,
    endedAt: ended ? new Date() : null,
    durationSeconds: Math.max(0, Math.round(Number(body.durationSeconds) || 0)),
    transcript: lines,
    ...(receipt?{summary:session.summary||receipt.summary,summarySource:session.summarySource||'local_receipt',structuredDisposition:receipt.disposition}:{}),
    vapiCallId: body.vapiCallId || session.vapiCallId,
    // Only authenticated provider reports/tools may set a borrower outcome.
    dispositionNotes: body.failed ? sanitizeText(body.error || 'Browser connection failed') : session.dispositionNotes,
    updatedAt: new Date(),
  }).where(eq(conversationSessions.id, session.id)).returning();
  if(ended)await cancelPendingHandoff(session.id);
  if (ended) await db.insert(stateChangeLog).values({ loanId: session.loanId, sessionId: session.sessionId, fieldName: 'conversation_session_ended', previousValue: session.sessionStatus, newValue: updated.sessionStatus, changedBy: 'operator' });
  return c.json({ success: true, session: updated, stopRequired });
});

// Intercept browser tools before the legacy PSTN routes. No external transport is called here.
export async function browserToolBoundary(c: any, next: any) {
  const raw = await c.req.json().catch(() => ({}));
  const call = raw.message?.call || raw.call;
  const vars = call?.assistantOverrides?.variableValues || call?.variableValues || {};
  const ref = raw.browser_session_id || raw.callAttemptId || raw.interactionReference || vars.browser_session_id;
  if (!String(ref || '').startsWith('BROWSER-')) {
    if (raw.isQa || raw.syntheticContext || /^(QA-|WEB-VOICE-)/i.test(String(ref || ''))) return c.json({ success: false, error: 'INVALID_BROWSER_CONTEXT', message: 'A persisted browser session is required.' }, 400);
    return next();
  }
  return requireProviderAuth(c, async () => {
    const session = await db.query.conversationSessions.findFirst({ where: (s, { eq }) => eq(s.sessionId, ref) });
    if (!session || session.endedAt || (raw.loanId && raw.loanId !== session.loanId)) return c.json({ error: 'Invalid or expired browser session' }, 403);
    const settings = await OperationalSettingsService.getSettings();
    if (session.transportType==='PSTN'?!settings.effective.outboundCalls:!settings.effective.browserTesting) return c.json({ error: 'VOICE_CHANNEL_DISABLED' }, 423);
    const tool = c.req.path.split('/').pop()!;
    const loan = session.loanId ? await db.query.loans.findFirst({ where: (l, { eq }) => eq(l.id, session.loanId!) }) : null;
    const borrower = session.borrowerId ? await db.query.borrowers.findFirst({ where: (b, { eq }) => eq(b.id, session.borrowerId!) }) : null;
    let result: any = { success: false, execution: 'rejected', message: 'Unsupported browser tool' };
    if (session.sourceProvenance === 'internal_team_test') {
      let internalResult:any = {success:false,execution:'unavailable',message:'This is an internal participant test with no mortgage account. No borrower callback, escalation, message, consent or servicing update was created.'};
      if(tool==='get-borrower-context') internalResult={success:true,execution:'read',context:{purpose:'internal_team_test',participant:session.participantContext,loanContextAvailable:false,message:'No borrower identity, mortgage balance or servicing data is linked to this internal test.'}};
      if(tool==='verify-identity') internalResult={success:false,verified:false,execution:'unavailable',message:'No servicing identity record is linked to this internal test.'};
      if(tool==='log-disposition') {
        const outcome=sanitizePayload(raw.structuredOutcome||raw.outcome||{});
        await db.update(conversationSessions).set({structuredDisposition:outcome.disposition||raw.disposition||null,structuredOutcome:outcome,dispositionNotes:sanitizeText(raw.notes||''),updatedAt:new Date()}).where(eq(conversationSessions.id,session.id));
        internalResult={success:true,execution:'saved_internal_test',message:'Actual internal test outcome saved on this conversation. No borrower outcome or servicing outbox was created.'};
      }
      if(tool==='flag-compliance-event') {
        await db.update(conversationSessions).set({sessionStatus:'stopping',updatedAt:new Date()}).where(eq(conversationSessions.id,session.id));
        internalResult={success:true,execution:'saved_internal_test',message:'Internal test stop request recorded. No borrower account exists to suppress.'};
      }
      const entry=sanitizePayload({name:tool,args:tool==='verify-identity'?{method:raw.method}:{eventType:raw.eventType},result:internalResult,timestamp:new Date().toISOString()});
      await db.update(conversationSessions).set({toolInvocations:sql`${conversationSessions.toolInvocations} || ${JSON.stringify([entry])}::jsonb`,updatedAt:new Date()}).where(eq(conversationSessions.id,session.id));
      await db.insert(stateChangeLog).values({sessionId:ref,fieldName:`internal_browser_tool:${tool}`,newValue:internalResult,changedBy:'vapi_provider_assistant'});
      return c.json(internalResult);
    }

    const browserPractice=loan?.recordPurpose==='browser_test'&&session.sourceProvenance==='browser_account_test';
    const identity=(session.participantContext||{}) as any;
    if(browserPractice&&tool==='verify-identity'&&raw.method==='name'){
      const result=await db.transaction(async tx=>{
       const fresh=(await tx.execute(sql`SELECT participant_context FROM conversation_sessions WHERE id=${session.id} FOR UPDATE`))[0] as any;
       const assessed=assessBrowserName({firstName:borrower?.firstName||'',lastName:borrower?.lastName||''},raw.response||{},fresh?.participant_context||{},typeof raw.providerNameUtterance==='string'?raw.providerNameUtterance:'',typeof raw.providerNameTurnKey==='string'?raw.providerNameTurnKey:'');
       const next={browserNameVerified:assessed.verified,recordingConsent:assessed.recordingConsent,recordingConsentDeclined:assessed.recordingConsentDeclined,nameVerificationAttempts:assessed.nameVerificationAttempts,nameCheckState:assessed.nameCheckState,verificationMethod:'browser_test_name_only'};
       await tx.update(conversationSessions).set({participantContext:sql`coalesce(${conversationSessions.participantContext},'{}'::jsonb)||${JSON.stringify(next)}::jsonb`,toolInvocations:sql`${conversationSessions.toolInvocations} || ${JSON.stringify([{name:'verify-identity',result:assessed,timestamp:new Date().toISOString()}])}::jsonb`,updatedAt:new Date()}).where(eq(conversationSessions.id,session.id));return assessed;
      });
      await db.insert(stateChangeLog).values({loanId:session.loanId,sessionId:session.sessionId,fieldName:'browser_practice_identity_checked',newValue:{verified:result.verified,method:'browser_test_name_only',recordingConsent:result.recordingConsent,attempt:result.nameVerificationAttempts,nextAction:result.nextAction},changedBy:'vapi_provider'});
      return c.json({success:true,execution:'evaluated',verificationLevel:'browser_test_name_only',...result});
    }
    if(browserPractice&&!identity.browserNameVerified&&!['verify-identity','flag-compliance-event','transfer-to-agent','schedule-callback','get-specialist-availability','cancel-callback','cancel-handoff'].includes(tool)&&!(tool==='log-disposition'&&String(raw.disposition||raw.structuredOutcome?.disposition||'').startsWith('NO_RPC_'))){
      return c.json({success:false,execution:'rejected',error:'BROWSER_IDENTITY_REQUIRED',message:'Ask for the full name and recording permission, then use verify_identity. Do not disclose account details.'});
    }
    if(tool==='prepare-closing'){
      const transfer=await latestHandoff(session.id);if(transfer&&['reserved','retry_pending','ringing','accepted','connecting','connected','unconfirmed'].includes(transfer.status))return c.json({success:false,message:'A human connection is in progress. Do not close or claim it has connected; wait for confirmed status.'});
      if(!session.structuredDisposition)return c.json({success:false,message:'Save the actual disposition before closing.'});
      await db.update(conversationSessions).set({participantContext:sql`coalesce(${conversationSessions.participantContext},'{}'::jsonb)||${JSON.stringify({closingArmedAt:new Date().toISOString()})}::jsonb`}).where(eq(conversationSessions.id,session.id));
      result={success:true,closingArmed:true,message:'Say one final wrap-up now, then remain silent. A new reply cancels the five-second silence closing.'};
    }
    if(tool==='save-contact-restriction'){
      const recurring=Array.isArray(raw.daysOfWeek)||raw.timeStart!==undefined||raw.timeEnd!==undefined;
      let start:Date,end:Date|null,zone:string;try{start=raw.start?callbackInstant(raw.start):new Date();end=raw.end?callbackInstant(raw.end):null;zone=callbackTimezone(raw.timezone);}catch(e){return c.json({success:false,message:(e as Error).message},400);}
      const contact=await db.query.phoneNumbers.findFirst({where:(p,{eq})=>eq(p.id,session.phoneNumberId!)});
      const validTime=(v:any)=>typeof v==='string'&&/^([01]\d|2[0-3]):[0-5]\d$/.test(v);
      if(zone!==contact?.timezoneIana||!raw.note?.trim()||end&&(end<=start||end<=new Date())||!recurring&&(!raw.start||!end)||recurring&&(!raw.daysOfWeek?.length&&!raw.timeStart||raw.daysOfWeek&&(!Array.isArray(raw.daysOfWeek)||raw.daysOfWeek.some((d:any)=>!Number.isInteger(d)||d<0||d>6))||(raw.timeStart!==undefined||raw.timeEnd!==undefined)&&(!validTime(raw.timeStart)||!validTime(raw.timeEnd)||raw.timeStart===raw.timeEnd)))return c.json({success:false,message:'Clarify a valid interval or recurring unavailable weekdays/hours in the borrower timezone.'},400);
      const [r]=await db.insert(v1Restrictions).values({loanId:session.loanId!,phoneNumberId:session.phoneNumberId,restrictionType:'BORROWER_TEMPORARY',restrictionStart:start,restrictionEnd:end,isRecurring:recurring,dayOfWeek:raw.daysOfWeek||[],timeStart:raw.timeStart||null,timeEnd:raw.timeEnd||null,timezoneIana:zone,requestedAt:new Date(),humanReadableNote:sanitizeText(raw.note)}).returning();
      result={success:true,restrictionId:r.id,message:'Temporary no-call interval saved and enforced by pre-dial checks. This is not permanent DNC.'};
    }
    if(tool==='get-specialist-availability')result=await specialistAvailability(session,{relativeDay:raw.relativeDay,localTime:raw.localTime});
    if(tool==='cancel-callback'){
      if(raw.confirmed!==true)return c.json({success:false,message:'Explicit borrower request to cancel is required.'},400);
      try{const ids=await db.transaction(async tx=>{await tx.execute(sql`SELECT id FROM conversation_sessions WHERE id=${session.id} FOR UPDATE`);return cancelSessionCallbacks(tx,session.id,'vapi_provider_assistant','Borrower cancelled the callback during this conversation.');});result={success:true,execution:'cancelled_locally',cancelledCallbackIds:ids,message:ids.length?'Callback and pending work cancelled. No callback remains scheduled by this conversation. Log the updated outcome.':'No scheduled callback exists in this conversation. No other conversation was changed.'};}
      catch(error){return c.json({success:false,message:(error as Error).message},409);}
    }
    if (tool === 'get-borrower-context') result = { success: true, execution: 'read', context: { clock:servicingClock((await db.query.phoneNumbers.findFirst({where:(p,{eq})=>eq(p.id,session.phoneNumberId!)}))?.timezoneIana||'UTC'),humanHandoff:{audioMode:humanAudioMode(session),available:humanAudioMode(session)==='phone'||browserBridgeConfigured(),reason:humanAudioMode(session)==='browser'&&!browserBridgeConfigured()?'BROWSER_AUDIO_NOT_CONFIGURED':null},paymentChannelReason:settings.effective.sms?'SMS_LINK_AVAILABLE':!settings.smsEnabled?'SMS_DISABLED_BY_OPERATOR':'SMS_DISABLED_BY_DEPLOYMENT',accountStatus:{hardship:loan?.hasLossMitigation,dispute:loan?.hasActiveDispute},recordPurpose:loan?.recordPurpose,borrowerName: `${borrower?.firstName || ''} ${borrower?.lastName || ''}`.trim(), loanNumberMasked: `****${loan?.loanNumber.slice(-4)}`, currencyCode:'USD',pastDueAmountSpoken:loan?`${Number(loan.pastDueAmount).toFixed(2)} US dollars`:null,totalToCureSpoken:loan?`${Number(loan.totalToCure).toFixed(2)} US dollars`:null,pastDueAmount: loan?.pastDueAmount, totalToCure: loan?.totalToCure, dpd: loan?currentDpd(loan):null, dpdSpoken:loan?`${currentDpd(loan)} days past due`:null, nextDueDate: loan?.nextDueDate,availablePaymentChannels:{smsInformationLink:settings.effective.sms,secureIvr:false,approvedWebsiteUrl:null,approvedCustomerServiceNumber:null},instructions:'Offer only the channels actually listed as available. First discuss the verified overdue payment and ask what happened. Do not volunteer unavailable SMS or other configuration limitations. Explain a limitation only when the borrower asks for that channel or payment options; never invent borrower ineligibility. No generic website or customer-service number is configured; a requested SMS information link is a distinct tool-generated channel.' } };
    if (tool === 'verify-identity') {
      const response = raw.response || {};
      const verified = raw.method === 'reference_number'
        ? !!(borrower?.servicerReferenceNumber && response.referenceNumber === borrower.servicerReferenceNumber)
        : !!(borrower?.dob && borrower?.addressLine1 && response.dob === borrower.dob && String(response.addressLine1 || response.address || '').trim().toLowerCase() === borrower.addressLine1.trim().toLowerCase());
      result = { success: true, verified, execution: 'evaluated' };
    }
    if(tool==='send-payment-link'){if(raw.channel!=='sms')return c.json({success:false,message:'Only SMS is supported.'},400);try{result=await sendPaymentInformationLink({loanId:session.loanId!,phoneId:session.phoneNumberId!,sessionId:session.id,consent:raw.consent,amount:raw.amount});}catch(error){result={success:false,message:(error as Error).message};}}
    if (tool === 'schedule-callback') {
      if(raw.noTimeAgreed===true&&raw.specialist!==true&&identity.paymentDiscussionStopped!==true){const result=await deferBorrowerRetry(session.id,'Borrower asked to call later but supplied no exact time after one clarification.');await db.update(conversationSessions).set({toolInvocations:sql`${conversationSessions.toolInvocations} || ${JSON.stringify([{name:tool,args:raw,result,timestamp:new Date().toISOString()}])}::jsonb`}).where(eq(conversationSessions.id,session.id));return c.json(result);}
      const fail=async(payload:any,status:number)=>{const phone=await db.query.phoneNumbers.findFirst({where:(p,{eq})=>eq(p.id,session.phoneNumberId!)});const result={success:false,...payload,clock:servicingClock(phone?.timezoneIana||'UTC'),instruction:'Use the exact error and current clock. Do not guess a different cause or ask for another preferred time when the submitted date was wrong. Resolve the correct agreed local time and retry it. Do not claim staff are unavailable or invent another time.'};await db.update(conversationSessions).set({toolInvocations:sql`${conversationSessions.toolInvocations} || ${JSON.stringify([{name:tool,args:raw,result,timestamp:new Date().toISOString()}])}::jsonb`}).where(eq(conversationSessions.id,session.id));return c.json(result,status);};
      const due = new Date(raw.scheduledDatetime || raw.datetime || raw.scheduledTime);
      let zone = raw.timezone;
      try { new Intl.DateTimeFormat('en', { timeZone: zone }).format(); } catch { return fail({ error: 'Valid IANA timezone required' }, 400); }
      if (!zone || !Number.isFinite(due.getTime()) || !/([zZ]|[+-]\d{2}:\d{2})$/.test(raw.scheduledDatetime || raw.datetime || raw.scheduledTime || '')) return fail({ error: 'A valid offset-aware datetime and timezone are required' }, 400);
      const phone=await db.query.phoneNumbers.findFirst({where:(p,{eq})=>eq(p.id,session.phoneNumberId!)});
      const camp=session.campaignId?await db.query.campaigns.findFirst({where:(p,{eq})=>eq(p.id,session.campaignId!)}):null;
      if(!phone||!sameCallbackTimezone(zone,phone.timezoneIana||''))return fail({code:'TIMEZONE_MISMATCH',message:'Use the borrower timezone.'},400);
      zone=phone.timezoneIana!;
      if(due<=new Date())return fail({code:'CALLBACK_IN_PAST',message:'The submitted callback date is in the past. Resolve the agreed time using the current clock or get_specialist_availability; do not claim the requested time is unavailable.'},400);
      if(calendarDays(localDate(new Date(),zone),localDate(due,zone))>(camp?.callbackHorizonDays??7))return fail({code:'CALLBACK_BEYOND_HORIZON',message:'The submitted date exceeds the callback horizon.'},400);
      const check=await evaluateContact(session.loanId!,session.campaignId||undefined,phone.id,'browser',due);
      const localWindow=checkC7CallingWindow({phone,channel:'telephone'} as any,due);if(!localWindow.passed&&raw.specialist!==true&&identity.paymentDiscussionStopped!==true)return fail({success:false,message:localWindow.reason},422);
      const blockers=check.evaluation.checkResults.filter((g:any)=>g.result==='fail'&&!['C8_PREFERRED_CONTACT_WINDOW','C10_COOLDOWN_CAPS','C11_CALLBACK','C12_CAPACITY'].includes(g.check));
      if(blockers.length&&raw.specialist!==true&&identity.paymentDiscussionStopped!==true)return fail({success:false,message:blockers.map((g:any)=>g.reason||g.check).join('; ')},422);
      let cb;try{cb=await db.transaction(async tx=>{
      await tx.execute(sql`SELECT id FROM conversation_sessions WHERE id=${session.id} FOR UPDATE`);
      const existing=await tx.query.callbacks.findFirst({where:(c,{and,eq})=>and(eq(c.conversationSessionId,session.id),eq(c.callbackScheduledDatetime,due),eq(c.status,'scheduled'))});
      if(existing)return existing;
      await cancelSessionCallbacks(tx,session.id,'vapi_provider_assistant','Borrower replaced the earlier callback time.');
      const specialist=raw.specialist===true||identity.paymentDiscussionStopped===true;
      const [cb] = await tx.insert(callbacks).values({ assignedContactId:null,conversationSessionId:session.id,loanId: session.loanId, phoneNumberId: session.phoneNumberId, sourceType:specialist?'SPECIALIST_CALLBACK':'BORROWER_REQUEST_FROM_BROWSER', callbackRequestedAt: new Date(), callbackScheduledDatetime: due, callbackTimezoneIana: zone, humanReadableNote: sanitizeText(raw.note || 'Borrower requested callback in browser conversation') }).returning();
      await tx.insert(scheduledJobs).values({ callbackId:cb.id, loanId: session.loanId, campaignId: session.campaignId, phoneNumberId: session.phoneNumberId, jobType:specialist?'SPECIALIST_CALLBACK':'BORROWER_CALLBACK',status:specialist?'awaiting_staff':'scheduled', dueAtUtc: due, originalTimezoneIana: zone, scheduledBy: 'browser_borrower', notes: `Callback ${cb.id}` });
      if(specialist)await tx.insert(humanEscalations).values({loanId:session.loanId!,conversationSessionId:session.id,reason:'SCHEDULED_SPECIALIST_CALLBACK',priority:3,notes:`Specialist callback requested for ${due.toISOString()} (${zone}); staff attendance not confirmed. ${sanitizeText(raw.note||'')}`});
      return cb;
      });
      }catch(error){return fail({code:'CALLBACK_RESERVATION_FAILED',message:(error as Error).message},422);}
      result = { success: true, execution: 'created_locally', callbackId: cb.id, assignedContactId:cb.assignedContactId,message:cb.sourceType==='SPECIALIST_CALLBACK'?'Specialist callback request saved to urgent Servicing Records for a human to call at the requested time. No staff calendar was checked and no appointment is guaranteed. The automated system will not call for this specialist request.':'Automatic borrower callback saved for the requested local time. It takes priority over ordinary preferred hours and campaign cadence, subject to telephone permission and configured contact checks. No call has been dispatched now.' };
    }
    if (tool === 'transfer-to-agent') {
      try{result=await startHumanHandoff(session.id,raw.reason||'HUMAN_REQUESTED',sanitizeText(raw.notes||'Live representative requested'),undefined,raw.phoneBridgeConsent===true,{audioMode:raw.audioMode,confirmed:raw.audioChoiceConfirmed===true});}
      catch(error){result={success:false,message:(error as Error).message,liveTransferStatus:'NOT_CONNECTED'};}
    }
    if(tool==='cancel-handoff'){
      if(raw.confirmed!==true)return c.json({success:false,message:'An explicit request to cancel the human connection is required.'},400);
      const row=await latestHandoff(session.id);if(row)await cancelHandoff(row);
      result={success:true,message:'Pending human connection cancelled or already ended. Protected hardship/compliance handling still applies. Do not promise a new transfer from this cancelled request.'};
    }
    if (tool === 'flag-compliance-event') {
      await db.insert(complianceEvents).values({ loanId: session.loanId, eventType: raw.eventType || 'REVIEW_REQUIRED', details: sanitizePayload({ sessionId: ref, notes: raw.notes }) });
      if(raw.eventType==='DNC_REQUEST'){const scope=raw.scope==='number'?'number':'account';await db.update(conversationSessions).set({participantContext:{...identity,dncScope:scope}}).where(eq(conversationSessions.id,session.id));await db.insert(dncRecords).values({loanId:session.loanId,phoneNumberId:scope==='number'?session.phoneNumberId:null,scope,source:'borrower_voice_request'});}
      if(raw.eventType==='DECEASED_REPORTED')await db.update(loans).set({isDeceased:true}).where(eq(loans.id,session.loanId!));
      if (raw.eventType === 'DISPUTE_ASSERTION') await db.update(loans).set({ hasActiveDispute: true }).where(eq(loans.id, session.loanId));
      if (raw.eventType === 'LEGAL_TRIGGER') await db.update(loans).set({ hasLegalTrigger: true }).where(eq(loans.id, session.loanId));
      if (raw.eventType === 'SCRA_IDENTIFIED') await db.update(loans).set({ isScra: true }).where(eq(loans.id, session.loanId));
      if (['DISPUTE_ASSERTION','LEGAL_TRIGGER','SAFETY_ESCALATION','SCRA_IDENTIFIED','DECEASED_REPORTED'].includes(raw.eventType)) await db.insert(humanEscalations).values({loanId:session.loanId,reason:raw.eventType,priority:escalationPriority(raw.eventType),notes:sanitizeText(raw.notes || 'Human review required by browser compliance event')});
      await db.update(conversationSessions).set({ sessionStatus:'stopping', updatedAt:new Date() }).where(eq(conversationSessions.id,session.id));
      result = { success: true, execution: 'created_locally', message: 'Compliance event saved; applicable contact suppression is active.' };
    }
    if (tool === 'log-disposition') {
      const outcome = sanitizePayload(raw.structuredOutcome || raw.outcome || {});
      const disposition = outcome.disposition || raw.disposition;
      if (!disposition) return c.json({ error: 'Disposition required' }, 400);
      let saved;
      try{saved=await saveBrowserOutcome(session.id,disposition,outcome,outcome.notes?.reasonSummary||raw.notes||'');}
      catch(error){return c.json({success:false,error:(error as Error).message},400);}
      result = { success: true, commitmentId:saved.commitmentId, execution: 'created_locally', message: 'Conversation outcome saved locally. External servicing delivery has not occurred.' };
    }
    const entry = sanitizePayload({ name: tool, args: tool === 'verify-identity' ? { method:raw.method } : raw, result, timestamp: new Date().toISOString() });
    await db.update(conversationSessions).set({ toolInvocations: sql`${conversationSessions.toolInvocations} || ${JSON.stringify([entry])}::jsonb`, updatedAt: new Date() }).where(eq(conversationSessions.id, session.id));
    await db.insert(stateChangeLog).values({ loanId: session.loanId, sessionId: ref, fieldName: `browser_tool:${tool}`, newValue: result, changedBy: 'vapi_provider_assistant' });
    return c.json(result);
  });
}
