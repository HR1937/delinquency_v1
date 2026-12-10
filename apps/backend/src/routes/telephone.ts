import {Hono} from 'hono';
import {db} from '../db/client';
import {callAttempts,conversationSessions,stateChangeLog,callOverrideAudits} from '../db/schema';
import {eq,sql} from 'drizzle-orm';
import {config} from '../config';
import {requireOperatorAuth} from '../utils/security';
import {OperationalSettingsService} from '../domain/settings/OperationalSettingsService';
import {authorizedTelephoneContact} from '../domain/accounts/AuthorizedTelephone';
import {evaluateContact} from '../domain/eligibility/EvaluationService';
import {checkC7CallingWindow} from '../domain/eligibility/PreDialChecks';
import {TelephoneDestinationPolicy} from '../providers/twilio/TelephoneDestinationPolicy';
import {VapiClient} from '../providers/vapi/VapiClient';
import {browserPracticePolicy} from '../providers/vapi/BrowserCallPolicy';
import {browserTools,signBrowserSession} from '../providers/vapi/BrowserTools';
export const telephoneRoutes=new Hono();telephoneRoutes.use('*',requireOperatorAuth);
telephoneRoutes.post('/call',async c=>{
 const body=await c.req.json();
 if(!/^[0-9a-f-]{36}$/i.test(body.requestId||''))return c.json({error:'A unique request ID is required.'},400);
 if(!(await OperationalSettingsService.getSettings()).effective.outboundCalls)return c.json({error:'Select telephone mode first.'},423);
 let ctx;try{ctx=await evaluateContact(body.loanId,body.campaignId,body.phoneNumberId,'telephone');}catch(error){return c.json({error:(error as Error).message},422);}
 const owner=await authorizedTelephoneContact(ctx.loan,ctx.phone,ctx.campaign);
 if(!owner)return c.json({error:'This destination has no owner authorization for a supervised telephone call.'},403);
 const member=await db.query.campaignMembers.findFirst({where:(m,{and,eq})=>and(eq(m.campaignId,body.campaignId),eq(m.loanId,body.loanId),eq(m.selectedPhoneNumberId,ctx.phone.id),eq(m.status,'active'))});
 if(!member||!ctx.borrower||!['active','ready','running'].includes(ctx.campaign?.status||''))return c.json({error:'An active campaign membership with its selected contact is required.'},422);
 const timing=checkC7CallingWindow({phone:ctx.phone,channel:'telephone'} as any);
 if(!ctx.evaluation.eligible||!timing.passed)return c.json({error:ctx.evaluation.reason||timing.reason},422);
 const provider=await TelephoneDestinationPolicy.check(ctx.phone.phoneE164);if(!provider.permitted)return c.json({error:provider.message},422);
 const canonical=await VapiClient.getAssistant();if(!canonical.ok)return c.json({error:'Voice assistant is unavailable.'},503);
 if(!config.VAPI_PHONE_NUMBER_ID&&!config.TWILIO_VOICE_NUMBER)return c.json({error:'No outbound provider number is configured.'},503);
 const reference=`AUTH-${body.requestId}`;
 const reserved=await db.transaction(async tx=>{
  await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${ctx.loan.id}))`);
  const existing=await tx.query.callAttempts.findFirst({where:(a,{eq})=>eq(a.referenceNumber,reference)});
  if(existing)return {existing};
  const recent=await tx.query.callAttempts.findMany({where:(a,{eq})=>eq(a.loanId,ctx.loan.id)});
  if(recent.some(a=>Date.now()-a.initiatedAt.getTime()<4*3600000))throw new Error('Telephone cooldown is active. No duplicate call was placed.');
  const [attempt]=await tx.insert(callAttempts).values({loanId:ctx.loan.id,campaignId:ctx.campaign!.id,borrowerId:ctx.borrower!.id,phoneNumberId:ctx.phone.id,referenceNumber:reference,callMode:'OWNER_AUTHORIZED_TEST',callStatus:'dispatch_requested',dialedPhoneE164:ctx.phone.phoneE164,initiationSource:'PROJECT_OWNER',selectedPhoneSnapshot:{participantId:owner.id,authorization:'Project owner explicitly requested a telephone call to contact ending 4331 on 2026-11-26. Synthetic mortgage context remains isolated.'}}).returning();
  const sessionId=`BROWSER-${crypto.randomUUID()}`;
  const [session]=await tx.insert(conversationSessions).values({sessionId,loanId:ctx.loan.id,campaignId:ctx.campaign!.id,borrowerId:ctx.borrower!.id,phoneNumberId:ctx.phone.id,sourceProvenance:'browser_account_test',transportType:'PSTN',participantContext:{authorizedTelephoneAttemptId:attempt.id,participantId:owner.id}}).returning();
  await tx.insert(callOverrideAudits).values({loanId:ctx.loan.id,phoneNumberId:ctx.phone.id,destinationE164:ctx.phone.phoneE164,callMode:'OWNER_AUTHORIZED_TEST',failedGates:[{check:'REFERENCE_PROVENANCE',reason:'Explicitly authorized team telephone test; not a genuine mortgage call. Carrier/consent authorization is scoped only to this owner-approved participant.'}],operatorIdentity:'project_owner',overrideReason:'Explicit user request to call contact ending 4331; no arbitrary borrower dispatch or automatic retries permitted.',acknowledgedAt:new Date(),callAttemptId:attempt.id,finalResult:'reserved'});
  return {attempt,session};
 });
 if('existing' in reserved)return c.json({success:!!reserved.existing?.vapiCallId,attempt:reserved.existing,duplicate:true});
 const {attempt,session}=reserved;const policy=browserPracticePolicy(canonical.data.model);
 const url=`${new URL(config.PUBLIC_BASE_URL).origin}/api/v1/webhooks/browser/${session.sessionId}/${signBrowserSession(session.sessionId)}`;
 const payload:any={assistantId:config.VAPI_ASSISTANT_ID,customer:{number:ctx.phone.phoneE164,name:owner.displayName},assistantOverrides:{firstMessage:policy.firstMessage,firstMessageMode:policy.firstMessageMode,startSpeakingPlan:policy.startSpeakingPlan,artifactPlan:policy.artifactPlan,monitorPlan:{controlEnabled:true,controlAuthenticationEnabled:true},server:{url},serverMessages:['tool-calls','end-of-call-report','status-update','speech-update','transcript','user-interrupted'],variableValues:{loan_id:ctx.loan.id,borrower_id:ctx.borrower!.id,servicer_legal_name:'Mortgage Servicing',recording_disclosure_text:'This conversation is being recorded.',recording_consent_required:'true',borrower_first_name:ctx.borrower!.firstName,borrower_last_name:ctx.borrower!.lastName,callAttemptId:session.sessionId,browser_session_id:session.sessionId,interaction_reference:reference},model:{...canonical.data.model,messages:policy.modelMessages,tools:browserTools(url)}}};
 if(config.VAPI_PHONE_NUMBER_ID)payload.phoneNumberId=config.VAPI_PHONE_NUMBER_ID;else payload.phoneNumber={twilioPhoneNumber:config.TWILIO_VOICE_NUMBER,twilioAccountSid:config.TWILIO_ACCOUNT_SID,twilioAuthToken:config.TWILIO_AUTH_TOKEN};
 try{
  const response=await fetch('https://api.vapi.ai/call',{method:'POST',headers:{Authorization:`Bearer ${config.VAPI_PRIVATE_API_KEY}`,'Content-Type':'application/json'},body:JSON.stringify(payload),signal:AbortSignal.timeout(20000)});
  const result=await response.json();if(!response.ok)throw new Error(`Provider rejected call (${response.status}): ${JSON.stringify(result.message||result.error||'Check provider configuration').slice(0,600)}`);
  await db.update(callAttempts).set({vapiCallId:result.id,callStatus:'provider_accepted'}).where(eq(callAttempts.id,attempt.id));
  await db.update(conversationSessions).set({vapiCallId:result.id}).where(eq(conversationSessions.id,session.id));
  await db.insert(stateChangeLog).values({loanId:ctx.loan.id,sessionId:session.sessionId,fieldName:'owner_authorized_telephone_request',newValue:{attemptId:attempt.id,providerCallId:result.id},changedBy:'project_owner'});
  return c.json({success:true,callId:result.id,conversationId:session.id,attemptId:attempt.id,status:result.status||'queued'},201);
 }catch(error){
  await db.update(callAttempts).set({callStatus:'dispatch_unconfirmed',failureDetail:(error as Error).message}).where(eq(callAttempts.id,attempt.id));
  return c.json({success:false,error:(error as Error).message,attemptId:attempt.id,message:'No automatic retry will occur; reconcile the provider before placing another call.'},502);
 }
});
