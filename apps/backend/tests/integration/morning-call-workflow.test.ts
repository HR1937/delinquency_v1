import {beforeAll,afterAll,test,expect} from 'bun:test';
import {app} from '../../src/index';
import {db} from '../../src/db/client';
import {config} from '../../src/config';
import {loans,borrowers,phoneNumbers,conversationSessions,stateChangeLog,servicingOutbox,providerWebhookEvents} from '../../src/db/schema';
import {eq,inArray} from 'drizzle-orm';
import {assertDisposableTestDatabase} from '../test-cleanup';
import {browserTools,signBrowserSession} from '../../src/providers/vapi/BrowserTools';
import {VapiClient} from '../../src/providers/vapi/VapiClient';
import {servicingLedgerRoot} from '../../src/domain/servicing/FileServicingAdapter';
import {assessBrowserName} from '../../src/domain/accounts/BrowserNameVerification';
import {unlink} from 'node:fs/promises';
import path from 'node:path';
const request=(url:string,method='GET',body?:unknown,headers:Record<string,string>={})=>app.request(new Request(`http://localhost/api/v1${url}`,{method,headers:{'Content-Type':'application/json',...headers},body:body===undefined?undefined:JSON.stringify(body)}));
let loan:any,person:any,phone:any;const sessions:any[]=[],files=new Set<string>(),identityWebhookIds:string[]=[];
const makeSession=async(context:any={})=>{const [s]=await db.insert(conversationSessions).values({sessionId:`BROWSER-MORNING-${crypto.randomUUID()}`,loanId:loan.id,borrowerId:person.id,phoneNumberId:phone.id,sourceProvenance:'browser_account_test',participantContext:context}).returning();sessions.push(s);return s;};
const tool=async(s:any,name:string,body:any={})=>(await request(`/tools/${name}`,'POST',{callAttemptId:s.sessionId,...body},{'x-vapi-secret':config.VAPI_WEBHOOK_SECRET})).json();
beforeAll(async()=>{
 assertDisposableTestDatabase();
 [loan]=await db.insert(loans).values({loanNumber:`MORNING-${crypto.randomUUID()}`,recordPurpose:'browser_test',dpd:12,delinquencyBucket:'1-30',pastDueAmount:'100',totalToCure:'110'}).returning();
 [person]=await db.insert(borrowers).values({loanId:loan.id,firstName:'Hetvi',lastName:'Purohit',isPrimary:true}).returning();
 [phone]=await db.insert(phoneNumbers).values({loanId:loan.id,borrowerId:person.id,phoneE164:'+12025550198',isActive:true,isPrimary:true,isVerified:false,timezoneIana:'Asia/Kolkata'}).returning();
});
afterAll(async()=>{
 if(identityWebhookIds.length)await db.delete(providerWebhookEvents).where(inArray(providerWebhookEvents.externalId,identityWebhookIds));
 if(sessions.length)await db.delete(providerWebhookEvents).where(inArray(providerWebhookEvents.externalId,sessions.map(s=>`browser:${s.sessionId}:end-of-call-report`)));
 if(loan){for(const table of [servicingOutbox,stateChangeLog,conversationSessions,phoneNumbers,borrowers] as const)await db.delete(table).where(eq((table as any).loanId,loan.id));await db.delete(loans).where(eq(loans.id,loan.id));}
 for(const file of files){if(!path.resolve(file).startsWith(path.resolve(servicingLedgerRoot)+path.sep))throw new Error('Unexpected fixture receipt path');await unlink(file).catch(()=>{});}
});
test('a borderline partial name requests clarification and preserves earlier permission',async()=>{
 const s=await makeSession({nameCheckState:{lastConfirmed:true,lastScore:1}});
 const initial=await tool(s,'verify-identity',{method:'name',response:{firstName:'Hithvi',recordingConsent:true}});
 expect(initial.verified).toBe(false);expect(initial.nextAction).toBe('ask_spelling');
 expect((await tool(s,'get-borrower-context')).error).toBe('BROWSER_IDENTITY_REQUIRED');
 const corrected=await tool(s,'verify-identity',{method:'name',response:{fullName:'Hithvi Purohit',spelledFirstName:'H-E-T-V-I',spelledLastName:'P-U-R-O-H-I-T'}});
 expect(corrected.verified).toBe(true);expect(corrected.recordingConsent).toBe(true);expect(corrected.acceptedName).toBe('Hetvi Purohit');
 const facts=await tool(s,'get-borrower-context');expect(facts.success).toBe(true);expect(facts.context.dpdSpoken).toBe(`${facts.context.dpd} days past due`);expect(facts.context.currencyCode).toBe('USD');expect(facts.context.pastDueAmountSpoken).toContain('US dollars');
 expect((await db.query.phoneNumbers.findFirst({where:(p,{eq})=>eq(p.id,phone.id)}))?.isVerified).toBe(false);
});
test('permission alone or an incomplete or clearly different name never verifies',()=>{
 expect(assessBrowserName('Hetvi Purohit',{recordingConsent:true}).nextAction).toBe('ask_name');
 for(const fullName of ['Hetvi','Hetvi Patel','Other Person'])expect(assessBrowserName('Hetvi Purohit',{fullName,recordingConsent:true}).verified).toBe(false);
 expect(assessBrowserName('Hetvi Purohit',{fullName:'H-E-T-V-I P-U-R-O-H-I-T',recordingConsent:true}).verified).toBe(true);
});

test('signed provider replay uses the final H-E-T-V-I correction even when the LLM submits JTVI',async()=>{
 const s=await makeSession({humanAudioMode:'phone',humanPhoneConsent:true});
 const initial=await tool(s,'verify-identity',{method:'name',response:{fullName:'Hetvi',recordingConsent:true}});expect(initial.nextAction).toBe('ask_last_name');expect(initial.nameVerificationAttempts).toBe(0);
 const id=`identity-${crypto.randomUUID()}`;identityWebhookIds.push(`browser:${s.sessionId}:tool:${id}`);
 const message={type:'tool-calls',call:{type:'webCall'},artifact:{messages:[{role:'user',message:'JTVI, P-U-R-O-H-I-T. H-E-T-V-I, P-U-R-O-H-I-T.'}]},toolCallList:[{id,function:{name:'verify_identity',arguments:JSON.stringify({method:'name',response:{spelledFirstName:'JTVI',spelledLastName:'PUROHIT'}})}}]};
 const callback=`/webhooks/browser/${s.sessionId}/${signBrowserSession(s.sessionId)}`;
 const response=await request(callback,'POST',{message});expect(response.status).toBe(200);const result=JSON.parse((await response.json()).results[0].result);
 expect(result.verified).toBe(true);expect(result.usedProviderSpellingCorrection).toBe(true);expect(result.recordingConsent).toBe(true);
 const saved=await db.query.conversationSessions.findFirst({where:(r,{eq})=>eq(r.id,s.id)});expect((saved?.participantContext as any).humanAudioMode).toBe('phone');
 const duplicate=await request(callback,'POST',{message});expect(JSON.parse((await duplicate.json()).results[0].result).verified).toBe(true);
 expect((await tool(s,'get-borrower-context')).success).toBe(true);
});
test('concurrent one-part clarifications preserve each other and do not erase audio settings',async()=>{
 const s=await makeSession({humanAudioMode:'browser',browserAudioReadyAt:new Date().toISOString()});
 await Promise.all([tool(s,'verify-identity',{method:'name',response:{firstName:'Hetvi',recordingConsent:true}}),tool(s,'verify-identity',{method:'name',response:{lastName:'Purohit'}})]);
 const saved=await db.query.conversationSessions.findFirst({where:(r,{eq})=>eq(r.id,s.id)});expect((saved?.participantContext as any).browserNameVerified).toBe(true);expect((saved?.participantContext as any).browserAudioReadyAt).toBeTruthy();
});
test('a new tool ID cannot repeat a failed callback on the same user turn; a new user reply unlocks recovery',async()=>{
 const s=await makeSession({browserNameVerified:true,recordingConsent:true});
 const invoke=async(time:number)=>{
  const id=crypto.randomUUID();identityWebhookIds.push(`browser:${s.sessionId}:tool:${id}`);
  const message={type:'tool-calls',call:{type:'webCall'},artifact:{messages:[{role:'user',time,message:'Tomorrow at noon.'}]},toolCallList:[{id,function:{name:'schedule_callback',arguments:JSON.stringify({scheduledDatetime:'2020-01-01T12:00:00+05:30',timezone:'Asia/Kolkata'})}}]};
  const response=await request(`/webhooks/browser/${s.sessionId}/${signBrowserSession(s.sessionId)}`,'POST',{message});return JSON.parse((await response.json()).results[0].result);
 };
 expect((await invoke(1)).code).toBe('CALLBACK_IN_PAST');
 const duplicate=await invoke(1);expect(duplicate.error).toBe('AWAIT_NEW_CALLER_INPUT');expect(duplicate.retryAllowed).toBe(false);
 expect((await invoke(2)).code).toBe('CALLBACK_IN_PAST');
});
test('the actual Vapi hang-up capability is attached with a single goodbye',()=>{
 const end=browserTools('https://example.invalid/callback').filter(t=>t.type==='endCall');
 expect(end.length).toBe(2);expect(end[0].function.name).toBe('endCall');expect(end[1].function.name).toBe('endVerificationCall');expect(end[1].messages[0].blocking).toBe(true);expect(end[1].messages[0].content).toContain('audio');expect(end[0].messages[0].content).toContain('Goodbye');
});
test('an answered verification failure receives an immediate receipt and cannot be labelled no answer',async()=>{
 const s=await makeSession({verificationMethod:'browser_test_name_only',browserNameVerified:false,recordingConsent:true});
 await tool(s,'log-disposition',{disposition:'NO_RPC_NO_ANSWER',notes:'Isolated test: participant answered but identity was not confirmed.'});
 const response=await request(`/browser/sessions/${s.id}`,'PATCH',{ended:true,durationSeconds:5,transcript:[{role:'user',text:'Fixture participant response'}]});
 const {session}=await response.json();expect(session.structuredDisposition).toBe('NO_RPC_VERIFICATION_FAILURE');expect(session.summary).toContain('participant responded');expect(session.summarySource).toBe('local_receipt');
 const outbox=await db.query.servicingOutbox.findFirst({where:(o,{eq})=>eq(o.conversationSessionId,s.id)});expect((outbox?.payload as any).disposition).toBe('NO_RPC_VERIFICATION_FAILURE');
});
test('Vapi structured-output summary replaces the local receipt, while duplicates do not create outbox duplicates',async()=>{
 const s=await makeSession({verificationMethod:'browser_test_name_only',browserNameVerified:false});
 const report={message:{type:'end-of-call-report',call:{id:'fixture-call',type:'webCall'},artifact:{messages:[{role:'bot',message:'Fixture assistant greeting'},{role:'user',message:'Fixture participant answer'}],structuredOutputs:{fixture:{name:'servicing_call_summary',result:{summary:'Fixture: participant responded; verification was not completed.'}}}},durationSeconds:3}};
 const url=`/webhooks/browser/${s.sessionId}/${signBrowserSession(s.sessionId)}`;
 expect((await request(url,'POST',report)).status).toBe(200);expect((await request(url,'POST',report)).status).toBe(200);
 const saved=await db.query.conversationSessions.findFirst({where:(r,{eq})=>eq(r.id,s.id)});
 expect(saved?.summarySource).toBe('vapi_structured_output');expect(saved?.summary).toContain('participant responded');expect(saved?.structuredDisposition).toBe('NO_RPC_VERIFICATION_FAILURE');
});
test('provider refresh reconciles a real-shaped ended call without waiting on webhook delivery',async()=>{
 const s=await makeSession();await db.update(conversationSessions).set({vapiCallId:'fixture-reconcile'}).where(eq(conversationSessions.id,s.id));
 const original=VapiClient.getCall;
 try{VapiClient.getCall=async()=>({ok:true,data:{id:'fixture-reconcile',type:'webCall',status:'ended',endedReason:'assistant-ended-call',artifact:{messages:[{role:'bot',message:'Fixture greeting'},{role:'user',message:'Fixture response'}]}}});
 const response=await request(`/browser/sessions/${s.id}/sync`,'POST');expect(response.status).toBe(200);const result=await response.json();expect(result.session.sessionStatus).toBe('completed');expect(result.session.transcript.length).toBe(2);expect(result.session.summary).toBeTruthy();
 }finally{VapiClient.getCall=original;}
});
test('servicing delivery writes a real receipt, downloads it, and safely reuses it on retry',async()=>{
 const [outbox]=await db.insert(servicingOutbox).values({loanId:loan.id,referenceNumber:'Isolated file delivery fixture',adapterTarget:'BROWSER_TEST_ONLY',payload:{disposition:'NO_RPC_VERIFICATION_FAILURE',loanId:loan.id}}).returning();
 const first=await request(`/servicing-outbox/${outbox.id}/retry`,'POST');expect(first.status).toBe(200);const result=await first.json();
 files.add(path.join(servicingLedgerRoot,result.receipt.reference.slice(5)));expect(result.record.deliveryStatus).toBe('delivered_file');expect(result.receipt.purpose).toBe('browser-test');
 const downloaded=await request(`/servicing-outbox/${outbox.id}/receipt`);expect(downloaded.status).toBe(200);expect((await downloaded.json()).payload.loanId).toBe(loan.id);
 const again=await (await request(`/servicing-outbox/${outbox.id}/retry`,'POST')).json();expect(again.duplicate).toBe(true);expect(again.receipt.reference).toBe(result.receipt.reference);expect(again.record.retryCount).toBe(result.record.retryCount);
});
test('invalid outbox content cannot produce a delivery receipt',async()=>{
 const [outbox]=await db.insert(servicingOutbox).values({loanId:loan.id,referenceNumber:'Invalid fixture',adapterTarget:'BROWSER_TEST_ONLY',validationStatus:'invalid',payload:{}}).returning();
 expect((await request(`/servicing-outbox/${outbox.id}/retry`,'POST')).status).toBe(422);
 expect((await request(`/servicing-outbox/${outbox.id}/receipt`)).status).toBe(404);
});
test('a number-level DNC flag is visible with its account and is not falsely labelled a scenario request',async()=>{
 await db.update(phoneNumbers).set({dnc:true}).where(eq(phoneNumbers.id,phone.id));
 try{const rows=await (await request('/compliance/dnc?scope=browser_test')).json();const record=rows.find((r:any)=>r.phoneNumberId===phone.id);expect(record.scope).toBe('number');expect(record.loan.loanNumber).toBe(loan.loanNumber);expect(record.isScenarioData).toBe(false);expect(record.requestedAt).toBeNull();}finally{await db.update(phoneNumbers).set({dnc:false}).where(eq(phoneNumbers.id,phone.id));}
});


test('the reported full-name transcription verifies without a spelling loop',async()=>{
 const s=await makeSession();const result=await tool(s,'verify-identity',{method:'name',response:{fullName:'Hidve Purohit',recordingConsent:true}});
 expect(result.verified).toBe(true);expect(result.nextAction).toBe('continue');expect(result.nameSimilarity.full).toBe(75);expect((await tool(s,'get-borrower-context')).success).toBe(true);
});
