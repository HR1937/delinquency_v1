import { beforeAll, afterAll, test, expect } from 'bun:test';
import { app } from '../../src/index';
import { db } from '../../src/db/client';
import { config } from '../../src/config';
import { conversationSessions, providerWebhookEvents, qaEscalationRecipients, stateChangeLog } from '../../src/db/schema';
import { eq, inArray } from 'drizzle-orm';
import { assertDisposableTestDatabase } from '../test-cleanup';
import { OperationalSettingsService } from '../../src/domain/settings/OperationalSettingsService';
import { VapiClient } from '../../src/providers/vapi/VapiClient';
import { signBrowserSession } from '../../src/providers/vapi/BrowserTools';

let recipient:any, session:any, settings:any;
const prior={ids:config.BROWSER_TEST_PARTICIPANT_IDS,confirmed:config.BROWSER_TEST_PARTICIPATION_CONFIRMED_AT,zone:config.BROWSER_TEST_TIMEZONE,key:config.VAPI_PUBLIC_KEY,callback:config.VAPI_QA_SERVER_URL};
const originalGet=VapiClient.getAssistant;
const request=(path:string,method='GET',body?:unknown)=>app.request(new Request(`http://localhost/api/v1${path}`,{method,headers:{'Content-Type':'application/json'},body:body===undefined?undefined:JSON.stringify(body)}));
beforeAll(async()=>{
  assertDisposableTestDatabase();
  [recipient]=await db.insert(qaEscalationRecipients).values({agentKey:`ISOLATED-${crypto.randomUUID()}`,displayName:'Internal integration fixture',phoneE164:'+15555550301',phoneMasked:'•••• 0301'}).returning();
  config.BROWSER_TEST_PARTICIPANT_IDS=recipient.id;config.BROWSER_TEST_PARTICIPATION_CONFIRMED_AT=new Date().toISOString();config.BROWSER_TEST_TIMEZONE='Asia/Kolkata';config.VAPI_PUBLIC_KEY='isolated-public-key';config.VAPI_QA_SERVER_URL='https://example.invalid/api/v1/webhooks/vapi';
  VapiClient.getAssistant=async()=>({ok:true,data:{id:config.VAPI_ASSISTANT_ID,model:{provider:'openai',model:'gpt-4o-mini'}}}) as any;
  settings=await OperationalSettingsService.getSettings();await OperationalSettingsService.updateSettings({voiceMode:'BROWSER_TESTING'});
});
afterAll(async()=>{
  if(session){
    const ids=[`browser:${session.sessionId}:tool:context`, `browser:${session.sessionId}:tool:callback`, `browser:${session.sessionId}:tool:outcome`];
    await db.delete(providerWebhookEvents).where(inArray(providerWebhookEvents.externalId,ids));
    await db.delete(stateChangeLog).where(eq(stateChangeLog.sessionId,session.sessionId));
    await db.delete(conversationSessions).where(eq(conversationSessions.id,session.id));
  }
  if(recipient)await db.delete(qaEscalationRecipients).where(eq(qaEscalationRecipients.id,recipient.id));
  config.BROWSER_TEST_PARTICIPANT_IDS=prior.ids;config.BROWSER_TEST_PARTICIPATION_CONFIRMED_AT=prior.confirmed;config.BROWSER_TEST_TIMEZONE=prior.zone;config.VAPI_PUBLIC_KEY=prior.key;config.VAPI_QA_SERVER_URL=prior.callback;VapiClient.getAssistant=originalGet;
  if(settings)await OperationalSettingsService.updateSettings({voiceMode:settings.voiceMode});
});
test('internal profile requires owner confirmation, masks the number and accepts India timezone',async()=>{
  const response=await (await request('/browser/config')).json();
  expect(response.internalParticipants.find((p:any)=>p.id===recipient.id)).toMatchObject({timezone:'Asia/Kolkata',purpose:'internal_team_test'});
  expect(JSON.stringify(response)).not.toContain(recipient.phoneE164);
  config.BROWSER_TEST_PARTICIPATION_CONFIRMED_AT='';
  expect((await request('/browser/sessions','POST',{internalParticipantId:recipient.id})).status).toBe(422);
  config.BROWSER_TEST_PARTICIPATION_CONFIRMED_AT=new Date().toISOString();
});
test('confirmed browser session needs no mortgage fiction, telephone consent or Twilio destination approval',async()=>{
  const before={loans:(await db.query.loans.findMany()).length,attempts:(await db.query.callAttempts.findMany()).length,sms:(await db.query.smsMessages.findMany()).length};
  const response=await request('/browser/sessions','POST',{internalParticipantId:recipient.id});
  expect(response.status).toBe(201);const body=await response.json();
  session=await db.query.conversationSessions.findFirst({where:(s,{eq})=>eq(s.id,body.conversationId)});
  expect(session.loanId).toBeNull();expect(session.sourceProvenance).toBe('internal_team_test');expect(session.participantContext.timezone).toBe('Asia/Kolkata');
  expect(body.assistantId).toBe(config.VAPI_ASSISTANT_ID);expect(body.modelOverrides.messages).toBeUndefined();
  expect(body.modelOverrides).toMatchObject({provider:'openai',model:'gpt-4o-mini'});
  expect((await db.query.loans.findMany()).length).toBe(before.loans);expect((await db.query.callAttempts.findMany()).length).toBe(before.attempts);expect((await db.query.smsMessages.findMany()).length).toBe(before.sms);
});
test('internal tools expose missing account context and reject borrower effects instead of simulating success',async()=>{
  const endpoint=`/webhooks/browser/${session.sessionId}/${signBrowserSession(session.sessionId)}`;
  const call=async(id:string,name:string,args:any={})=>{
    const response=await request(endpoint,'POST',{message:{type:'tool-calls',call:{id:'isolated-internal-call',type:'webCall'},toolCallList:[{id,function:{name,arguments:args}}]}});
    expect(response.status).toBe(200);return JSON.parse((await response.json()).results[0].result);
  };
  const callbacksBefore=(await db.query.callbacks.findMany()).length;
  expect((await call('context','get_borrower_context')).context.loanContextAvailable).toBe(false);
  expect((await call('callback','schedule_callback',{scheduledDatetime:'2027-01-01T10:00:00+05:30',timezone:'Asia/Kolkata'})).execution).toBe('unavailable');
  expect((await db.query.callbacks.findMany()).length).toBe(callbacksBefore);
  expect((await call('outcome','log_disposition',{disposition:'INTERNAL_TEST_ENDED'})).execution).toBe('saved_internal_test');
  const updated=await db.query.conversationSessions.findFirst({where:(s,{eq})=>eq(s.id,session.id)});expect(updated?.structuredDisposition).toBe('INTERNAL_TEST_ENDED');
});
test('internal history is separate and transcript snapshots cannot declare an unconnected session connected',async()=>{
  const snapshot=await (await request(`/browser/sessions/${session.id}`,'PATCH',{transcript:[],durationSeconds:0})).json();
  expect(snapshot.session.sessionStatus).toBe('connecting');
  const current=await (await request('/conversations')).json();const internal=await (await request('/conversations?scope=internal')).json();
  expect(current.some((s:any)=>s.id===session.id)).toBe(false);expect(internal.some((s:any)=>s.id===session.id)).toBe(true);
  const cancelled=await (await request(`/browser/sessions/${session.id}`,'PATCH',{ended:true,cancelled:true,transcript:[],durationSeconds:0})).json();
  expect(cancelled.session.sessionStatus).toBe('cancelled');
});
