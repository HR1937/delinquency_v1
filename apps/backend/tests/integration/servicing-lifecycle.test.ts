import {beforeAll,afterAll,test,expect} from 'bun:test';
import {app} from '../../src/index';
import {db} from '../../src/db/client';
import {config} from '../../src/config';
import {loans,borrowers,phoneNumbers,campaigns,conversationSessions,stateChangeLog,smsMessages,qaEscalationRecipients,operationalSettings,servicingOutbox,v1Restrictions,callbacks,scheduledJobs,humanEscalations,complianceEvents,dncRecords,ptpCommitments} from '../../src/db/schema';
import {eq,sql} from 'drizzle-orm';
import {assertDisposableTestDatabase} from '../test-cleanup';
import {sendPaymentInformationLink,paymentInformationPage} from '../../src/domain/servicing/PaymentLinks';
import {OperationalSettingsService} from '../../src/domain/settings/OperationalSettingsService';
import {evaluateContact} from '../../src/domain/eligibility/EvaluationService';
import {localDate} from '../../src/domain/accounts/ServicingClock';
import {refreshServicingDates} from '../../src/domain/accounts/ServicingClockService';
import {authorizedTelephoneContact} from '../../src/domain/accounts/AuthorizedTelephone';
import twilio from 'twilio';
import {humanProvider,startHumanHandoff,getHandoff} from '../../src/domain/escalation/HumanHandoff';
import {TelephoneDestinationPolicy} from '../../src/providers/twilio/TelephoneDestinationPolicy';
import {closingProviderEvent} from '../../src/providers/vapi/ClosingControl';
const callbackTime=(hour:number)=>{const at=new Date(Date.now()+2*86400000);at.setUTCHours(hour-5,30,0,0);return at.toISOString();};
let loan:any,phone:any,person:any,camp:any,recipient:any,settings:any,old:any,slotStaff:any;
const request=(path:string,method='GET',body?:any)=>app.request(new Request(`http://localhost/api/v1${path}`,{method,headers:{'Content-Type':'application/json','x-vapi-secret':config.VAPI_WEBHOOK_SECRET},body:body===undefined?undefined:JSON.stringify(body)}));
const makeSession=async(context:any={browserNameVerified:true,recordingConsent:true})=>(await db.insert(conversationSessions).values({sessionId:`BROWSER-LIFECYCLE-${crypto.randomUUID()}`,loanId:loan.id,borrowerId:person.id,phoneNumberId:phone.id,campaignId:camp.id,sourceProvenance:'browser_account_test',participantContext:context}).returning())[0];
const tool=async(s:any,name:string,body:any={})=>(await request(`/tools/${name}`,'POST',{callAttemptId:s.sessionId,...body})).json();
beforeAll(async()=>{
 assertDisposableTestDatabase();settings=await db.query.operationalSettings.findFirst({where:(s,{eq})=>eq(s.id,'default')});
 old={ids:config.BROWSER_TEST_PARTICIPANT_IDS,at:config.BROWSER_TEST_PARTICIPATION_CONFIRMED_AT,sms:process.env.TWILIO_SMS_MODE,tel:config.AUTHORIZED_TELEPHONE_PARTICIPANT_IDS};
 [recipient]=await db.insert(qaEscalationRecipients).values({agentKey:`LIFE-${crypto.randomUUID()}`,displayName:'Isolated Participant',phoneE164:'+12025550179',phoneMasked:'****0179',isActive:true}).returning();
 config.BROWSER_TEST_PARTICIPANT_IDS=recipient.id;config.BROWSER_TEST_PARTICIPATION_CONFIRMED_AT=new Date().toISOString();config.AUTHORIZED_TELEPHONE_PARTICIPANT_IDS='';process.env.TWILIO_SMS_MODE='enable';
 [camp]=await db.insert(campaigns).values({name:`Lifecycle fixture ${crypto.randomUUID()}`,recordPurpose:'browser_test',status:'ready'}).returning();
 [loan]=await db.insert(loans).values({loanNumber:`LIFECYCLE-${crypto.randomUUID()}`,recordPurpose:'browser_test',scenarioType:`browser_team:${recipient.id}`,dpd:15,dpdBaseline:15,dpdAsOfDate:localDate(new Date(),'Asia/Kolkata'),servicingTimezone:'Asia/Kolkata',delinquencyBucket:'1-30',pastDueAmount:'100',totalToCure:'110'}).returning();
 [person]=await db.insert(borrowers).values({loanId:loan.id,firstName:'Isolated',lastName:'Participant'}).returning();
 [phone]=await db.insert(phoneNumbers).values({loanId:loan.id,borrowerId:person.id,phoneE164:recipient.phoneE164,isActive:true,isPrimary:true,timezoneIana:'Asia/Kolkata'}).returning();
 await OperationalSettingsService.updateSettings({voiceMode:'BROWSER_TESTING',smsEnabled:true},'isolated_lifecycle_fixture');
});
afterAll(async()=>{
 if(loan)await db.execute(sql`DELETE FROM human_handoffs WHERE conversation_session_id IN (SELECT id FROM conversation_sessions WHERE loan_id=${loan.id})`);
 config.BROWSER_TEST_PARTICIPANT_IDS=old.ids;config.BROWSER_TEST_PARTICIPATION_CONFIRMED_AT=old.at;config.AUTHORIZED_TELEPHONE_PARTICIPANT_IDS=old.tel;
 if(old.sms===undefined)delete process.env.TWILIO_SMS_MODE;else process.env.TWILIO_SMS_MODE=old.sms;
 if(settings)await db.update(operationalSettings).set({voiceMode:settings.voiceMode,smsEnabled:settings.smsEnabled}).where(eq(operationalSettings.id,'default'));
 if(loan){await db.execute(sql`DELETE FROM specialist_bookings WHERE conversation_session_id IN (SELECT id FROM conversation_sessions WHERE loan_id=${loan.id})`);await db.execute(sql`DELETE FROM payment_links WHERE loan_id=${loan.id}`);for(const table of [stateChangeLog,smsMessages,scheduledJobs,callbacks,ptpCommitments,humanEscalations,complianceEvents,dncRecords,v1Restrictions,servicingOutbox,conversationSessions,phoneNumbers,borrowers] as const)await db.delete(table).where(eq((table as any).loanId,loan.id));await db.delete(loans).where(eq(loans.id,loan.id));}
 if(slotStaff)await db.delete(qaEscalationRecipients).where(eq(qaEscalationRecipients.id,slotStaff.id));
 if(camp)await db.delete(campaigns).where(eq(campaigns.id,camp.id));if(recipient)await db.delete(qaEscalationRecipients).where(eq(qaEscalationRecipients.id,recipient.id));
});
test('payment SMS requires its own permission, verified session and enabled messaging',async()=>{
 const session=await makeSession();const params={loanId:loan.id,phoneId:phone.id,sessionId:session.id,consent:false};
 await expect(sendPaymentInformationLink(params)).rejects.toThrow('permission');
 await OperationalSettingsService.updateSettings({smsEnabled:false},'isolated_lifecycle_fixture');
 await expect(sendPaymentInformationLink({...params,consent:true})).rejects.toThrow('SMS is off');
 await OperationalSettingsService.updateSettings({smsEnabled:true},'isolated_lifecycle_fixture');
 const unverified=await makeSession({});await expect(sendPaymentInformationLink({...params,sessionId:unverified.id,consent:true})).rejects.toThrow('Identity');
 await expect(sendPaymentInformationLink({...params,consent:true,amount:111})).rejects.toThrow('amount');
});
test('authorized SMS carries the selected amount to an expiring opaque link, and retry does not send twice',async()=>{
 const s=await makeSession();let count=0,body='';const clientMock={messages:{create:async(args:any)=>{count++;body=args.body;return {sid:`SM-${crypto.randomUUID()}`,status:'queued'};}}};
 const params={loanId:loan.id,phoneId:phone.id,sessionId:s.id,consent:true,amount:45.67,clientMock};
 const first=await sendPaymentInformationLink(params);expect(first.success).toBe(true);expect(first.status).toBe('queued');expect(first.message).toContain('not confirmed');
 const token=body.match(/\/pay\/([\w-]{43})/)![1];expect(token.length).toBe(43);expect(body).toContain('45.67');expect(body).not.toContain(loan.id);
 const page=await paymentInformationPage(token);expect(page).toContain('45.67');expect(page).toContain('demo payment link');expect(page).not.toContain('<input');expect(page).not.toContain(person.firstName);
 const response=await app.request(`http://localhost/pay/${token}`);expect(response.status).toBe(200);expect(response.headers.get('Cache-Control')).toBe('no-store');
 expect((await sendPaymentInformationLink(params)).success).toBe(true);expect(count).toBe(1);
 await db.execute(sql`UPDATE payment_links SET expires_at=now()-interval '1 second' WHERE conversation_session_id=${s.id}`);
 expect(await paymentInformationPage(token)).toBeNull();expect(await paymentInformationPage('../etc/passwd')).toBeNull();
 expect((await db.query.ptpCommitments.findMany({where:(p,{eq})=>eq(p.conversationSessionId,s.id)})).length).toBe(0);
});
test('DNC and hardship block a payment link even with an explicit request',async()=>{
 const s=await makeSession();await db.update(phoneNumbers).set({dnc:true}).where(eq(phoneNumbers.id,phone.id));
 try{await expect(sendPaymentInformationLink({loanId:loan.id,phoneId:phone.id,sessionId:s.id,consent:true})).rejects.toThrow('suppressed');}finally{await db.update(phoneNumbers).set({dnc:false}).where(eq(phoneNumbers.id,phone.id));}
 await db.update(conversationSessions).set({structuredDisposition:'RPC_HARDSHIP_REFERRED'}).where(eq(conversationSessions.id,s.id));
 await expect(sendPaymentInformationLink({loanId:loan.id,phoneId:phone.id,sessionId:s.id,consent:true})).rejects.toThrow('Hardship');
});
test('a saved temporary restriction changes the deterministic future gate, and expires at its endpoint',async()=>{
 const s=await makeSession(),now=new Date(),end=new Date(now.getTime()+3600000);
 const result=await tool(s,'save-contact-restriction',{start:new Date(now.getTime()-60000).toISOString(),end:end.toISOString(),timezone:'Asia/Kolkata',note:'Participant asked not to call during this interval.'});expect(result.success).toBe(true);
 try{expect((await evaluateContact(loan.id,camp.id,phone.id,'browser',now)).evaluation.checkResults.find(c=>c.check==='C9_V1_RESTRICTION')?.result).toBe('fail');expect((await evaluateContact(loan.id,camp.id,phone.id,'browser',end)).evaluation.checkResults.find(c=>c.check==='C9_V1_RESTRICTION')?.result).toBe('pass');}finally{await db.delete(v1Restrictions).where(eq(v1Restrictions.id,result.restrictionId));}
});
test('callback rejects stale, missing-offset, wrong-zone and beyond-horizon timestamps',async()=>{
 const s=await makeSession();for(const args of [{scheduledDatetime:'2020-01-01T10:00:00+05:30',timezone:'Asia/Kolkata'},{scheduledDatetime:'2030-01-01T10:00:00+05:30',timezone:'Asia/Kolkata'},{scheduledDatetime:'2030-01-01T10:00:00',timezone:'Asia/Kolkata'},{scheduledDatetime:new Date(Date.now()+86400000).toISOString(),timezone:'America/New_York'}])expect((await tool(s,'schedule-callback',args)).success).not.toBe(true);
 expect((await db.query.callbacks.findMany({where:(p,{eq})=>eq(p.conversationSessionId,s.id)})).length).toBe(0);
});
test('automatic closing needs a saved actual outcome, and participant activity cancels it',async()=>{
 const s=await makeSession();expect((await tool(s,'prepare-closing')).success).toBe(false);
 expect((await tool(s,'log-disposition',{disposition:'RPC_NO_RESOLUTION',notes:'Participant had no further request.'})).success).toBe(true);
 expect((await tool(s,'prepare-closing')).closingArmed).toBe(true);expect((await (await request(`/browser/sessions/${s.id}/closing`)).json()).armed).toBe(true);
 await request(`/browser/sessions/${s.id}`,'PATCH',{cancelClosing:true});expect((await (await request(`/browser/sessions/${s.id}/closing`)).json()).armed).toBe(false);
});
test('a passed promise date enters reconciliation, not invented missed or paid status',async()=>{
 const yesterday=new Date(Date.now()-86400000);const [ptp]=await db.insert(ptpCommitments).values({loanId:loan.id,amount:'20',promisedDate:localDate(yesterday,'Asia/Kolkata'),promisedTimezoneIana:'Asia/Kolkata',status:'pending'}).returning();
 await refreshServicingDates(true);const saved=await db.query.ptpCommitments.findFirst({where:(p,{eq})=>eq(p.id,ptp.id)});expect(saved?.status).toBe('overdue_review');expect(saved?.paymentConfirmedAt).toBeNull();
});
test('telephone authorization matches the exact configured participant and never rewrites phone consent',async()=>{
 expect(await authorizedTelephoneContact(loan,phone)).toBeNull();config.AUTHORIZED_TELEPHONE_PARTICIPANT_IDS=recipient.id;
 try{expect((await authorizedTelephoneContact(loan,phone))?.id).toBe(recipient.id);expect(await authorizedTelephoneContact(loan,{...phone,phoneE164:'+12025550180'})).toBeNull();expect(await authorizedTelephoneContact({...loan,scenarioType:'browser_demo:example'},phone)).toBeNull();expect((await db.query.phoneNumbers.findFirst({where:(p,{eq})=>eq(p.id,phone.id)}))?.tcpaConsent).not.toBe(true);}finally{config.AUTHORIZED_TELEPHONE_PARTICIPANT_IDS='';}
});
test('recurring do-not-call-before-five is enforced in local time without creating permanent DNC',async()=>{
 const s=await makeSession();const result=await tool(s,'save-contact-restriction',{daysOfWeek:[1],timeStart:'00:00',timeEnd:'17:00',timezone:'Asia/Kolkata',note:'Do not call Mondays before 5pm.'});expect(result.success).toBe(true);
 const monday=new Date();monday.setUTCDate(monday.getUTCDate()+((8-monday.getUTCDay())%7||7));monday.setUTCHours(10,30,0,0);const afterFive=new Date(monday.getTime()+2*3600000),tuesday=new Date(monday.getTime()+86400000);
 try{for(const [instant,expected] of [[monday.toISOString(),'fail'],[afterFive.toISOString(),'pass'],[tuesday.toISOString(),'pass']])expect((await evaluateContact(loan.id,camp.id,phone.id,'browser',new Date(instant))).evaluation.checkResults.find(c=>c.check==='C9_V1_RESTRICTION')?.result).toBe(expected);}finally{await db.delete(v1Restrictions).where(eq(v1Restrictions.id,result.restrictionId));}
 expect((await db.query.dncRecords.findMany({where:(d,{eq})=>eq(d.loanId,loan.id)})).length).toBe(0);
});
test('number-scoped DNC stays number-scoped when its final disposition is saved',async()=>{
 const s=await makeSession();expect((await tool(s,'flag-compliance-event',{eventType:'DNC_REQUEST',scope:'number',notes:'Do not call this number again.'})).success).toBe(true);
 expect((await tool(s,'log-disposition',{disposition:'NO_RPC_DNC_REQUESTED'})).success).toBe(true);
 const records=await db.query.dncRecords.findMany({where:(d,{eq})=>eq(d.loanId,loan.id)});expect(records.length).toBe(1);expect(records[0].scope).toBe('number');expect(records[0].phoneNumberId).toBe(phone.id);
 await db.delete(dncRecords).where(eq(dncRecords.loanId,loan.id));
});
test('deceased, legal, dispute and protected-servicemember tools persist their actual hold and human case',async()=>{
 for(const [eventType,field] of [['DECEASED_REPORTED','isDeceased'],['LEGAL_TRIGGER','hasLegalTrigger'],['DISPUTE_ASSERTION','hasActiveDispute'],['SCRA_IDENTIFIED','isScra']]){
  const s=await makeSession();expect((await tool(s,'flag-compliance-event',{eventType,notes:'Isolated branch coverage fixture.'})).success).toBe(true);
  const changed=await db.query.loans.findFirst({where:(l,{eq})=>eq(l.id,loan.id)});expect((changed as any)[field]).toBe(true);
  expect((await evaluateContact(loan.id,camp.id,phone.id,'browser')).evaluation.eligible).toBe(false);
  expect((await db.query.humanEscalations.findMany({where:(h,{eq})=>eq(h.loanId,loan.id)})).some(h=>h.reason===eventType)).toBe(true);
  await db.update(loans).set({[field]:false}).where(eq(loans.id,loan.id));
 }
});
test('SMS status requires Twilio signature, and an old queued callback cannot undo delivery',async()=>{
 const row=await db.query.smsMessages.findFirst({where:(s,{eq})=>eq(s.loanId,loan.id)});expect(row).toBeTruthy();
 const beforeToken=config.TWILIO_AUTH_TOKEN;config.TWILIO_AUTH_TOKEN='isolated-callback-signature';
 try{
  const post=(status:string,signed:boolean)=>{const body={MessageSid:row!.twilioMessageSid!,MessageStatus:status};const signature=twilio.getExpectedTwilioSignature(config.TWILIO_AUTH_TOKEN,`${new URL(config.PUBLIC_BASE_URL).origin}/api/v1/webhooks/twilio/status`,body);return app.request(new Request('http://localhost/api/v1/webhooks/twilio/status',{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded',...(signed?{'x-twilio-signature':signature}:{})},body:new URLSearchParams(body).toString()}));};
  expect((await post('delivered',false)).status).toBe(401);expect((await post('delivered',true)).status).toBe(200);expect((await post('queued',true)).status).toBe(200);
  expect((await db.query.smsMessages.findFirst({where:(s,{eq})=>eq(s.id,row!.id)}))?.status).toBe('delivered');
 }finally{config.TWILIO_AUTH_TOKEN=beforeToken;}
});

test('a hallucinated past callback date reports the actual cause and persists the failed tool receipt',async()=>{
 const s=await makeSession();const result=await tool(s,'schedule-callback',{scheduledDatetime:'2024-06-07T12:00:00+05:30',timezone:'Asia/Kolkata',specialist:true});
 expect(result.code).toBe('CALLBACK_IN_PAST');expect(result.clock.tomorrowDate).toMatch(/^20[0-9]{2}-/);expect(Date.parse(result.clock.nowUtc)).toBeGreaterThan(Date.parse('2026-01-01'));
 const stored=await db.query.conversationSessions.findFirst({where:(x,{eq})=>eq(x.id,s.id)});expect((stored?.toolInvocations as any[]).some(t=>t.result?.code==='CALLBACK_IN_PAST')).toBe(true);
});

test('disabled SMS reports the actual switch while account context and availability clock remain usable',async()=>{
 await OperationalSettingsService.updateSettings({smsEnabled:false},'fixture');
 try{const s=await makeSession(),context=await tool(s,'get-borrower-context');expect(context.success).toBe(true);expect(context.context.paymentChannelReason).toBe('SMS_DISABLED_BY_OPERATOR');expect(context.context.pastDueAmount).toBeTruthy();expect(context.context.clock.timezone).toBe('Asia/Kolkata');const slots=await tool(s,'get-specialist-availability',{relativeDay:'tomorrow',localTime:'12:00'});expect(slots.success).toBe(true);expect(slots.reserved).toBe(false);}
 finally{await OperationalSettingsService.updateSettings({smsEnabled:true},'fixture');}
});

test('a callback outcome cannot be saved without an actual scheduled callback',async()=>{
 const s=await makeSession();const result=await tool(s,'log-disposition',{disposition:'RPC_CALLBACK_REQUESTED',structuredOutcome:{callbackScheduled:true}});
 expect(result.success).toBe(false);expect(result.error).toContain('No callback was saved');
});

test('tomorrow at 2pm is booked even when live browser transfer is unavailable, and retries do not duplicate it',async()=>{
 [slotStaff]=await db.insert(qaEscalationRecipients).values({agentKey:crypto.randomUUID(),displayName:'Callback fixture specialist',phoneE164:'+12025550188',phoneMasked:'fixture',handoffEnabled:true,routingRank:0}).returning();
 const session=await makeSession(),availability=await tool(session,'get-specialist-availability',{relativeDay:'tomorrow',localTime:'14:00'});
 expect(availability.success).toBe(true);expect(availability.slots.length).toBeGreaterThan(0);const slot=availability.slots[0];
 expect(slot.localDate).toBe(availability.clock.tomorrowDate);expect(slot.localTime).toBe('14:00');
 const args={scheduledDatetime:slot.scheduledDatetime,timezone:slot.timezone,specialist:true,note:'Caller changed their mind after declining and requested tomorrow at 2pm.'};
 const booked=await tool(session,'schedule-callback',args);expect(booked.success).toBe(true);
 const again=await tool(session,'schedule-callback',args);expect(again.callbackId).toBe(booked.callbackId);
 const stored=await db.query.callbacks.findMany({where:(c,{eq})=>eq(c.conversationSessionId,session.id)});expect(stored.length).toBe(1);expect(stored[0].assignedContactId).toBe(slotStaff.id);
 expect((await tool(session,'log-disposition',{disposition:'RPC_CALLBACK_REQUESTED',structuredOutcome:{callbackScheduled:true}})).success).toBe(true);
});

test('changing a callback replaces only this conversation appointment; cancellation clears pending work',async()=>{
 const s=await makeSession(),other=await makeSession();
 const first=await tool(s,'schedule-callback',{scheduledDatetime:callbackTime(12),timezone:'Asia/Calcutta'});expect(first.success).toBe(true);
 const independent=await tool(other,'schedule-callback',{scheduledDatetime:callbackTime(12),timezone:'Asia/Kolkata'});expect(independent.success).toBe(true);
 const changed=await tool(s,'schedule-callback',{scheduledDatetime:callbackTime(13),timezone:'Asia/Kolkata'});expect(changed.success).toBe(true);expect(changed.callbackId).not.toBe(first.callbackId);
 const rows=await db.query.callbacks.findMany({where:(c,{eq})=>eq(c.conversationSessionId,s.id)});expect(rows.filter(r=>r.status==='scheduled').length).toBe(1);expect(rows.find(r=>r.id===first.callbackId)?.status).toBe('cancelled');
 expect((await tool(s,'cancel-callback',{confirmed:false})).success).toBe(false);
 expect((await tool(s,'cancel-callback',{confirmed:true})).success).toBe(true);expect((await tool(s,'cancel-callback',{confirmed:true})).cancelledCallbackIds).toEqual([]);
 expect((await db.query.scheduledJobs.findMany({where:(j,{eq})=>eq(j.callbackId,changed.callbackId)})).every(j=>j.status==='cancelled')).toBe(true);
 expect((await db.query.callbacks.findFirst({where:(c,{eq})=>eq(c.id,independent.callbackId)}))?.status).toBe('scheduled');
});
test('failed specialist rescheduling keeps the old booking and callback intact',async()=>{
 const s=await makeSession(),blocker=await makeSession();const first=await tool(s,'schedule-callback',{scheduledDatetime:callbackTime(15),timezone:'Asia/Kolkata',specialist:true});expect(first.success).toBe(true);
 const contacts=await db.query.qaEscalationRecipients.findMany();
 for(const contact of contacts.filter(c=>c.isActive&&c.handoffEnabled))await db.execute(sql`INSERT INTO specialist_bookings(contact_id,conversation_session_id,starts_at,ends_at) VALUES(${contact.id},${blocker.id},${callbackTime(16)},${new Date(Date.parse(callbackTime(16))+900000).toISOString()})`);
 try{const changed=await tool(s,'schedule-callback',{scheduledDatetime:callbackTime(16),timezone:'Asia/Kolkata',specialist:true});expect(changed.success).toBe(false);expect((await db.query.callbacks.findFirst({where:(c,{eq})=>eq(c.id,first.callbackId)}))?.status).toBe('scheduled');expect((await db.execute(sql`SELECT status FROM specialist_bookings WHERE callback_id=${first.callbackId}`)).every(r=>r.status==='reserved')).toBe(true);}
 finally{await db.execute(sql`DELETE FROM specialist_bookings WHERE conversation_session_id=${blocker.id}`);}
});
test('an already running callback cannot be cancelled or silently replaced',async()=>{
 const s=await makeSession();const first=await tool(s,'schedule-callback',{scheduledDatetime:callbackTime(17),timezone:'Asia/Kolkata'});expect(first.success).toBe(true);
 await db.update(scheduledJobs).set({status:'running'}).where(eq(scheduledJobs.callbackId,first.callbackId));
 expect((await tool(s,'cancel-callback',{confirmed:true})).success).toBe(false);expect((await tool(s,'schedule-callback',{scheduledDatetime:callbackTime(18),timezone:'Asia/Kolkata'})).success).toBe(false);
 expect((await db.query.callbacks.findFirst({where:(c,{eq})=>eq(c.id,first.callbackId)}))?.status).toBe('scheduled');
});
test('a promise survives omitted fields, is revised in place, and can be explicitly withdrawn',async()=>{
 const s=await makeSession(),today=localDate(new Date(),'Asia/Kolkata');
 const first=await tool(s,'log-disposition',{disposition:'RPC_PROMISE_TO_PAY',structuredOutcome:{ptpAmount:50,ptpDate:today}});expect(first.success).toBe(true);
 const revised=await tool(s,'log-disposition',{disposition:'RPC_PROMISE_TO_PAY',structuredOutcome:{ptpAmount:35,ptpDate:today}});expect(revised.commitmentId).toBe(first.commitmentId);
 const closing=await tool(s,'log-disposition',{disposition:'RPC_NO_RESOLUTION',notes:'Borrower ended with no further questions.'});expect(closing.commitmentId).toBe(first.commitmentId);
 let saved=await db.query.conversationSessions.findFirst({where:(c,{eq})=>eq(c.id,s.id)});expect((saved?.structuredOutcome as any).ptpAmount).toBe(35);
 expect((await tool(s,'log-disposition',{disposition:'RPC_NO_RESOLUTION',structuredOutcome:{promiseWithdrawn:true},notes:'Borrower explicitly withdrew the promise.'})).success).toBe(true);
 expect((await db.query.ptpCommitments.findFirst({where:(p,{eq})=>eq(p.id,first.commitmentId)}))?.status).toBe('cancelled');
 saved=await db.query.conversationSessions.findFirst({where:(c,{eq})=>eq(c.id,s.id)});expect((saved?.structuredOutcome as any).ptpAmount).toBeNull();
 const outbox=await db.query.servicingOutbox.findFirst({where:(o,{eq})=>eq(o.conversationSessionId,s.id)});expect((outbox?.payload as any).commitmentId).toBeNull();expect((outbox?.payload as any).outcome.promiseWithdrawn).toBe(true);
 expect((await tool(s,'log-disposition',{disposition:'RPC_PROMISE_TO_PAY'})).success).toBe(false);
});
test('past or fractional-cent promises and contradictory withdrawal terms cannot be saved',async()=>{
 const s=await makeSession(),today=localDate(new Date(),'Asia/Kolkata'),yesterday=localDate(new Date(Date.now()-86400000),'Asia/Kolkata');
 for(const structuredOutcome of [{ptpAmount:10,ptpDate:yesterday},{ptpAmount:10.001,ptpDate:today},{ptpAmount:true,ptpDate:today},{promiseWithdrawn:true,ptpAmount:10,ptpDate:today}])expect((await tool(s,'log-disposition',{disposition:'RPC_PROMISE_TO_PAY',structuredOutcome})).success).toBe(false);
 expect((await db.query.ptpCommitments.findMany({where:(p,{eq})=>eq(p.conversationSessionId,s.id)})).length).toBe(0);
});
test('promise dates use the account calendar and paid commitments cannot be silently rewritten',async()=>{
 const s=await makeSession();await db.update(loans).set({servicingTimezone:'America/Adak'}).where(eq(loans.id,loan.id));
 try{const first=await tool(s,'log-disposition',{disposition:'RPC_PROMISE_TO_PAY',structuredOutcome:{ptpAmount:20,ptpDate:localDate(new Date(),'America/Adak')}});expect(first.success).toBe(true);
 await db.update(ptpCommitments).set({status:'fulfilled',paymentConfirmedAt:new Date()}).where(eq(ptpCommitments.id,first.commitmentId));
 expect((await tool(s,'log-disposition',{disposition:'RPC_NO_RESOLUTION',structuredOutcome:{promiseWithdrawn:true}})).success).toBe(false);
 expect((await db.query.ptpCommitments.findFirst({where:(p,{eq})=>eq(p.id,first.commitmentId)}))?.status).toBe('fulfilled');
 }finally{await db.update(loans).set({servicingTimezone:'Asia/Kolkata'}).where(eq(loans.id,loan.id));}
});
test('provider timeout does not resend an uncertain SMS when the tool is retried',async()=>{
 const s=await makeSession();let calls=0;const params={loanId:loan.id,phoneId:phone.id,sessionId:s.id,consent:true,amount:10,clientMock:{messages:{create:async()=>{calls++;throw new Error('Mocked provider timeout');}}}};
 await expect(sendPaymentInformationLink(params)).rejects.toThrow('unconfirmed');const retry=await sendPaymentInformationLink(params);expect(retry.success).toBe(false);expect(retry.status).toBe('unconfirmed');expect(calls).toBe(1);
});
test('cancelling an ordinary handoff restores payment assistance but never removes a hardship restriction',async()=>{
 const prior={client:humanProvider.client,check:TelephoneDestinationPolicy.check,key:process.env.TWILIO_BROWSER_API_KEY,secret:process.env.TWILIO_BROWSER_API_SECRET,sid:config.TWILIO_ACCOUNT_SID,auth:config.TWILIO_AUTH_TOKEN,number:config.TWILIO_VOICE_NUMBER};let staffCalls=0,messages=0;
 const calls=Object.assign((_sid:string)=>({update:async()=>({})}),{create:async()=>{staffCalls++;return {sid:'CA'+String(staffCalls).padStart(32,'0')};}});
 humanProvider.client=()=>({calls} as any);TelephoneDestinationPolicy.check=async()=>({permitted:true,verificationRequired:true,accountType:'Trial',code:'MOCK',message:'No real provider request',checkedAt:new Date().toISOString()});process.env.TWILIO_BROWSER_API_KEY='SK'+'1'.repeat(32);process.env.TWILIO_BROWSER_API_SECRET='fixture';config.TWILIO_ACCOUNT_SID='AC'+'1'.repeat(32);config.TWILIO_AUTH_TOKEN='fixture';config.TWILIO_VOICE_NUMBER='+12025550101';
 try{
  const s=await makeSession({browserNameVerified:true,recordingConsent:true,browserAudioReadyAt:new Date().toISOString()});
  const transfer=await startHumanHandoff(s.id,'HUMAN_REQUESTED','Caller asked to speak to a person');expect(transfer.status).toBe('ringing');
  expect((await db.query.conversationSessions.findFirst({where:(c,{eq})=>eq(c.id,s.id)}))?.participantContext).not.toHaveProperty('paymentDiscussionStopped',true);
  const sms={loanId:loan.id,phoneId:phone.id,sessionId:s.id,consent:true,amount:11,clientMock:{messages:{create:async()=>{messages++;return {sid:'SM'+crypto.randomUUID().replace(/-/g,''),status:'queued'};}}}};
  await expect(sendPaymentInformationLink(sms)).rejects.toThrow('human connection');
  expect((await tool(s,'cancel-handoff',{confirmed:false})).success).toBe(false);expect((await tool(s,'cancel-handoff',{confirmed:true})).success).toBe(true);expect((await getHandoff(transfer.id!)).status).toBe('cancelled');
  expect((await sendPaymentInformationLink(sms)).success).toBe(true);expect(messages).toBe(1);
  const protectedSession=await makeSession();delete process.env.TWILIO_BROWSER_API_KEY;
  const unavailable=await startHumanHandoff(protectedSession.id,'HARDSHIP','Borrower disclosed loss of income');expect(unavailable.code).toBe('BROWSER_AUDIO_NOT_CONFIGURED');
  await expect(sendPaymentInformationLink({...sms,sessionId:protectedSession.id})).rejects.toThrow('Hardship');expect(staffCalls).toBe(1);
 }finally{humanProvider.client=prior.client;TelephoneDestinationPolicy.check=prior.check;if(prior.key===undefined)delete process.env.TWILIO_BROWSER_API_KEY;else process.env.TWILIO_BROWSER_API_KEY=prior.key;if(prior.secret===undefined)delete process.env.TWILIO_BROWSER_API_SECRET;else process.env.TWILIO_BROWSER_API_SECRET=prior.secret;config.TWILIO_ACCOUNT_SID=prior.sid;config.TWILIO_AUTH_TOKEN=prior.auth;config.TWILIO_VOICE_NUMBER=prior.number;}
});
test('a provider-side interruption cancels closing while preserving consent and audio choice',async()=>{
 const s=await makeSession({browserNameVerified:true,recordingConsent:true,humanAudioMode:'phone'});await tool(s,'log-disposition',{disposition:'RPC_NO_RESOLUTION'});await tool(s,'prepare-closing');
 let saved=await db.query.conversationSessions.findFirst({where:(c,{eq})=>eq(c.id,s.id)});expect((saved?.participantContext as any).closingArmedAt).toBeTruthy();
 await closingProviderEvent(saved,{type:'speech-update',role:'user',status:'started'});
 saved=await db.query.conversationSessions.findFirst({where:(c,{eq})=>eq(c.id,s.id)});expect((saved?.participantContext as any).closingArmedAt).toBeUndefined();expect((saved?.participantContext as any).recordingConsent).toBe(true);expect((saved?.participantContext as any).humanAudioMode).toBe('phone');
});
