import {beforeAll,afterAll,test,expect} from 'bun:test';
import twilio from 'twilio';
import {db} from '../../src/db/client';
import {app} from '../../src/index';
import {config} from '../../src/config';
import {sql,eq} from 'drizzle-orm';
import {loans,borrowers,phoneNumbers,campaigns,conversationSessions,qaEscalationRecipients,humanEscalations,stateChangeLog,callbacks,scheduledJobs,servicingOutbox} from '../../src/db/schema';
import {assertDisposableTestDatabase} from '../test-cleanup';
import {candidateStaff,staffAvailable,startHumanHandoff,humanProvider,conferenceXml,getHandoff,reserveSpecialist,escalationPriority,cancelHandoff,cancelPendingHandoff,specialistAvailability,servicingClock} from '../../src/domain/escalation/HumanHandoff';
import {TelephoneDestinationPolicy} from '../../src/providers/twilio/TelephoneDestinationPolicy';
import {VapiClient} from '../../src/providers/vapi/VapiClient';
import {updateCallback} from '../../src/domain/campaigns/CallbackLifecycle';
let loan:any,borrower:any,phone:any,camp:any,staff:any,self:any,old:any;
const created:any[]=[],updates:any[]=[],sessions:any[]=[];let client:any;
const makeSession=async(transport='BROWSER_WEBRTC')=>{const [s]=await db.insert(conversationSessions).values({sessionId:`BROWSER-HANDOFF-${crypto.randomUUID()}`,loanId:loan.id,borrowerId:borrower.id,phoneNumberId:phone.id,campaignId:camp.id,sourceProvenance:'browser_account_test',transportType:transport,vapiCallId:transport==='PSTN'?'fixture-vapi-phone':null,participantContext:{browserNameVerified:true,recordingConsent:true}}).returning();sessions.push(s);return s;};
const signed=async(id:string,action:string,values:any,valid=true)=>{const params={AccountSid:config.TWILIO_ACCOUNT_SID,...values};const url=`${new URL(config.PUBLIC_BASE_URL).origin}/api/v1/webhooks/handoff/${id}/${action}`;const signature=twilio.getExpectedTwilioSignature(config.TWILIO_AUTH_TOKEN,url,params);return app.request(new Request(`http://localhost/api/v1/webhooks/handoff/${id}/${action}`,{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded','x-twilio-signature':valid?signature:'invalid'},body:new URLSearchParams(params).toString()}));};
const finish=async(id:string)=>{await db.execute(sql`UPDATE human_handoffs SET status='completed' WHERE id=${id}`);};
beforeAll(async()=>{
 assertDisposableTestDatabase();old={sid:config.TWILIO_ACCOUNT_SID,token:config.TWILIO_AUTH_TOKEN,number:config.TWILIO_VOICE_NUMBER,provider:humanProvider.client,check:TelephoneDestinationPolicy.check,getCall:VapiClient.getCall};
 config.TWILIO_ACCOUNT_SID='AC'+'1'.repeat(32);config.TWILIO_AUTH_TOKEN='isolated-handoff-signature';config.TWILIO_VOICE_NUMBER='+12025550101';
 const calls=Object.assign((sid:string)=>({fetch:async()=>({accountSid:config.TWILIO_ACCOUNT_SID,status:'in-progress'}),update:async(data:any)=>{updates.push({sid,data});return {sid};}}),{create:async(data:any)=>{created.push(data);return {sid:'CA'+String(created.length).padStart(32,'0')};}});client={calls};humanProvider.client=()=>client;
 TelephoneDestinationPolicy.check=async()=>({permitted:true,verificationRequired:true,accountType:'Trial',code:'FIXTURE_APPROVED',message:'Mocked provider check; no real call',checkedAt:new Date().toISOString()});
 VapiClient.getCall=async()=>({ok:true,data:{status:'in-progress',phoneCallProvider:'twilio',phoneCallProviderId:'CA'+'9'.repeat(32)}});
 [camp]=await db.insert(campaigns).values({name:`Handoff fixture ${crypto.randomUUID()}`,recordPurpose:'browser_test',status:'ready'}).returning();
 [loan]=await db.insert(loans).values({loanNumber:`HANDOFF-${crypto.randomUUID()}`,recordPurpose:'browser_test',dpd:12,delinquencyBucket:'1-30',pastDueAmount:'50',totalToCure:'60'}).returning();
 [borrower]=await db.insert(borrowers).values({loanId:loan.id,firstName:'Isolated',lastName:'Caller'}).returning();
 [phone]=await db.insert(phoneNumbers).values({loanId:loan.id,borrowerId:borrower.id,phoneE164:'+12025550179',timezoneIana:'Asia/Kolkata',isActive:true,isPrimary:true}).returning();
 [self]=await db.insert(qaEscalationRecipients).values({agentKey:`SELF-${crypto.randomUUID()}`,displayName:'Self must be excluded',phoneE164:phone.phoneE164,phoneMasked:'****0179',handoffEnabled:true,routingRank:0,workingDays:[0,1,2,3,4,5,6],availableStart:'00:00',availableEnd:'23:59'}).returning();
 [staff]=await db.insert(qaEscalationRecipients).values({agentKey:`STAFF-${crypto.randomUUID()}`,displayName:'Isolated Representative',phoneE164:'+12025550180',phoneMasked:'****0180',handoffEnabled:true,routingRank:1,workingDays:[0,1,2,3,4,5,6],availableStart:'00:00',availableEnd:'23:59'}).returning();
});
afterAll(async()=>{
 humanProvider.client=old.provider;TelephoneDestinationPolicy.check=old.check;VapiClient.getCall=old.getCall;config.TWILIO_ACCOUNT_SID=old.sid;config.TWILIO_AUTH_TOKEN=old.token;config.TWILIO_VOICE_NUMBER=old.number;
 for(const s of sessions){await db.execute(sql`DELETE FROM specialist_bookings WHERE conversation_session_id=${s.id}`);await db.execute(sql`DELETE FROM human_handoffs WHERE conversation_session_id=${s.id}`);}
 for(const table of [stateChangeLog,scheduledJobs,callbacks,humanEscalations,servicingOutbox,conversationSessions,phoneNumbers,borrowers] as const)await db.delete(table).where(eq((table as any).loanId,loan.id));
 await db.delete(loans).where(eq(loans.id,loan.id));await db.delete(campaigns).where(eq(campaigns.id,camp.id));for(const c of [staff,self])await db.delete(qaEscalationRecipients).where(eq(qaEscalationRecipients.id,c.id));
});
test('staff selection excludes the caller, uses configured local hours and deterministic priority',()=>{
 const at=new Date('2026-11-26T06:00:00Z');expect(candidateStaff([self,staff],phone.phoneE164,at).map(s=>s.id)).toEqual([staff.id]);expect(staffAvailable({...staff,availableStart:'09:00',availableEnd:'18:00'},new Date('2026-11-26T00:00:00Z'))).toBe(false);
 expect(staffAvailable({...staff,availableEnd:'12:00'},new Date('2026-11-26T06:25:00Z'),15)).toBe(false);expect(escalationPriority('SAFETY_ESCALATION')).toBe(1);expect(escalationPriority('DISPUTE_RESEARCH')).toBe(2);expect(escalationPriority('HARDSHIP')).toBe(3);
});
test('browser phone continuation must be explained and agreed before either number is called',async()=>{
 const s=await makeSession(),before=created.length;const result=await startHumanHandoff(s.id,'HUMAN_REQUESTED','Fixture request');expect(result.status).toBe('confirmation_required');expect(created.length).toBe(before);
});
test('staff ring is idempotent; acceptance calls the borrower once; both legs must join before connected',async()=>{
 const s=await makeSession(),before=created.length;const result=await startHumanHandoff(s.id,'HARDSHIP','Fixture hardship',undefined,true);expect(result.status).toBe('ringing');expect(created.length).toBe(before+1);expect(created.at(-1).to).toBe(staff.phoneE164);
 await startHumanHandoff(s.id,'HARDSHIP','Duplicate',undefined,true);expect(created.length).toBe(before+1);
 let row=await getHandoff(result.id!);expect((await signed(row.id,'offer',{CallSid:row.human_call_sid},false)).status).toBe(401);
 const acceptance={CallSid:row.human_call_sid,Digits:'1'};const response=await signed(row.id,'accept',acceptance);expect(response.status).toBe(200);expect(await response.text()).toContain('<Conference');expect(created.length).toBe(before+2);expect(created.at(-1).to).toBe(phone.phoneE164);
 await signed(row.id,'accept',acceptance);expect(created.length).toBe(before+2);row=await getHandoff(row.id);expect(row.status).toBe('connecting');
 const event={FriendlyName:`servicing-${row.id}`,ConferenceSid:'CF'+'a'.repeat(32),StatusCallbackEvent:'participant-join'};
 await signed(row.id,'conference-status',{...event,CallSid:row.human_call_sid});expect((await getHandoff(row.id)).status).toBe('connecting');
 await signed(row.id,'conference-status',{...event,CallSid:row.borrower_call_sid});expect((await getHandoff(row.id)).status).toBe('connected');
 await signed(row.id,'conference-status',{...event,StatusCallbackEvent:'conference-end',CallSid:row.borrower_call_sid});expect((await getHandoff(row.id)).status).toBe('completed');
});
test('decline and no answer do not dial the borrower or claim connection',async()=>{
 for(const action of ['decline','no-answer']){const s=await makeSession(),before=created.length;const result=await startHumanHandoff(s.id,'HUMAN_REQUESTED','Fixture',undefined,true);const row=await getHandoff(result.id!);await signed(row.id,action==='decline'?'accept':'staff-status',{CallSid:row.human_call_sid,...(action==='decline'?{Digits:'2'}:{CallStatus:'no-answer'})});expect(created.length).toBe(before+1);expect(['declined','unavailable']).toContain((await getHandoff(row.id)).status);}
});
test('PSTN transfers redirect the existing borrower leg only after staff acceptance',async()=>{
 const s=await makeSession('PSTN'),before=created.length;const result=await startHumanHandoff(s.id,'HUMAN_REQUESTED','Fixture PSTN');const row=await getHandoff(result.id!);expect(row.borrower_call_sid).toBe('CA'+'9'.repeat(32));await signed(row.id,'accept',{CallSid:row.human_call_sid,Digits:'1'});expect(created.length).toBe(before+1);expect(updates.some(u=>u.sid===row.borrower_call_sid&&u.data.twiml?.includes('<Conference'))).toBe(true);await finish(row.id);
});
test('a specialist slot is reserved atomically and overlapping requests cannot promise the same staff time',async()=>{
 const s=await makeSession(),other=await makeSession(),at=new Date(Date.now()+86400000);
 const a=await db.transaction(tx=>reserveSpecialist(tx,s,at));expect(a.contactId).toBe(staff.id);await expect(db.transaction(tx=>reserveSpecialist(tx,other,at))).rejects.toThrow('No servicing representative');
});
test('conference instructions require staff acceptance and exactly two phone participants',()=>{
 const staffXml=conferenceXml(crypto.randomUUID(),'staff');expect(staffXml).toContain('startConferenceOnEnter="false"');expect(staffXml).toContain('endConferenceOnExit="true"');expect(staffXml).toContain('maxParticipants="2"');
});


test('a new DNC flag or ended caller prevents acceptance from dialing the borrower',async()=>{
 for(const condition of ['dnc','ended']){
  const s=await makeSession(),before=created.length;
  const result=await startHumanHandoff(s.id,'HUMAN_REQUESTED','Fixture',undefined,true),row=await getHandoff(result.id!);
  if(condition==='dnc')await db.update(phoneNumbers).set({dnc:true}).where(eq(phoneNumbers.id,phone.id));
  else await db.update(conversationSessions).set({endedAt:new Date()}).where(eq(conversationSessions.id,s.id));
  try{await signed(row.id,'accept',{CallSid:row.human_call_sid,Digits:'1'});expect((await getHandoff(row.id)).status).toBe('cancelled');expect(created.length).toBe(before+1);}
  finally{await db.update(phoneNumbers).set({dnc:false}).where(eq(phoneNumbers.id,phone.id));}
 }
});
test('cancelling a ringing PSTN transfer ends staff dialing and preserves the original caller',async()=>{
 const s=await makeSession('PSTN'),result=await startHumanHandoff(s.id,'HUMAN_REQUESTED','Fixture'),row=await getHandoff(result.id!),before=updates.length;
 await cancelHandoff(row);
 expect(updates.slice(before).map(u=>u.sid)).toEqual([row.human_call_sid]);
 expect((await getHandoff(row.id)).status).toBe('cancelled');
});
test('staff dropping out while the borrower phone rings closes that leg without claiming connection',async()=>{
 const s=await makeSession(),result=await startHumanHandoff(s.id,'HUMAN_REQUESTED','Fixture',undefined,true);let row=await getHandoff(result.id!);
 await signed(row.id,'accept',{CallSid:row.human_call_sid,Digits:'1'});row=await getHandoff(row.id);const before=updates.length;
 await signed(row.id,'staff-status',{CallSid:row.human_call_sid,CallStatus:'completed'});
 expect((await getHandoff(row.id)).status).toBe('unavailable');expect(updates.slice(before).some(u=>u.sid===row.borrower_call_sid&&u.data.status==='completed')).toBe(true);
});
test('an uncertain provider dial is never automatically repeated',async()=>{
 const s=await makeSession();let requests=0;
 const failing={calls:{create:async()=>{requests++;throw new Error('Provider connection lost');}}};
 const result=await startHumanHandoff(s.id,'HUMAN_REQUESTED','Fixture',failing,true);
 expect(result.status).toBe('unconfirmed');
 await startHumanHandoff(s.id,'HUMAN_REQUESTED','Duplicate fixture',failing,true);
 expect(requests).toBe(1);await finish(result.id!);
});


test('ending the AI session cancels ringing staff, but preserves an accepted phone handoff',async()=>{
 const first=await makeSession(),a=await startHumanHandoff(first.id,'HUMAN_REQUESTED','Fixture',undefined,true);
 await cancelPendingHandoff(first.id);expect((await getHandoff(a.id!)).status).toBe('cancelled');
 const second=await makeSession(),b=await startHumanHandoff(second.id,'HUMAN_REQUESTED','Fixture',undefined,true);let row=await getHandoff(b.id!);
 await signed(row.id,'accept',{CallSid:row.human_call_sid,Digits:'1'});
 await cancelPendingHandoff(second.id);expect((await getHandoff(row.id)).status).toBe('connecting');
 await cancelHandoff(await getHandoff(row.id));
});


test('rescheduling and cancelling specialist callbacks release the exact reserved slot',async()=>{
 const s=await makeSession(),at=new Date(Date.now()+3*86400000);at.setUTCHours(6,0,0,0);
 const booking=await db.transaction(tx=>reserveSpecialist(tx,s,at));
 const [cb]=await db.insert(callbacks).values({loanId:loan.id,phoneNumberId:phone.id,conversationSessionId:s.id,assignedContactId:booking.contactId,sourceType:'SPECIALIST_CALLBACK',callbackRequestedAt:new Date(),callbackScheduledDatetime:at,callbackTimezoneIana:'Asia/Kolkata'}).returning();
 await db.execute(sql`UPDATE specialist_bookings SET callback_id=${cb.id} WHERE id=${booking.bookingId}`);
 const [job]=await db.insert(scheduledJobs).values({callbackId:cb.id,loanId:loan.id,campaignId:camp.id,phoneNumberId:phone.id,jobType:'SPECIALIST_CALLBACK',status:'awaiting_staff',dueAtUtc:at,originalTimezoneIana:'Asia/Kolkata'}).returning();
 const next=new Date(at.getTime()+3600000);
 await updateCallback(cb.id,{callbackScheduledDatetime:next.toISOString()},'isolated_fixture');
 let slots=await db.execute(sql`SELECT status FROM specialist_bookings WHERE callback_id=${cb.id}`);
 expect(slots.filter(x=>x.status==='reserved').length).toBe(1);expect(slots.filter(x=>x.status==='cancelled').length).toBe(1);
 expect((await db.query.scheduledJobs.findFirst({where:(j,{eq})=>eq(j.id,job.id)}))?.status).toBe('awaiting_staff');
 await updateCallback(cb.id,{status:'cancelled'},'isolated_fixture');
 slots=await db.execute(sql`SELECT status FROM specialist_bookings WHERE callback_id=${cb.id}`);expect(slots.every(x=>x.status==='cancelled')).toBe(true);
});

test('current local clock grounds tomorrow and availability returns real timestamps without dialing',async()=>{
 expect(servicingClock('Asia/Kolkata',new Date('2026-12-08T20:00:00Z')).tomorrowDate).toBe('2026-12-10');
 expect(servicingClock('America/New_York',new Date('2026-12-08T02:00:00Z')).tomorrowDate).toBe('2026-12-08');
 const s=await makeSession(),before=created.length,result=await specialistAvailability(s,{relativeDay:'tomorrow',localTime:'12:00'});
 expect(result.slots.length).toBeGreaterThan(0);expect(result.slots[0].localDate).toBe(result.clock.tomorrowDate);expect(result.slots[0].localTime).toBe('12:00');expect(Date.parse(result.slots[0].scheduledDatetime)).toBeGreaterThan(Date.now());expect(result.reserved).toBe(false);expect(created.length).toBe(before);
});
