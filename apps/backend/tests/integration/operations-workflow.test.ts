import { beforeAll, afterAll, describe, test, expect } from 'bun:test';
import { app } from '../../src/index';
import { db } from '../../src/db/client';
import { config } from '../../src/config';
import { campaigns, loans, borrowers, phoneNumbers, campaignMembers, conversationSessions, stateChangeLog, providerWebhookEvents, callbacks, scheduledJobs, humanEscalations, dncRecords, complianceEvents, campaignMembershipAudit, servicingOutbox, ptpCommitments } from '../../src/db/schema';
import { eq, inArray } from 'drizzle-orm';
import { assertDisposableTestDatabase } from '../test-cleanup';
import { OperationalSettingsService } from '../../src/domain/settings/OperationalSettingsService';
import { signBrowserSession } from '../../src/providers/vapi/BrowserTools';
import { evaluateContact } from '../../src/domain/eligibility/EvaluationService';
import { DurableJobScheduler } from '../../src/jobs/DurableJobScheduler';
const id=crypto.randomUUID();
const callbackFixtureDate=new Date(Date.now()+86400000).toISOString().slice(0,10)+'T10:00:00+05:30';
let camp:any, verifiedCamp:any, loan:any, borrower:any, phone:any, session:any;
const request=(path:string,method='GET',body?:unknown,headers:Record<string,string>={})=>app.request(new Request(`http://localhost/api/v1${path}`,{method,headers:{'Content-Type':'application/json',...headers},body:body===undefined?undefined:JSON.stringify(body)}));
beforeAll(async()=>{
  assertDisposableTestDatabase();
  [camp]=await db.insert(campaigns).values({name:`Test cohort ${id}`,dpdMin:1,dpdMax:30,status:'ready'}).returning();
  [verifiedCamp]=await db.insert(campaigns).values({name:`Verified Contacts ${id}`,dpdMin:1,dpdMax:59,status:'draft'}).returning();
  [loan]=await db.insert(loans).values({loanNumber:`ISOLATED-${id}`,dpd:14,delinquencyBucket:'1-30',pastDueAmount:'20',totalToCure:'20'}).returning();
  [borrower]=await db.insert(borrowers).values({loanId:loan.id,firstName:'Isolated',lastName:'Test',servicerReferenceNumber:'reference-only-test'}).returning();
  [phone]=await db.insert(phoneNumbers).values({loanId:loan.id,borrowerId:borrower.id,phoneE164:'+15555550123',lineType:'mobile',timezoneIana:'Asia/Kolkata',isPrimary:true,isVerified:false,isHygieneVerified:true,tcpaConsent:false}).returning();
});
afterAll(async()=>{
  if(!loan)return;
  const sessions=await db.query.conversationSessions.findMany({where:(s,{eq})=>eq(s.loanId,loan.id)});
  for(const s of sessions) await db.delete(providerWebhookEvents).where(eq(providerWebhookEvents.externalId,`browser:${s.sessionId}:tool:callback-1`));
  for(const s of sessions) await db.delete(providerWebhookEvents).where(eq(providerWebhookEvents.externalId,`browser:${s.sessionId}:end-of-call-report`));
  for(const table of [stateChangeLog,scheduledJobs,callbacks,ptpCommitments,humanEscalations,dncRecords,complianceEvents,servicingOutbox,conversationSessions,campaignMembershipAudit,campaignMembers,phoneNumbers,borrowers] as const) await db.delete(table).where(eq((table as any).loanId,loan.id));
  await db.delete(loans).where(eq(loans.id,loan.id));await db.delete(campaigns).where(inArray(campaigns.id,[camp.id,verifiedCamp.id]));
});
describe('Operations workflows against an isolated real PostgreSQL database',()=>{
  test('rejects fabricated account defaults without writing a borrower',async()=>{const res=await request('/accounts','POST',{});expect(res.status).toBe(400);});
  test('carrier hygiene cannot enroll a contact into Verified Contacts',async()=>{const res=await request(`/campaigns/${verifiedCamp.id}/members`,'POST',{loanId:loan.id});expect(res.status).toBe(422);});
  test('explicit confirmation requires evidence and persists with an audit',async()=>{
    expect((await request(`/phones/${phone.id}`,'PATCH',{isVerified:true})).status).toBe(400);
    expect((await request(`/phones/${phone.id}`,'PATCH',{isVerified:true,verifiedBy:'Isolated Test Operator',verificationNotes:'Test fixture confirmation; not operational data.'})).status).toBe(200);
    const saved=await db.query.phoneNumbers.findFirst({where:(p,{eq})=>eq(p.id,phone.id)});expect(saved?.isVerified).toBe(true);expect(saved?.tcpaConsent).toBe(false);
    const log=await db.query.stateChangeLog.findFirst({where:(s,{and,eq})=>and(eq(s.loanId,loan.id),eq(s.fieldName,'contact_verified'))});expect(log).toBeDefined();
    expect((await request(`/campaigns/${verifiedCamp.id}/members`,'POST',{loanId:loan.id})).status).toBe(201);
  });
  test('browser off rejects both canonical and legacy start endpoints',async()=>{
    await OperationalSettingsService.updateSettings({voiceMode:'OFF'});
    for(const path of ['/browser/sessions','conversations/start','/integrations/web-qa-session'])expect((await request(path.startsWith('/')?path:`/${path}`,'POST',{campaignId:verifiedCamp.id,loanId:loan.id})).status).toBe(423);
    await OperationalSettingsService.updateSettings({voiceMode:'BROWSER_TESTING'});
  });
  test('queue preparation persists scheduled work without a provider call',async()=>{
    await db.insert(campaignMembers).values({campaignId:camp.id,loanId:loan.id,selectedPhoneNumberId:phone.id});
    const response=await request(`/operations/campaigns/${camp.id}/prepare`,'POST');expect(response.status).toBe(200);expect((await response.json()).created).toBe(1);
    const repeated=await request(`/operations/campaigns/${camp.id}/prepare`,'POST');expect((await repeated.json()).created).toBe(0);
  });
  test('browser tool callbacks are signed, persist actual local actions, and deduplicate retries',async()=>{
    await db.update(phoneNumbers).set({tcpaConsent:true,consentEvidence:'Isolated callback fixture consent'}).where(eq(phoneNumbers.id,phone.id));
    [session]=await db.insert(conversationSessions).values({sessionId:`BROWSER-${id}`,loanId:loan.id,borrowerId:borrower.id,campaignId:camp.id,phoneNumberId:phone.id,transportType:'BROWSER_WEBRTC'}).returning();
    const endpoint=`/webhooks/browser/${session.sessionId}/${signBrowserSession(session.sessionId)}`;
    const payload={message:{type:'tool-calls',call:{id:'isolated-web-call',type:'webCall'},toolCallList:[{id:'callback-1',function:{name:'schedule_callback',arguments:{scheduledDatetime:callbackFixtureDate,timezone:'Asia/Kolkata'}}}]}};
    expect((await request(`/webhooks/browser/${session.sessionId}/invalid`,'POST',payload)).status).toBe(401);
    const response=await request(endpoint,'POST',payload);expect(response.status).toBe(200);const result=JSON.parse((await response.json()).results[0].result);expect(result.execution).toBe('created_locally');
    const repeated=await request(endpoint,'POST',payload);expect(JSON.parse((await repeated.json()).results[0].result).callbackId).toBe(result.callbackId);
    const rows=await db.query.callbacks.findMany({where:(c,{eq})=>eq(c.loanId,loan.id)});expect(rows.length).toBe(1);expect(rows[0].sourceType).toBe('BORROWER_REQUEST_FROM_BROWSER');expect(rows[0].conversationSessionId).toBe(session.id);
    expect((await request('/tools/schedule-callback','POST',{callAttemptId:session.sessionId,scheduledDatetime:callbackFixtureDate,timezone:'Asia/Kolkata'},{'x-vapi-secret':config.VAPI_WEBHOOK_SECRET})).status).toBe(200);
    expect((await db.query.callbacks.findMany({where:(c,{eq})=>eq(c.conversationSessionId,session.id)})).length).toBe(1);
    const forbidden=await request('/tools/send-payment-link','POST',{callAttemptId:session.sessionId},{'x-vapi-secret':config.VAPI_WEBHOOK_SECRET});expect((await forbidden.json()).success).toBe(false);
  });
  test('specialist callback saves an exact-minute request without a calendar reservation or guaranteed appointment',async()=>{
    const [s]=await db.insert(conversationSessions).values({sessionId:`BROWSER-SPECIALIST-${id}`,loanId:loan.id,borrowerId:borrower.id,campaignId:camp.id,phoneNumberId:phone.id,transportType:'BROWSER_WEBRTC',participantContext:{browserNameVerified:true,recordingConsent:true}}).returning();
    const due=callbackFixtureDate.replace('10:00:00','12:25:00');
    const response=await request('/tools/schedule-callback','POST',{callAttemptId:s.sessionId,specialist:true,scheduledDatetime:due,timezone:'Asia/Kolkata',note:'Requested hardship follow-up'},{'x-vapi-secret':config.VAPI_WEBHOOK_SECRET});
    const result=await response.json();expect(response.status).toBe(200);expect(result.success).toBe(true);expect(result.message).toContain('No staff calendar');
    const cb=await db.query.callbacks.findFirst({where:(c,{eq})=>eq(c.id,result.callbackId)});
    expect(cb?.sourceType).toBe('SPECIALIST_CALLBACK');expect(cb?.assignedContactId).toBeNull();expect(cb?.callbackScheduledDatetime.toISOString()).toBe(new Date(due).toISOString());
    const job=await db.query.scheduledJobs.findFirst({where:(j,{eq})=>eq(j.callbackId,result.callbackId)});expect(job?.status).toBe('awaiting_staff');
    const inbox=await (await request('/operations/servicing-urgent?scope=all')).json();expect(inbox.find((n:any)=>n.id===cb!.id)?.unread).toBe(true);
    expect((await request(`/operations/servicing-urgent/${cb!.id}/read`,'POST')).status).toBe(200);
    const readInbox=await (await request('/operations/servicing-urgent?scope=all')).json();expect(readInbox.find((n:any)=>n.id===cb!.id)?.unread).toBe(false);
    expect((await request(`/callbacks/${result.callbackId}`,'PATCH',{humanReadableNote:'Keep requested time'})).status).toBe(200);
    const changed=await (await request('/operations/servicing-urgent?scope=all')).json();expect(changed.find((n:any)=>n.id===cb!.id)?.unread).toBe(true);
    expect((await db.query.scheduledJobs.findFirst({where:(j,{eq})=>eq(j.id,job!.id)}))?.status).toBe('awaiting_staff');
  });
  test('campaign move preserves history and supports the same account/contact in multiple campaigns',async()=>{
    const moved=await request(`/operations/accounts/${loan.id}/campaign`,'POST',{fromCampaignId:camp.id,toCampaignId:verifiedCamp.id,phoneId:phone.id});expect(moved.status).toBe(200);
    const source=await db.query.campaignMembers.findFirst({where:(m,{and,eq})=>and(eq(m.loanId,loan.id),eq(m.campaignId,camp.id))});expect(source?.status).toBe('removed');
    const rejoin=await request(`/campaigns/${camp.id}/members`,'POST',{loanId:loan.id,selectedPhoneNumberId:phone.id});expect(rejoin.status).toBe(201);
    const both=await db.query.campaignMembers.findMany({where:(m,{and,eq})=>and(eq(m.loanId,loan.id),eq(m.status,'active'))});expect(both.some(m=>m.campaignId===camp.id)).toBe(true);expect(both.some(m=>m.campaignId===verifiedCamp.id)).toBe(true);
  });
  test('completing a session never invents a borrower disposition',async()=>{
    const res=await request(`/browser/sessions/${session.id}`,'PATCH',{ended:true,transcript:[{role:'user',text:'Isolated test transcript'}],structuredDisposition:'RPC_PAYMENT_PROMISED',durationSeconds:4});expect(res.status).toBe(200);
    const saved=await db.query.conversationSessions.findFirst({where:(s,{eq})=>eq(s.id,session.id)});expect(saved?.structuredDisposition).toBeNull();expect(saved?.sessionStatus).toBe('completed');
    const again=await request(`/browser/sessions/${session.id}`,'PATCH',{ended:true,transcript:[]});expect((await again.json()).session.transcript.length).toBe(1);
  });
  test('actual Vapi bot role is preserved as assistant speech in the saved report',async()=>{
    const [record]=await db.insert(conversationSessions).values({sessionId:`BROWSER-BOT-${id}`,loanId:loan.id,campaignId:camp.id,phoneNumberId:phone.id}).returning();
    const response=await request(`/webhooks/browser/${record.sessionId}/${signBrowserSession(record.sessionId)}`,'POST',{message:{type:'end-of-call-report',call:{type:'webCall'},artifact:{messages:[{role:'system',message:'Private system context'},{role:'bot',message:'Integration fixture assistant speech'},{role:'user',message:'Integration fixture reply'}]},endedReason:'customer-ended-call',durationSeconds:3}});
    expect(response.status).toBe(200);
    const saved=await db.query.conversationSessions.findFirst({where:(s,{eq})=>eq(s.id,record.id)});
    expect(saved?.transcript).toMatchObject([{role:'assistant',text:'Integration fixture assistant speech'},{role:'user',text:'Integration fixture reply'}]);
  });
  test('browser promise is linked to its real session and stays pending without a payment confirmation',async()=>{
    const [ptpSession]=await db.insert(conversationSessions).values({sessionId:`BROWSER-PTP-${id}`,loanId:loan.id,borrowerId:borrower.id,campaignId:camp.id,phoneNumberId:phone.id,sourceProvenance:'live_browser'}).returning();
    const body={callAttemptId:ptpSession.sessionId,disposition:'RPC_PAYMENT_PROMISED',structuredOutcome:{disposition:'RPC_PAYMENT_PROMISED',rpc:true,ptpAmount:45.67,ptpDate:'2027-02-10',paymentConfirmed:true}};
    const headers={'x-vapi-secret':config.VAPI_WEBHOOK_SECRET};
    expect((await request('/tools/log-disposition','POST',body,headers)).status).toBe(200);
    expect((await request('/tools/log-disposition','POST',body,headers)).status).toBe(200);
    const commitments=await db.query.ptpCommitments.findMany({where:(p,{eq})=>eq(p.conversationSessionId,ptpSession.id)});expect(commitments.length).toBe(1);expect(commitments[0].callAttemptId).toBeNull();expect(commitments[0].status).toBe('pending');expect(commitments[0].paymentConfirmedAt).toBeNull();
    const saved=await db.query.conversationSessions.findFirst({where:(s,{eq})=>eq(s.id,ptpSession.id)});expect((saved?.structuredOutcome as any).paymentConfirmed).toBe(false);
    const outbox=await db.query.servicingOutbox.findMany({where:(o,{eq})=>eq(o.conversationSessionId,ptpSession.id)});expect(outbox.length).toBe(1);expect(outbox[0].deliveryStatus).toBe('saved_locally');
    expect((await request('/tools/log-disposition','POST',{...body,structuredOutcome:{ptpAmount:22}},headers)).status).toBe(400);
    expect((await request('/tools/log-disposition','POST',{...body,structuredOutcome:{ptpAmount:22,ptpDate:'2027-02-31'}},headers)).status).toBe(400);
    expect((await db.query.ptpCommitments.findFirst({where:(p,{eq})=>eq(p.conversationSessionId,ptpSession.id)}))?.amount).toBe('45.67');
  });
  test('callback follow-up completion updates its explicit linked callback',async()=>{
    const cb=await db.query.callbacks.findFirst({where:(c,{eq})=>eq(c.loanId,loan.id)});
    const job=await db.query.scheduledJobs.findFirst({where:(j,{eq})=>eq(j.callbackId,cb!.id)});
    expect(job).toBeDefined();
    expect((await request(`/schedules/${job!.id}`,'PATCH',{status:'completed'})).status).toBe(200);
    const saved=await db.query.callbacks.findFirst({where:(c,{eq})=>eq(c.id,cb!.id)});expect(saved?.status).toBe('completed');
  });
  test('browser dispute outcomes suppress further collection contact and create one traceable human case',async()=>{
    const [reviewSession]=await db.insert(conversationSessions).values({sessionId:`BROWSER-REVIEW-${id}`,loanId:loan.id,borrowerId:borrower.id,campaignId:camp.id,phoneNumberId:phone.id,sourceProvenance:'live_browser'}).returning();
    const body={callAttemptId:reviewSession.sessionId,disposition:'RPC_DISPUTE',structuredOutcome:{disposition:'RPC_DISPUTE',disputeRecorded:true},notes:'Isolated dispute workflow test'};
    for(let i=0;i<2;i++)expect((await request('/tools/log-disposition','POST',body,{'x-vapi-secret':config.VAPI_WEBHOOK_SECRET})).status).toBe(200);
    const saved=await db.query.loans.findFirst({where:(l,{eq})=>eq(l.id,loan.id)});expect(saved?.hasActiveDispute).toBe(true);
    const cases=await db.query.humanEscalations.findMany({where:(h,{eq})=>eq(h.loanId,loan.id)});expect(cases.filter(h=>h.notes?.includes(reviewSession.sessionId)).length).toBe(1);
    await db.update(loans).set({hasActiveDispute:false}).where(eq(loans.id,loan.id));
  });
  test('a co-borrower contact resolves that person instead of the primary identity',async()=>{
    const personResponse=await request(`/accounts/${loan.id}/borrowers`,'POST',{firstName:'Co',lastName:'IsolatedTest'});expect(personResponse.status).toBe(201);const co=await personResponse.json();
    const numberResponse=await request(`/accounts/${loan.id}/phones`,'POST',{borrowerId:co.id,phoneE164:'+15555550124',isPrimary:false,tcpaConsent:false,timezoneIana:'Asia/Kolkata'});expect(numberResponse.status).toBe(201);const number=await numberResponse.json();
    const ctx=await evaluateContact(loan.id,camp.id,number.id,'browser');expect(ctx.borrower?.id).toBe(co.id);expect(ctx.phone.isVerified).toBe(false);
  });
  test('callback reschedule, cancellation and follow-up updates keep only the explicit linked work in sync',async()=>{
    const create=await request('/callbacks','POST',{loanId:loan.id,phoneNumberId:phone.id,callbackScheduledDatetime:'2027-01-08T10:00:00+05:30',callbackTimezoneIana:'Asia/Kolkata',humanReadableNote:'Actual integration fixture callback'});
    expect(create.status).toBe(201);const {callback,job}=await create.json();
    const unrelated=await db.query.scheduledJobs.findFirst({where:(j,{eq})=>eq(j.callbackId,callback.id)});expect(unrelated?.id).toBe(job.id);
    expect((await request(`/callbacks/${callback.id}`,'PATCH',{callbackScheduledDatetime:'2027-01-09T14:30:00+05:30',callbackTimezoneIana:'Asia/Kolkata'})).status).toBe(200);
    let saved=await db.query.scheduledJobs.findFirst({where:(j,{eq})=>eq(j.id,job.id)});expect(saved?.dueAtUtc.toISOString()).toBe('2027-01-09T09:00:00.000Z');
    expect((await request(`/callbacks/${callback.id}`,'DELETE')).status).toBe(200);
    saved=await db.query.scheduledJobs.findFirst({where:(j,{eq})=>eq(j.id,job.id)});expect(saved?.status).toBe('cancelled');
    await DurableJobScheduler.processJob({...job,status:'claimed'});
    expect((await db.query.scheduledJobs.findFirst({where:(j,{eq})=>eq(j.id,job.id)}))?.status).toBe('cancelled');
    expect((await request(`/schedules/${job.id}`,'PATCH',{status:'scheduled',dueAtUtc:'2027-01-10T10:00:00+05:30',originalTimezoneIana:'Asia/Kolkata'})).status).toBe(200);
    const cb=await db.query.callbacks.findFirst({where:(c,{eq})=>eq(c.id,callback.id)});expect(cb?.status).toBe('scheduled');expect(cb?.callbackScheduledDatetime.toISOString()).toBe('2027-01-10T04:30:00.000Z');
    expect((await request(`/callbacks/${callback.id}`,'PATCH',{callbackScheduledDatetime:'not-a-date'})).status).toBe(400);
    expect((await request(`/callbacks/${callback.id}`,'PATCH',{status:'invented'})).status).toBe(400);
  });
});


test('reference origin excludes accounts and memberships from operations without deleting history',async()=>{
  await db.update(loans).set({isSeeded:true}).where(eq(loans.id,loan.id));
  try {
    const current=await (await request('/accounts')).json();
    const reference=await (await request('/accounts?scope=reference')).json();
    expect(current.some((a:any)=>a.id===loan.id)).toBe(false);
    expect(reference.find((a:any)=>a.id===loan.id)?.recordOrigin).toBe('seeded_reference');
    const members=await (await request(`/campaigns/${camp.id}/members`)).json();
    expect(members.some((m:any)=>m.loanId===loan.id)).toBe(false);
    expect((await request(`/campaigns/${camp.id}/members`,'POST',{loanId:loan.id})).status).toBe(422);
    await expect(evaluateContact(loan.id,camp.id,phone.id,'browser')).rejects.toThrow('REFERENCE_ACCOUNT');
    expect((await db.query.phoneNumbers.findFirst({where:(p,{eq})=>eq(p.id,phone.id)}))?.isVerified).toBe(true);
  } finally {
    await db.update(loans).set({isSeeded:false}).where(eq(loans.id,loan.id));
  }
});
