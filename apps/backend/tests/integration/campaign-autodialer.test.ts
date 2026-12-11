import {evaluateContact} from '../../src/domain/eligibility/EvaluationService';
import {beforeAll,beforeEach,afterAll,expect,test} from 'bun:test';
import {app} from '../../src/index';
import {db} from '../../src/db/client';
import {config} from '../../src/config';
import {campaigns,campaignMembers,loans,borrowers,phoneNumbers,qaEscalationRecipients,callAttempts,conversationSessions,providerWebhookEvents,stateChangeLog,operationalSettings,callbacks,scheduledJobs,servicingOutbox} from '../../src/db/schema';
import {eq,inArray} from 'drizzle-orm';
import {assertDisposableTestDatabase,cleanupTestLoans} from '../test-cleanup';
import {CampaignDialer,campaignProvider,dialerCapacity,rankCampaignContacts,startAutomaticCampaign} from '../../src/jobs/CampaignDialer';
import {OperationalSettingsService} from '../../src/domain/settings/OperationalSettingsService';
import {TelephoneDestinationPolicy} from '../../src/providers/twilio/TelephoneDestinationPolicy';
import {VapiClient} from '../../src/providers/vapi/VapiClient';
import {authorizedTelephoneContact} from '../../src/domain/accounts/AuthorizedTelephone';
import {campaignQueueOrder} from '../../src/domain/campaigns/QueueOrder';
let old:any,camp:any,loan:any,phone:any,recipient:any,controls:any,created:any[]=[],reject=false,fail:any=null,beforeProviderRead:(()=>Promise<void>)|null=null;
const request=(url:string,method='POST',body:any={})=>app.request(new Request(`http://localhost/api/v1${url}`,{method,headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}));
beforeAll(async()=>{
 assertDisposableTestDatabase();
 old={persistedSettings:await db.query.operationalSettings.findFirst(),settings:OperationalSettingsService.getSettings,check:TelephoneDestinationPolicy.check,assistant:VapiClient.getAssistant,create:campaignProvider.create,ceiling:config.CAMPAIGN_AUTODISPATCH_ENABLED,max:config.DIALER_MAX_CONCURRENT_CALLS,interval:config.DIALER_MIN_INTERVAL_SECONDS,number:config.TWILIO_VOICE_NUMBER,sid:config.TWILIO_ACCOUNT_SID,token:config.TWILIO_AUTH_TOKEN,production:config.PRODUCTION_CALLS_ENABLED,phoneId:config.VAPI_PHONE_NUMBER_ID};
 config.CAMPAIGN_AUTODISPATCH_ENABLED=true;config.DIALER_MIN_INTERVAL_SECONDS=15;config.TWILIO_VOICE_NUMBER='+12025550100';config.TWILIO_ACCOUNT_SID='fixture';config.TWILIO_AUTH_TOKEN='fixture';config.VAPI_PHONE_NUMBER_ID='';config.PRODUCTION_CALLS_ENABLED=false;
 OperationalSettingsService.getSettings=async()=>controls;
 TelephoneDestinationPolicy.check=async()=>({permitted:!reject,code:reject?'TWILIO_DESTINATION_NOT_VERIFIED':'VERIFIED',message:'Isolated provider stub',verificationRequired:true,accountType:'Trial',checkedAt:new Date().toISOString()});
 VapiClient.getAssistant=async()=>{if(beforeProviderRead)await beforeProviderRead();return {ok:true,data:{id:config.VAPI_ASSISTANT_ID,model:{provider:'openai',model:'gpt-4.1',messages:[{role:'system',content:'Canonical privacy and servicing rules.'}]}}};};
 campaignProvider.create=async payload=>{created.push(payload);if(fail)throw fail;return {id:`fixture-call-${crypto.randomUUID()}`,status:'queued'};};
 [camp]=await db.insert(campaigns).values({name:`AUTODIAL-${crypto.randomUUID()}`,status:'running',recordPurpose:'browser_test',maxAttempts:3}).returning();
 [recipient]=await db.insert(qaEscalationRecipients).values({agentKey:`AUTO-${crypto.randomUUID()}`,displayName:'Confirmed Team Participant',phoneE164:'+12025550193',phoneMasked:'****0193',isActive:true}).returning();
 [loan]=await db.insert(loans).values({loanNumber:`AUTO-${crypto.randomUUID()}`,recordPurpose:'browser_test',scenarioType:`browser_team:${recipient.id}`,dpd:12,delinquencyBucket:'1-30',pastDueAmount:'100',totalToCure:'110'}).returning();
 const [borrower]=await db.insert(borrowers).values({loanId:loan.id,firstName:'Confirmed',lastName:'Participant'}).returning();
 const offset=12-new Date().getUTCHours();const zone=offset===0?'Etc/GMT':`Etc/GMT${offset>0?'-':'+'}${Math.abs(offset)}`;
 [phone]=await db.insert(phoneNumbers).values({loanId:loan.id,borrowerId:borrower.id,phoneE164:recipient.phoneE164,isPrimary:true,isActive:true,isVerified:true,timezoneIana:zone,lineType:'mobile',tcpaConsent:false,isHygieneVerified:false}).returning();
 await db.insert(campaignMembers).values({campaignId:camp.id,loanId:loan.id,selectedPhoneNumberId:phone.id});
});
beforeEach(async()=>{
 created=[];reject=false;fail=null;beforeProviderRead=null;CampaignDialer.busy=false;
 controls={voiceMode:'OUTBOUND_CALLS',smsEnabled:false,campaignAutodispatchEnabled:true,effective:{outboundCalls:true,campaignAutodispatch:true,browserTesting:false,sms:false}};
 await db.delete(providerWebhookEvents).where(inArray(providerWebhookEvents.associatedAttemptId,(await db.query.callAttempts.findMany({where:(a,{eq})=>eq(a.loanId,loan.id)})).map(a=>a.id)));
 await db.delete(servicingOutbox).where(eq(servicingOutbox.loanId,loan.id));
 await db.delete(scheduledJobs).where(eq(scheduledJobs.loanId,loan.id));
 await db.delete(callbacks).where(eq(callbacks.loanId,loan.id));
 await db.delete(conversationSessions).where(eq(conversationSessions.loanId,loan.id));
 await db.delete(callAttempts).where(eq(callAttempts.loanId,loan.id));
 await db.update(campaigns).set({status:'running'}).where(eq(campaigns.id,camp.id));
 await db.update(campaignMembers).set({status:'active',nextContactAt:null,lastContactAt:null}).where(eq(campaignMembers.campaignId,camp.id));
 await db.update(loans).set({contactAttemptCount:0}).where(eq(loans.id,loan.id));
 await db.update(phoneNumbers).set({dnc:false,isVerified:true,isActive:true}).where(eq(phoneNumbers.id,phone.id));
 const attempts=await db.query.callAttempts.findMany();config.DIALER_MAX_CONCURRENT_CALLS=dialerCapacity(attempts).active+1;
});
afterAll(async()=>{
 await db.delete(stateChangeLog).where(eq(stateChangeLog.fieldName,`campaign_queue_order:${camp.id}`));
 OperationalSettingsService.getSettings=old.settings;TelephoneDestinationPolicy.check=old.check;VapiClient.getAssistant=old.assistant;campaignProvider.create=old.create;
 config.CAMPAIGN_AUTODISPATCH_ENABLED=old.ceiling;config.DIALER_MAX_CONCURRENT_CALLS=old.max;config.DIALER_MIN_INTERVAL_SECONDS=old.interval;config.TWILIO_VOICE_NUMBER=old.number;config.TWILIO_ACCOUNT_SID=old.sid;config.TWILIO_AUTH_TOKEN=old.token;config.PRODUCTION_CALLS_ENABLED=old.production;config.VAPI_PHONE_NUMBER_ID=old.phoneId;
 await cleanupTestLoans([loan.id],[camp.id]);await db.delete(qaEscalationRecipients).where(eq(qaEscalationRecipients.id,recipient.id));
 const logs=await db.query.stateChangeLog.findMany({where:(s,{eq})=>eq(s.fieldName,'campaign_automatic_calling_started')});
 for(const log of logs)if((log.newValue as any)?.campaignId===camp.id)await db.delete(stateChangeLog).where(eq(stateChangeLog.id,log.id));
 if(old.persistedSettings)await db.update(operationalSettings).set(old.persistedSettings).where(eq(operationalSettings.id,old.persistedSettings.id));
});

test('queue order API persists membership order and rejects incomplete or duplicate lists without calling',async()=>{
 const members=await db.query.campaignMembers.findMany({where:(m,{eq})=>eq(m.campaignId,camp.id)}),ids=members.map(m=>m.id);
 expect((await request(`/operations/campaigns/${camp.id}/queue-order`,'POST',{memberIds:[]})).status).toBe(409);
 expect((await request(`/operations/campaigns/${camp.id}/queue-order`,'POST',{memberIds:[ids[0],ids[0]]})).status).toBe(409);
 expect((await request(`/operations/campaigns/${camp.id}/queue-order`,'POST',{memberIds:ids})).status).toBe(200);
 expect(await campaignQueueOrder(camp.id)).toEqual(ids);expect(created).toHaveLength(0);
});
test('browser mode and disabled autodispatch never invoke the telephone provider',async()=>{
 controls.effective.outboundCalls=false;await CampaignDialer.tick();expect(created).toHaveLength(0);
 controls.effective.outboundCalls=true;controls.effective.campaignAutodispatch=false;await CampaignDialer.tick();expect(created).toHaveLength(0);
});
test('prepared and paused campaigns never become live simply because the worker is running',async()=>{
 for(const status of ['ready','active','paused','draft','archived']){await db.update(campaigns).set({status}).where(eq(campaigns.id,camp.id));await CampaignDialer.tick();}
 expect(created).toHaveLength(0);
});
test('start is explicit, respects deployment/mode controls and preserves running state',async()=>{
 config.CAMPAIGN_AUTODISPATCH_ENABLED=false;expect((await startAutomaticCampaign(camp.id)).success).toBe(false);config.CAMPAIGN_AUTODISPATCH_ENABLED=true;
 controls.effective.outboundCalls=false;expect((await startAutomaticCampaign(camp.id)).success).toBe(false);controls.effective.outboundCalls=true;
 const response=await request(`/campaigns/${camp.id}/status`,'PATCH',{status:'running'});expect(response.status).toBe(200);expect((await response.json()).campaign.status).toBe('running');expect(created).toHaveLength(0);
 await request(`/operations/campaigns/${camp.id}/prepare`);expect((await db.query.campaigns.findFirst({where:(c,{eq})=>eq(c.id,camp.id)}))?.status).toBe('running');
});
test('running confirmed team account is scoped authorization, never blanket permission for synthetic numbers',async()=>{
 expect(await authorizedTelephoneContact(loan,phone,{...camp,status:'running'})).toBeTruthy();
 expect(await authorizedTelephoneContact(loan,{...phone,phoneE164:'+12025550199'},{...camp,status:'running'})).toBeNull();
 expect(await authorizedTelephoneContact(loan,{...phone,isVerified:false},{...camp,status:'running'})).toBeNull();
});
test('Twilio trial verification is required before any provider call',async()=>{reject=true;await CampaignDialer.tick();expect(created).toHaveLength(0);});
test('automatic call carries canonical assistant, all signed tools, summaries and real telephone transport',async()=>{
 await Promise.all([CampaignDialer.tick(),CampaignDialer.tick()]);expect(created).toHaveLength(1);
 const p=created[0];expect(p.assistantId).toBe(config.VAPI_ASSISTANT_ID);expect(p.customer.number).toBe(phone.phoneE164);expect(p.assistantOverrides.model.tools).toHaveLength(14);expect(p.assistantOverrides.model.tools.find((t:any)=>t.function?.name==='endVerificationCall')?.messages[0].blocking).toBe(true);
 expect(p.assistantOverrides.model.tools.find((t:any)=>t.function.name==='verify_identity').messages).toEqual([{type:'request-start',content:''}]);
 expect(p.assistantOverrides.server.url).toContain('/api/v1/webhooks/browser/');expect(p.assistantOverrides.artifactPlan.structuredOutputs[0].name).toBe('servicing_call_summary');
 expect(p.assistantOverrides.model.messages[0].content).toContain('NATURAL CONVERSATION AND ACCURATE SPEECH');
 const session=await db.query.conversationSessions.findFirst({where:(s,{eq})=>eq(s.loanId,loan.id)});expect(session?.transportType).toBe('PSTN');expect(session?.vapiCallId).toBeTruthy();
 const member=await db.query.campaignMembers.findFirst({where:(m,{eq})=>eq(m.campaignId,camp.id)});expect(member?.nextContactAt!.getTime()).toBeGreaterThan(Date.now()+4*3600000-10000);
 expect((await db.query.loans.findFirst({where:(l,{eq})=>eq(l.id,loan.id)}))?.contactAttemptCount).toBe(1);
 await CampaignDialer.tick();expect(created).toHaveLength(1);
});
test('independent workers serialize capacity and cannot reserve duplicate campaign calls',async()=>{
 class OtherWorker extends CampaignDialer{};OtherWorker.busy=false;
 await Promise.all([CampaignDialer.tick(),OtherWorker.tick()]);expect(created).toHaveLength(1);
 expect((await db.query.callAttempts.findMany({where:(a,{eq})=>eq(a.loanId,loan.id)}))).toHaveLength(1);
});
test('campaign pause after provider-readiness checks prevents dialing',async()=>{
 beforeProviderRead=async()=>{await db.update(campaigns).set({status:'paused'}).where(eq(campaigns.id,camp.id));};await CampaignDialer.tick();expect(created).toHaveLength(0);
});
test('fresh DNC check wins over an earlier eligible snapshot',async()=>{
 beforeProviderRead=async()=>{await db.update(phoneNumbers).set({dnc:true}).where(eq(phoneNumbers.id,phone.id));};await CampaignDialer.tick();expect(created).toHaveLength(0);
});
test('unknown provider result is held for review and cannot produce repeated paid requests',async()=>{
 fail=new Error('Network acknowledgment lost');await CampaignDialer.tick();await CampaignDialer.tick();expect(created).toHaveLength(1);
 const attempt=await db.query.callAttempts.findFirst({where:(a,{eq})=>eq(a.loanId,loan.id)});expect(attempt?.callStatus).toBe('dispatch_unconfirmed');expect(attempt?.endedAt).toBeNull();
 expect((await db.query.campaignMembers.findFirst({where:(m,{eq})=>eq(m.campaignId,camp.id)}))?.status).toBe('paused');
});
test('explicit provider rejection is not retried on every background poll',async()=>{
 fail=Object.assign(new Error('Provider rejected call'),{definitive:true});await CampaignDialer.tick();await CampaignDialer.tick();expect(created).toHaveLength(1);
 expect((await db.query.callAttempts.findFirst({where:(a,{eq})=>eq(a.loanId,loan.id)}))?.callStatus).toBe('tech_failure');
});
test('priority uses risk, days since contact, then promise due today, with stable ties',()=>{
 const item=(id:string,risk:number,days:number,ptpToday=false)=>({member:{id},risk,days,ptpToday});
 expect(rankCampaignContacts([item('d',1,1),item('c',2,2),item('b',2,3),item('a',2,3,true)]).map(x=>x.member.id)).toEqual(['a','b','c','d']);
});
test('unconfirmed calls still occupy capacity after an hour; pacing survives worker restart',()=>{
 const now=new Date();const a={callStatus:'dispatch_unconfirmed',endedAt:null,initiatedAt:new Date(now.getTime()-2*3600000),initiationSource:'CAMPAIGN_AUTODIALER'};
 expect(dialerCapacity([a],now).active).toBe(1);expect(dialerCapacity([{...a,initiatedAt:now}],now).paced).toBe(false);
});

test('completed signed telephone reports free the slot while the member cadence prevents an immediate repeat',async()=>{
 await CampaignDialer.tick();expect(created).toHaveLength(1);
 const payload=created[0],session=await db.query.conversationSessions.findFirst({where:(s,{eq})=>eq(s.loanId,loan.id)});
 const callback=new URL(payload.assistantOverrides.server.url);
 const response=await app.request(new Request(`http://localhost${callback.pathname}`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({message:{type:'end-of-call-report',call:{id:session!.vapiCallId,type:'outboundPhoneCall'},endedReason:'customer-did-not-answer',durationSeconds:0}})}));
 expect(response.status).toBe(200);
 const attempt=await db.query.callAttempts.findFirst({where:(a,{eq})=>eq(a.loanId,loan.id)});expect(attempt?.endedAt).toBeTruthy();expect(attempt?.disposition).toBe('NO_RPC_NO_ANSWER');expect(attempt?.callStatus).toBe('no_answer');
 expect((await db.query.servicingOutbox.findFirst({where:(o,{eq})=>eq(o.conversationSessionId,session!.id)}))?.deliveryStatus).toBe('saved_locally');
 await db.delete(providerWebhookEvents).where(eq(providerWebhookEvents.externalId,`browser:${session!.sessionId}:end-of-call-report`));
 await CampaignDialer.tick(new Date(Date.now()+16000));expect(created).toHaveLength(1);
});
test('the persisted next contact time is respected even when all other gates pass',async()=>{
 await db.update(campaignMembers).set({nextContactAt:new Date(Date.now()+86400000)}).where(eq(campaignMembers.campaignId,camp.id));await CampaignDialer.tick();expect(created).toHaveLength(0);
});
test('DNC and withdrawn team verification cannot be bypassed by a running campaign',async()=>{
 await db.update(phoneNumbers).set({dnc:true}).where(eq(phoneNumbers.id,phone.id));await CampaignDialer.tick();expect(created).toHaveLength(0);
 await db.update(phoneNumbers).set({dnc:false,isVerified:false}).where(eq(phoneNumbers.id,phone.id));await CampaignDialer.tick();expect(created).toHaveLength(0);
});

test('a due borrower callback overrides the ordinary campaign cadence and is dispatched only once',async()=>{
 const now=new Date();await db.update(campaignMembers).set({nextContactAt:new Date(now.getTime()+3*86400000)}).where(eq(campaignMembers.campaignId,camp.id));
 await db.update(phoneNumbers).set({preferredContactWindowStart:'00:00',preferredContactWindowEnd:'00:01'}).where(eq(phoneNumbers.id,phone.id));
 const [cb]=await db.insert(callbacks).values({loanId:loan.id,phoneNumberId:phone.id,sourceType:'BORROWER_REQUEST_FROM_BROWSER',callbackRequestedAt:now,callbackScheduledDatetime:new Date(now.getTime()-1000),callbackTimezoneIana:phone.timezoneIana}).returning();
 await CampaignDialer.tick();expect(created).toHaveLength(1);expect((await db.query.callbacks.findFirst({where:(c,{eq})=>eq(c.id,cb.id)}))?.status).toBe('dispatched');
 await CampaignDialer.tick();expect(created).toHaveLength(1);
 await db.update(phoneNumbers).set({preferredContactWindowStart:null,preferredContactWindowEnd:null}).where(eq(phoneNumbers.id,phone.id));
});

test('an unassigned specialist request never becomes an automatic AI callback',async()=>{
 const now=new Date();await db.insert(callbacks).values({loanId:loan.id,phoneNumberId:phone.id,sourceType:'SPECIALIST_CALLBACK',callbackRequestedAt:now,callbackScheduledDatetime:new Date(now.getTime()-1000),callbackTimezoneIana:phone.timezoneIana});
 await CampaignDialer.tick();expect(created).toHaveLength(0);
});
test('a booked specialist callback is not replaced with an automatic AI call',async()=>{
 const now=new Date();await db.insert(callbacks).values({loanId:loan.id,phoneNumberId:phone.id,assignedContactId:recipient.id,sourceType:'OPERATOR_FOLLOWUP',callbackRequestedAt:now,callbackScheduledDatetime:new Date(now.getTime()-1000),callbackTimezoneIana:phone.timezoneIana});
 await CampaignDialer.tick();expect(created).toHaveLength(0);
});

test('a connected human conversation retains capacity after AI audio disconnects',()=>{
 expect(dialerCapacity([],new Date(),[{loanId:'human-conversation',status:'connected'}]).active).toBe(1);
 expect(dialerCapacity([],new Date(),[{loanId:'old-conversation',status:'completed'}]).active).toBe(0);
});


test('test frequency reset resolves daily/cycle caps without deleting calls or clearing DNC',async()=>{
 for(let i=0;i<2;i++)await db.insert(callAttempts).values({loanId:loan.id,campaignId:camp.id,phoneNumberId:phone.id,referenceNumber:`RESET-${crypto.randomUUID()}`,callStatus:'completed',endedAt:new Date()});
 await db.update(loans).set({contactAttemptCount:3}).where(eq(loans.id,loan.id));
 expect((await evaluateContact(loan.id,camp.id,phone.id,'telephone')).evaluation.eligible).toBe(false);
 expect((await request(`/operations/accounts/${loan.id}/reset-test-frequency`)).status).toBe(200);
 expect((await evaluateContact(loan.id,camp.id,phone.id,'telephone')).evaluation.eligible).toBe(true);
 expect((await db.query.callAttempts.findMany({where:(a,{eq})=>eq(a.loanId,loan.id)})).length).toBe(2);
 await db.update(phoneNumbers).set({dnc:true}).where(eq(phoneNumbers.id,phone.id));expect((await evaluateContact(loan.id,camp.id,phone.id,'telephone')).evaluation.eligible).toBe(false);
 expect(created).toHaveLength(0);
});
