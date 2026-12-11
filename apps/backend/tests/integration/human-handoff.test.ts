import {browserVoiceToken,browserIdentity} from '../../src/domain/escalation/BrowserVoiceBridge';
import {deferBorrowerRetry} from '../../src/domain/retry/DeferredBorrowerRetry';
import {beforeAll,afterAll,test,expect} from 'bun:test';
import twilio from 'twilio';
import {db} from '../../src/db/client';
import {app} from '../../src/index';
import {config} from '../../src/config';
import {sql,eq} from 'drizzle-orm';
import {loans,borrowers,phoneNumbers,campaigns,conversationSessions,qaEscalationRecipients,humanEscalations,stateChangeLog,callbacks,scheduledJobs,servicingOutbox} from '../../src/db/schema';
import {assertDisposableTestDatabase} from '../test-cleanup';
import {candidateStaff,staffAvailable,startHumanHandoff,humanProvider,conferenceXml,getHandoff,reserveSpecialist,escalationPriority,cancelHandoff,cancelPendingHandoff,specialistAvailability,servicingClock,staffBriefing} from '../../src/domain/escalation/HumanHandoff';
import {TelephoneDestinationPolicy} from '../../src/providers/twilio/TelephoneDestinationPolicy';
import {VapiClient} from '../../src/providers/vapi/VapiClient';
import {updateCallback} from '../../src/domain/campaigns/CallbackLifecycle';
let loan:any,borrower:any,phone:any,camp:any,staff:any,self:any,old:any;const extraStaff:any[]=[];
const created:any[]=[],updates:any[]=[],sessions:any[]=[],announcements:any[]=[];let client:any;
const makeSession=async(transport='BROWSER_WEBRTC')=>{const [s]=await db.insert(conversationSessions).values({sessionId:`BROWSER-HANDOFF-${crypto.randomUUID()}`,loanId:loan.id,borrowerId:borrower.id,phoneNumberId:phone.id,campaignId:camp.id,sourceProvenance:'browser_account_test',transportType:transport,vapiCallId:transport==='PSTN'?'fixture-vapi-phone':null,participantContext:{browserNameVerified:true,recordingConsent:true,browserAudioReadyAt:new Date().toISOString()}}).returning();sessions.push(s);return s;};
const signed=async(id:string,action:string,values:any,valid=true)=>{const params={AccountSid:config.TWILIO_ACCOUNT_SID,...values};const url=`${new URL(config.PUBLIC_BASE_URL).origin}/api/v1/webhooks/handoff/${id}/${action}`;const signature=twilio.getExpectedTwilioSignature(config.TWILIO_AUTH_TOKEN,url,params);return app.request(new Request(`http://localhost/api/v1/webhooks/handoff/${id}/${action}`,{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded','x-twilio-signature':valid?signature:'invalid'},body:new URLSearchParams(params).toString()}));};
const finish=async(id:string)=>{await db.execute(sql`UPDATE human_handoffs SET status='completed' WHERE id=${id}`);};
beforeAll(async()=>{
 assertDisposableTestDatabase();old={browserKey:process.env.TWILIO_BROWSER_API_KEY,browserSecret:process.env.TWILIO_BROWSER_API_SECRET,sid:config.TWILIO_ACCOUNT_SID,token:config.TWILIO_AUTH_TOKEN,number:config.TWILIO_VOICE_NUMBER,provider:humanProvider.client,check:TelephoneDestinationPolicy.check,getCall:VapiClient.getCall};
 process.env.TWILIO_BROWSER_API_KEY='SK'+'1'.repeat(32);process.env.TWILIO_BROWSER_API_SECRET='isolated-fixture-key-secret';
 config.TWILIO_ACCOUNT_SID='AC'+'1'.repeat(32);config.TWILIO_AUTH_TOKEN='isolated-handoff-signature';config.TWILIO_VOICE_NUMBER='+12025550101';
 const calls=Object.assign((sid:string)=>({fetch:async()=>({accountSid:config.TWILIO_ACCOUNT_SID,status:'in-progress'}),update:async(data:any)=>{updates.push({sid,data});return {sid};}}),{create:async(data:any)=>{created.push(data);return {sid:'CA'+String(created.length).padStart(32,'0')};}});client={calls,conferences:(sid:string)=>({update:async(data:any)=>{announcements.push({sid,...data});return {sid};}})};humanProvider.client=()=>client;
 TelephoneDestinationPolicy.check=async()=>({permitted:true,verificationRequired:true,accountType:'Trial',code:'FIXTURE_APPROVED',message:'Mocked provider check; no real call',checkedAt:new Date().toISOString()});
 VapiClient.getCall=async()=>({ok:true,data:{status:'in-progress',phoneCallProvider:'twilio',phoneCallProviderId:'CA'+'9'.repeat(32)}});
 [camp]=await db.insert(campaigns).values({name:`Handoff fixture ${crypto.randomUUID()}`,recordPurpose:'browser_test',status:'ready'}).returning();
 [loan]=await db.insert(loans).values({loanNumber:`HANDOFF-${crypto.randomUUID()}`,recordPurpose:'browser_test',dpd:12,delinquencyBucket:'1-30',pastDueAmount:'50',totalToCure:'60'}).returning();
 [borrower]=await db.insert(borrowers).values({loanId:loan.id,firstName:'Isolated',lastName:'Caller'}).returning();
 [phone]=await db.insert(phoneNumbers).values({loanId:loan.id,borrowerId:borrower.id,phoneE164:'+12025550179',timezoneIana:'Asia/Kolkata',isActive:true,isPrimary:true}).returning();
 [self]=await db.insert(qaEscalationRecipients).values({agentKey:`SELF-${crypto.randomUUID()}`,displayName:'Browser person with matching account number',phoneE164:phone.phoneE164,phoneMasked:'****0179',handoffEnabled:false,routingRank:0,workingDays:[0,1,2,3,4,5,6],availableStart:'00:00',availableEnd:'23:59'}).returning();
 [staff]=await db.insert(qaEscalationRecipients).values({agentKey:`STAFF-${crypto.randomUUID()}`,displayName:'Isolated Representative',phoneE164:'+12025550180',phoneMasked:'****0180',handoffEnabled:true,routingRank:1,workingDays:[0,1,2,3,4,5,6],availableStart:'00:00',availableEnd:'23:59'}).returning();
});
afterAll(async()=>{
 if(old.browserKey===undefined)delete process.env.TWILIO_BROWSER_API_KEY;else process.env.TWILIO_BROWSER_API_KEY=old.browserKey;if(old.browserSecret===undefined)delete process.env.TWILIO_BROWSER_API_SECRET;else process.env.TWILIO_BROWSER_API_SECRET=old.browserSecret;humanProvider.client=old.provider;TelephoneDestinationPolicy.check=old.check;VapiClient.getCall=old.getCall;config.TWILIO_ACCOUNT_SID=old.sid;config.TWILIO_AUTH_TOKEN=old.token;config.TWILIO_VOICE_NUMBER=old.number;
 for(const s of sessions){await db.execute(sql`DELETE FROM specialist_bookings WHERE conversation_session_id=${s.id}`);await db.execute(sql`DELETE FROM human_handoffs WHERE conversation_session_id=${s.id}`);}
 for(const table of [stateChangeLog,scheduledJobs,callbacks,humanEscalations,servicingOutbox,conversationSessions,phoneNumbers,borrowers] as const)await db.delete(table).where(eq((table as any).loanId,loan.id));
 await db.delete(loans).where(eq(loans.id,loan.id));await db.delete(campaigns).where(eq(campaigns.id,camp.id));for(const c of [staff,self,...extraStaff])await db.delete(qaEscalationRecipients).where(eq(qaEscalationRecipients.id,c.id));
});
test('staff selection excludes the caller, does not invent staff schedules and deterministic priority',()=>{
 const at=new Date('2026-11-26T06:00:00Z');expect(candidateStaff([self,staff],phone.phoneE164,at).map(s=>s.id)).toEqual([staff.id]);expect(staffAvailable({...staff,availableStart:'09:00',availableEnd:'18:00'},new Date('2026-11-26T00:00:00Z'))).toBe(true);
 expect(staffAvailable({...staff,availableEnd:'12:00'},new Date('2026-11-26T06:25:00Z'),15)).toBe(true);expect(escalationPriority('SAFETY_ESCALATION')).toBe(1);expect(escalationPriority('DISPUTE_RESEARCH')).toBe(2);expect(escalationPriority('HARDSHIP')).toBe(3);
});
test('browser audio must be registered before a staff number is called',async()=>{
 const s=await makeSession(),before=created.length;await db.update(conversationSessions).set({participantContext:{browserNameVerified:true,recordingConsent:true}}).where(eq(conversationSessions.id,s.id));
 const result=await startHumanHandoff(s.id,'HUMAN_REQUESTED','Fixture');expect(result.code).toBe('BROWSER_AUDIO_NOT_READY');expect(created.length).toBe(before);
});

test('private staff briefing is short, XML-safe and does not repeat arbitrary model notes',()=>{
 const response=new twilio.twiml.VoiceResponse();response.say(staffBriefing('Caller <Hangup/> & Family','HUMAN_REQUESTED: raw account details must not be read'));
 const xml=response.toString();expect(xml).toContain('&lt;Hangup/&gt;');expect(xml).not.toContain('<Hangup/>');expect(xml).not.toContain('raw account details');
 expect(staffBriefing('','HUMAN_REQUESTED')).toContain('the borrower');expect(staffBriefing('Caller','DISPUTE_RESEARCH')).toContain('account dispute');
});

test('staff ring is idempotent; acceptance calls the borrower once; both legs must join before connected',async()=>{
 const s=await makeSession(),before=created.length;const result=await startHumanHandoff(s.id,'HARDSHIP','Fixture hardship',undefined,true);expect(result.status).toBe('ringing');expect(created.length).toBe(before+1);expect(created.at(-1).to).toBe(staff.phoneE164);
 await startHumanHandoff(s.id,'HARDSHIP','Duplicate',undefined,true);expect(created.length).toBe(before+1);
 let row=await getHandoff(result.id!);expect((await signed(row.id,'offer',{CallSid:row.human_call_sid},false)).status).toBe(401);
 const offer=await signed(row.id,'offer',{CallSid:row.human_call_sid});const briefing=await offer.text();
 expect(briefing).toContain('Isolated Caller');expect(briefing).toContain('help with payment difficulties');expect(briefing).toContain('Press 1 to accept');expect(briefing).not.toContain('<Conference');expect(created.length).toBe(before+1);
 const acceptance={CallSid:row.human_call_sid,Digits:'1'};const response=await signed(row.id,'accept',acceptance);expect(response.status).toBe(200);expect(await response.text()).toContain('<Conference');expect(created.length).toBe(before+2);expect(created.at(-1).to.startsWith('client:servicing_')).toBe(true);
 await signed(row.id,'accept',acceptance);expect(created.length).toBe(before+2);row=await getHandoff(row.id);expect(row.status).toBe('connecting');
 const event={FriendlyName:`servicing-${row.id}`,ConferenceSid:'CF'+'a'.repeat(32),StatusCallbackEvent:'participant-join'};
 await signed(row.id,'conference-status',{...event,CallSid:row.human_call_sid});expect((await getHandoff(row.id)).status).toBe('connecting');
 await signed(row.id,'conference-status',{...event,CallSid:row.borrower_call_sid});expect((await getHandoff(row.id)).status).toBe('connected');
 const announced=announcements.length;expect(announcements.at(-1).announceUrl).toContain('connected-announcement');
 await signed(row.id,'conference-status',{...event,CallSid:row.borrower_call_sid});expect(announcements.length).toBe(announced);
 const joinedMessage=await signed(row.id,'connected-announcement',{});expect(await joinedMessage.text()).toContain('automated assistant has left');
 await signed(row.id,'borrower-status',{CallSid:row.borrower_call_sid,CallStatus:'completed'});expect((await getHandoff(row.id)).status).toBe('connected');
 await signed(row.id,'conference-status',{...event,StatusCallbackEvent:'conference-end',CallSid:row.borrower_call_sid});expect((await getHandoff(row.id)).status).toBe('completed');
 await signed(row.id,'borrower-status',{CallSid:row.borrower_call_sid,CallStatus:'completed'});await signed(row.id,'conference-status',{...event,StatusCallbackEvent:'participant-leave',CallSid:row.human_call_sid});expect((await getHandoff(row.id)).status).toBe('completed');expect((await getHandoff(row.id)).failure_reason).toBeNull();
 await db.execute(sql`UPDATE human_handoffs SET status='connecting' WHERE id=${row.id}`);await signed(row.id,'borrower-status',{CallSid:row.borrower_call_sid,CallStatus:'completed'});expect((await getHandoff(row.id)).status).toBe('completed');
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
 await cancelPendingHandoff(first.id);expect((await getHandoff(a.id!)).status).toBe('cancelled');expect((await getHandoff(a.id!)).failure_reason).toBe('Assistant session ended before the representative accepted');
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
 // Keep this availability probe clear of reservations made by earlier fixtures.
 const s=await makeSession(),before=created.length,result=await specialistAvailability(s,{relativeDay:'tomorrow',localTime:'12:00'},new Date(Date.now()+3*86400000));
 expect(result.slots.length).toBeGreaterThan(0);expect(result.slots[0].localDate).toBe(result.clock.tomorrowDate);expect(result.slots[0].localTime).toBe('12:00');expect(Date.parse(result.slots[0].scheduledDatetime)).toBeGreaterThan(Date.now());expect(result.reserved).toBe(false);expect(created.length).toBe(before);
});

test('new browser sessions require an explicit audio choice before ringing staff',async()=>{
 const s=await makeSession(),before=created.length;
 await db.update(conversationSessions).set({participantContext:{...s.participantContext,requireHumanAudioChoice:true}}).where(eq(conversationSessions.id,s.id));
 const result=await startHumanHandoff(s.id,'HUMAN_REQUESTED','Choice fixture');
 expect(result.code).toBe('TRANSFER_AUDIO_CHOICE_REQUIRED');expect(created.length).toBe(before);
 const unconfirmed=await startHumanHandoff(s.id,'HUMAN_REQUESTED','Choice fixture',undefined,false,{audioMode:'phone',confirmed:false});
 expect(unconfirmed.code).toBe('TRANSFER_AUDIO_CHOICE_REQUIRED');expect(created.length).toBe(before);
 const confirmed=await startHumanHandoff(s.id,'HUMAN_REQUESTED','Choice fixture',undefined,false,{audioMode:'browser',confirmed:true});
 expect(confirmed.status).toBe('ringing');expect(created.length).toBe(before+1);await finish(confirmed.id!);
 const saved=await db.query.conversationSessions.findFirst({where:(v,{eq})=>eq(v.id,s.id)});
 expect(saved?.participantContext?.humanAudioChoiceSource).toBe('borrower_voice');
});

test('requested callback at 12:25 is preserved without inventing a staff timetable or next slot',async()=>{
 const s=await makeSession(),before=created.length;
 const result=await specialistAvailability(s,{relativeDay:'today',localTime:'12:25'},new Date('2026-12-11T06:52:00Z'));
 expect(result.slots[0].scheduledDatetime).toBe('2026-12-11T06:55:00.000Z');
 expect(result.slots[0].localTime).toBe('12:25');expect(result.availabilityConfirmed).toBe(false);
 expect(result.reserved).toBe(false);expect(created.length).toBe(before);
});

test('busy and unanswered representatives advance once in editable priority order, then stop when exhausted',async()=>{
 for(const [rank,number] of [[2,'+12025550181'],[3,'+12025550182']] as const){const [r]=await db.insert(qaEscalationRecipients).values({agentKey:crypto.randomUUID(),displayName:`Queue representative ${rank}`,phoneE164:number,phoneMasked:'fixture',handoffEnabled:true,routingRank:rank}).returning();extraStaff.push(r);}
 const session=await makeSession(),before=created.length,result=await startHumanHandoff(session.id,'HUMAN_REQUESTED','Queue fixture',undefined,true);let row=await getHandoff(result.id!);const firstSid=row.human_call_sid;
 await signed(row.id,'staff-status',{CallSid:firstSid,CallStatus:'no-answer'});row=await getHandoff(row.id);expect(row.contact_id).toBe(extraStaff[0].id);expect(created.length).toBe(before+2);
 await signed(row.id,'staff-status',{CallSid:firstSid,CallStatus:'no-answer'});expect(created.length).toBe(before+2);
 await signed(row.id,'staff-status',{CallSid:row.human_call_sid,CallStatus:'busy'});row=await getHandoff(row.id);expect(row.contact_id).toBe(extraStaff[1].id);expect(created.length).toBe(before+3);
 await signed(row.id,'staff-status',{CallSid:row.human_call_sid,CallStatus:'no-answer'});expect((await getHandoff(row.id)).status).toBe('unavailable');expect(created.length).toBe(before+3);await finish(row.id);
});

test('browser routes to matching account phone, while telephone calls exclude that same representative',async()=>{
 await db.update(qaEscalationRecipients).set({handoffEnabled:true}).where(eq(qaEscalationRecipients.id,self.id));
 try{const browser=await makeSession(),result=await startHumanHandoff(browser.id,'HUMAN_REQUESTED','Different people on browser and phone');let row=await getHandoff(result.id!);expect(row.contact_id).toBe(self.id);expect(created.at(-1).to).toBe(phone.phoneE164);
 await signed(row.id,'accept',{CallSid:row.human_call_sid,Digits:'1'});expect(created.at(-1).to.startsWith('client:')).toBe(true);await cancelHandoff(await getHandoff(row.id));
 const telephone=await makeSession('PSTN'),pstn=await startHumanHandoff(telephone.id,'HUMAN_REQUESTED','Phone exclusion');row=await getHandoff(pstn.id!);expect(row.contact_id).not.toBe(self.id);await cancelHandoff(row);
 }finally{await db.update(qaEscalationRecipients).set({handoffEnabled:false}).where(eq(qaEscalationRecipients.id,self.id));}
});

test('browser token is scoped to this session and grants incoming audio only',()=>{
 const id=crypto.randomUUID(),token=browserVoiceToken(id),payload=JSON.parse(Buffer.from(token.split('.')[1],'base64url').toString());
 expect(payload.grants.identity).toBe(browserIdentity(id));expect(payload.grants.voice.incoming.allow).toBe(true);expect(payload.grants.voice.outgoing).toBeUndefined();expect(payload.exp-payload.iat).toBe(3600);
});

const chooseAudio=(id:string,audioMode:string)=>app.request(new Request(`http://localhost/api/v1/handoffs/sessions/${id}/audio-mode`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({audioMode})}));
const phoneReady=(id:string)=>app.request(new Request(`http://localhost/api/v1/handoffs/${id}/phone-ready`,{method:'POST',headers:{'Content-Type':'application/json'},body:'{}'}));
test('UI phone choice needs no browser key, excludes the borrower number, waits for helper acceptance and AI release, and never redials',async()=>{
 const s=await makeSession(),before=created.length,key=process.env.TWILIO_BROWSER_API_KEY,secret=process.env.TWILIO_BROWSER_API_SECRET;
 await db.update(qaEscalationRecipients).set({handoffEnabled:true}).where(eq(qaEscalationRecipients.id,self.id));
 try{
  delete process.env.TWILIO_BROWSER_API_KEY;delete process.env.TWILIO_BROWSER_API_SECRET;
  expect((await chooseAudio(s.id,'phone')).status).toBe(200);
  const result=await startHumanHandoff(s.id,'HUMAN_REQUESTED','Phone continuation'),row=await getHandoff(result.id!);
  expect(row.contact_id).not.toBe(self.id);expect(created.length).toBe(before+1);
  expect((await chooseAudio(s.id,'browser')).status).toBe(409);
  await phoneReady(row.id);expect(created.length).toBe(before+1);
  await signed(row.id,'accept',{CallSid:row.human_call_sid,Digits:'1'});expect((await getHandoff(row.id)).status).toBe('accepted');expect(created.length).toBe(before+1);
  // Simulates the UI awaiting Vapi stop before acknowledging phone-ready.
  await db.update(conversationSessions).set({endedAt:new Date()}).where(eq(conversationSessions.id,s.id));
  const concurrent=await Promise.all([phoneReady(row.id),phoneReady(row.id)]);expect(concurrent.every(r=>r.status===200)).toBe(true);expect(created.length).toBe(before+2);expect(created.at(-1).to).toBe(phone.phoneE164);
  await phoneReady(row.id);await signed(row.id,'accept',{CallSid:row.human_call_sid,Digits:'1'});expect(created.length).toBe(before+2);
  await cancelHandoff(await getHandoff(row.id));
 }finally{process.env.TWILIO_BROWSER_API_KEY=key;process.env.TWILIO_BROWSER_API_SECRET=secret;await db.update(qaEscalationRecipients).set({handoffEnabled:false}).where(eq(qaEscalationRecipients.id,self.id));}
});
test('phone continuation refuses an unapproved borrower destination before ringing any helper',async()=>{
 const s=await makeSession(),before=created.length,check=TelephoneDestinationPolicy.check;
 await chooseAudio(s.id,'phone');TelephoneDestinationPolicy.check=async number=>({...await check(number),permitted:number!==phone.phoneE164});
 try{const result=await startHumanHandoff(s.id,'HUMAN_REQUESTED','Blocked phone');expect(result.code).toBe('BORROWER_DESTINATION_NOT_APPROVED');expect(created.length).toBe(before);}
 finally{TelephoneDestinationPolicy.check=check;}
});
test('audio mode rejects invalid/PSTN changes and browser mode never authorizes a borrower phone call',async()=>{
 const browser=await makeSession(),pstn=await makeSession('PSTN');expect((await chooseAudio(browser.id,'invented')).status).toBe(422);expect((await chooseAudio(pstn.id,'phone')).status).toBe(409);
 const result=await startHumanHandoff(browser.id,'HUMAN_REQUESTED','Browser fixture');const before=created.length;
 expect((await phoneReady(result.id!)).status).toBe(409);expect(created.length).toBe(before);await cancelHandoff(await getHandoff(result.id!));
});
test('switching back to browser clears stale audio readiness before any helper can be rung',async()=>{
 const s=await makeSession(),before=created.length;await chooseAudio(s.id,'phone');await chooseAudio(s.id,'browser');
 const result=await startHumanHandoff(s.id,'HUMAN_REQUESTED','Fresh browser required');expect(result.code).toBe('BROWSER_AUDIO_NOT_READY');expect(created.length).toBe(before);
});
test('borrower phone callbacks are signed and bound to the actual leg; no-answer closes the waiting helper',async()=>{
 const s=await makeSession();await chooseAudio(s.id,'phone');const result=await startHumanHandoff(s.id,'HUMAN_REQUESTED','Phone callback evidence');let row=await getHandoff(result.id!);
 await signed(row.id,'accept',{CallSid:row.human_call_sid,Digits:'1'});await phoneReady(row.id);row=await getHandoff(row.id);
 expect((await signed(row.id,'borrower-connect',{CallSid:row.borrower_call_sid},false)).status).toBe(401);
 expect((await signed(row.id,'borrower-connect',{CallSid:'CA'+'e'.repeat(32)})).status).toBe(403);
 expect(await (await signed(row.id,'borrower-connect',{CallSid:row.borrower_call_sid})).text()).toContain('<Conference');
 await signed(row.id,'borrower-status',{CallSid:row.borrower_call_sid,CallStatus:'no-answer'});expect((await getHandoff(row.id)).status).toBe('failed');expect(updates.some(u=>u.sid===row.human_call_sid&&u.data.status==='completed')).toBe(true);
});
test('a new borrower suppression after staff acceptance blocks phone continuation',async()=>{
 const s=await makeSession();await chooseAudio(s.id,'phone');const result=await startHumanHandoff(s.id,'HUMAN_REQUESTED','Recheck suppression');let row=await getHandoff(result.id!);
 await signed(row.id,'accept',{CallSid:row.human_call_sid,Digits:'1'});const before=created.length;await db.update(phoneNumbers).set({dnc:true}).where(eq(phoneNumbers.id,phone.id));
 try{expect((await phoneReady(row.id)).status).toBe(409);expect(created.length).toBe(before);expect((await getHandoff(row.id)).status).toBe('cancelled');}
 finally{await db.update(phoneNumbers).set({dnc:false}).where(eq(phoneNumbers.id,phone.id));}
});

test('conversation history remains ongoing for the human leg after the AI transport ends',async()=>{
 const s=await makeSession(),result=await startHumanHandoff(s.id,'HUMAN_REQUESTED','UI journey fixture');let row=await getHandoff(result.id!);
 await signed(row.id,'accept',{CallSid:row.human_call_sid,Digits:'1'});row=await getHandoff(row.id);
 const event={FriendlyName:`servicing-${row.id}`,ConferenceSid:'CF'+'b'.repeat(32),StatusCallbackEvent:'participant-join'};
 await signed(row.id,'conference-status',{...event,CallSid:row.human_call_sid});await signed(row.id,'conference-status',{...event,CallSid:row.borrower_call_sid});
 await db.update(conversationSessions).set({sessionStatus:'completed',endedAt:new Date()}).where(eq(conversationSessions.id,s.id));
 let rows=await (await app.request('http://localhost/api/v1/conversations?scope=browser_test')).json() as any[];
 expect(rows.find(r=>r.id===s.id).sessionStatus).toBe('human_connected');expect(rows.find(r=>r.id===s.id).aiSessionStatus).toBe('completed');
 const summary=await (await app.request('http://localhost/api/v1/operations/summary?scope=browser_test')).json() as any;expect(summary.activeConversations).toBeGreaterThanOrEqual(1);
 await signed(row.id,'conference-status',{...event,StatusCallbackEvent:'conference-end',CallSid:row.borrower_call_sid});
 rows=await (await app.request('http://localhost/api/v1/conversations?scope=browser_test')).json() as any[];expect(rows.find(r=>r.id===s.id).sessionStatus).toBe('completed');
});


test('three unspecified deferrals replace old retry plans, deduplicate replay, and create urgent review without clearing flags',async()=>{
 await db.update(phoneNumbers).set({isVerified:true}).where(eq(phoneNumbers.id,phone.id));
 try{
  const a=await makeSession(),b=await makeSession(),c=await makeSession();
  const first=await deferBorrowerRetry(a.id,'Busy without time',new Date('2026-12-08T08:30:00Z'));
  expect(first.stage).toBe('weekday_retry');expect((await deferBorrowerRetry(a.id,'Duplicate')).count).toBe(1);
  const second=await deferBorrowerRetry(b.id,'Still busy',new Date('2026-12-09T03:30:00Z'));expect(second.stage).toBe('weekend_retry');
  expect((await db.query.callbacks.findFirst({where:(x,{eq})=>eq(x.id,first.callbackId)}))?.status).toBe('cancelled');
  const final=await deferBorrowerRetry(c.id,'Still no time',new Date('2026-12-12T05:30:00Z'));expect(final.stage).toBe('human_review');
  const review=await db.query.humanEscalations.findFirst({where:(h,{and,eq})=>and(eq(h.loanId,loan.id),eq(h.reason,'RETRY_EXHAUSTED'))});expect(review).toBeDefined();
  const inbox=await(await app.request('http://localhost/api/v1/operations/servicing-urgent?scope=all')).json() as any[];expect(inbox.find(n=>n.id===review!.id)?.unread).toBe(true);
  await app.request(`http://localhost/api/v1/operations/servicing-urgent/${review!.id}/read`,{method:'POST'});
  expect((await db.query.humanEscalations.findFirst({where:(h,{eq})=>eq(h.id,review!.id)}))?.status).toBe('pending');
 }finally{await db.update(phoneNumbers).set({isVerified:false}).where(eq(phoneNumbers.id,phone.id));}
});

test('private briefing includes only the controlled reported hardship subtype',()=>{const text=staffBriefing('Hetvi Purohit','HARDSHIP','Borrower lost her job. private account 99999');expect(text).toContain('Hetvi Purohit');expect(text).toContain('reported job loss');expect(text).not.toContain('99999');expect(text).toContain('Press 1');});
