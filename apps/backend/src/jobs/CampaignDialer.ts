import {isAutomaticBorrowerCallback} from '../domain/campaigns/CallbackKind';
import {campaignQueueOrder,queueRank} from '../domain/campaigns/QueueOrder';
import {db} from '../db/client';
import {config} from '../config';
import {campaigns,campaignMembers,loans,callAttempts,conversationSessions,stateChangeLog,callbacks,scheduledJobs} from '../db/schema';
import {eq,and,sql} from 'drizzle-orm';
import {OperationalSettingsService} from '../domain/settings/OperationalSettingsService';
import {evaluateContact,loadEligibilitySnapshot} from '../domain/eligibility/EvaluationService';
import {authorizedTelephoneContact} from '../domain/accounts/AuthorizedTelephone';
import {isBrowserTestAccount} from '../domain/accounts/RecordProvenance';
import {DestinationRegistryService} from '../domain/settings/DestinationRegistryService';
import {localDate} from '../domain/accounts/ServicingClock';
import {TelephoneDestinationPolicy} from '../providers/twilio/TelephoneDestinationPolicy';
import {VapiClient} from '../providers/vapi/VapiClient';
import {browserPracticePolicy} from '../providers/vapi/BrowserCallPolicy';
import {browserTools,signBrowserSession} from '../providers/vapi/BrowserTools';

export const activeDialStatuses=['dispatch_requested','dispatch_unconfirmed','initiated','provider_accepted','queued','ringing','answered','in-progress'];
export const campaignProvider={async create(payload:any){
 const r=await fetch('https://api.vapi.ai/call',{method:'POST',headers:{Authorization:`Bearer ${config.VAPI_PRIVATE_API_KEY}`,'Content-Type':'application/json'},body:JSON.stringify(payload),signal:AbortSignal.timeout(20000)});
 const body=await r.json();
 if(!r.ok)throw Object.assign(new Error(`Vapi rejected automatic call (${r.status}).`),{definitive:r.status>=400&&r.status<500});
 if(!body.id)throw new Error('Vapi did not return a call identifier; reconcile before retrying.');
 return body;
}};
export function dialerCapacity(attempts:any[],now=new Date(),handoffs:any[]=[]){
 const active=attempts.filter(a=>!a.endedAt&&activeDialStatuses.includes(a.callStatus));
 const latest=attempts.filter(a=>a.initiationSource==='CAMPAIGN_AUTODIALER').reduce((n,a)=>Math.max(n,new Date(a.initiatedAt).getTime()),0);
 const detached=handoffs.filter(h=>['connected','reserved','ringing','accepted','connecting','unconfirmed','retry_pending'].includes(h.status)&&!active.some(a=>a.loanId===h.loanId)).length;
 return {active:active.length+detached,available:Math.max(0,config.DIALER_MAX_CONCURRENT_CALLS-active.length-detached),paced:now.getTime()-latest>=config.DIALER_MIN_INTERVAL_SECONDS*1000};
}
export function rankCampaignContacts(items:any[]){return items.sort((a,b)=>Number(!!b.callback)-Number(!!a.callback)||(a.manualRank??Number.MAX_SAFE_INTEGER)-(b.manualRank??Number.MAX_SAFE_INTEGER)||(b.risk??-1)-(a.risk??-1)||(b.days??Number.MAX_SAFE_INTEGER)-(a.days??Number.MAX_SAFE_INTEGER)||Number(b.ptpToday)-Number(a.ptpToday)||a.member.id.localeCompare(b.member.id));}

export async function startAutomaticCampaign(id:string){
 if(!/^[0-9a-f-]{36}$/i.test(id))return {success:false,error:'Select a valid campaign.'};
 const camp=await db.query.campaigns.findFirst({where:(c,{eq})=>eq(c.id,id)});
 if(!camp||['archived','completed'].includes(camp.status))return {success:false,error:'This campaign cannot be started.'};
 const settings=await OperationalSettingsService.getSettings();
 if(!settings.effective.outboundCalls)return {success:false,error:'Select Telephone calls before starting real automatic calls.'};
 if(!config.CAMPAIGN_AUTODISPATCH_ENABLED)return {success:false,error:'Automatic calling is disabled by deployment configuration (CAMPAIGN_AUTODISPATCH_ENABLED).'};
 const member=await db.query.campaignMembers.findFirst({where:(m,{and,eq})=>and(eq(m.campaignId,id),eq(m.status,'active'))});
 if(!member)return {success:false,error:'Enroll an active account before starting this campaign.'};
 await OperationalSettingsService.updateSettings({campaignAutodispatchEnabled:true},'campaign_operator');
 const [campaign]=await db.update(campaigns).set({status:'running',updatedAt:new Date()}).where(eq(campaigns.id,id)).returning();
 await db.insert(stateChangeLog).values({fieldName:'campaign_automatic_calling_started',previousValue:camp.status,newValue:{campaignId:id,status:'running',maxConcurrentCalls:config.DIALER_MAX_CONCURRENT_CALLS},changedBy:'campaign_operator'});
 return {success:true,campaign,message:'Automatic calling enabled. The background worker calls due eligible contacts; this response does not assert a call was placed.'};
}

/** No timers on import. Only startJobs invokes tick; tests replace the provider. */
export class CampaignDialer {
 static busy=false;
 static heartbeat={lastPolledAt:null as string|null,lastResult:'not_started',lastAttemptId:null as string|null,blockedContacts:[] as {campaignId:string;phoneEnding:string;reason:string}[]};
 static async tick(now=new Date()){
  if(this.busy)return;this.busy=true;this.heartbeat.lastPolledAt=now.toISOString();
  try{
   const settings=await OperationalSettingsService.getSettings();
   if(!settings.effective.outboundCalls||!settings.effective.campaignAutodispatch){this.heartbeat.lastResult='disabled';return;}
   const snapshot=await loadEligibilitySnapshot();
   const capacity=dialerCapacity(snapshot.attempts,now,await db.query.humanHandoffs.findMany());
   if(!capacity.available||!capacity.paced){this.heartbeat.lastResult='waiting_for_capacity_or_pacing';return;}
   this.heartbeat.blockedContacts=[];
   const camps=snapshot.campaigns.filter(c=>['running','ready','active'].includes(c.status));
   const orders=new Map(await Promise.all(camps.map(async c=>[c.id,await campaignQueueOrder(c.id)] as const)));
   const [members,ptps]=await Promise.all([db.query.campaignMembers.findMany(),db.query.ptpCommitments.findMany()]);
   const dueCallback=(m:any)=>snapshot.callbacks.find(c=>c.loanId===m.loanId&&c.status==='scheduled'&&isAutomaticBorrowerCallback(c)&&c.callbackScheduledDatetime<=now&&(!c.phoneNumberId||c.phoneNumberId===m.selectedPhoneNumberId));
   const candidates=rankCampaignContacts(members.filter(m=>m.status==='active'&&camps.some(c=>c.id===m.campaignId&&(c.status==='running'||!!dueCallback(m)))&&(!m.nextContactAt||m.nextContactAt<=now||dueCallback(m))).map(member=>{
    const loan=snapshot.loans.find(l=>l.id===member.loanId);const phone=snapshot.phones.find(p=>p.id===member.selectedPhoneNumberId&&p.loanId===member.loanId)||snapshot.phones.find(p=>p.loanId===member.loanId&&p.isPrimary);
    return {member,loan,phone,manualRank:queueRank(orders.get(member.campaignId)||[],member.id),callback:dueCallback(member),risk:loan?.priorityScore==null?null:Number(loan.priorityScore),days:member.lastContactAt?Math.floor((now.getTime()-member.lastContactAt.getTime())/86400000):null,ptpToday:!!phone?.timezoneIana&&ptps.some(p=>p.loanId===member.loanId&&p.status==='pending'&&String(p.promisedDate).slice(0,10)===localDate(now,phone.timezoneIana!))};
   }));
   const retryHolds=await db.query.humanEscalations.findMany({where:(h,{eq})=>eq(h.reason,'RETRY_EXHAUSTED')});
   for(const item of candidates){
    if(retryHolds.some(h=>h.loanId===item.loan?.id&&!['resolved','closed'].includes(h.status)))continue;
    if(!item.loan||!item.phone)continue;
    if(snapshot.callbacks.some(c=>c.loanId===item.loan!.id&&c.status==='scheduled'&&!isAutomaticBorrowerCallback(c)&&c.sourceType!=='QA_SCENARIO'))continue;
    const camp=camps.find(c=>c.id===item.member.campaignId)!;
    let ctx;try{ctx=await evaluateContact(item.loan.id,camp.id,item.phone.id,'telephone',now,undefined,snapshot);}catch{continue;}
    if(!ctx.evaluation.eligible){this.heartbeat.blockedContacts.push({campaignId:camp.id,phoneEnding:item.phone.phoneE164.slice(-4),reason:ctx.evaluation.reason||ctx.evaluation.finalResult});continue;}
    const team=await authorizedTelephoneContact(ctx.loan,ctx.phone,ctx.campaign);
    if(!team&&(!config.PRODUCTION_CALLS_ENABLED||!(await DestinationRegistryService.isDestinationVerified(ctx.phone.phoneE164))))continue;
    const approval=await TelephoneDestinationPolicy.check(ctx.phone.phoneE164);
    if(!approval.permitted){this.heartbeat.blockedContacts.push({campaignId:camp.id,phoneEnding:item.phone.phoneE164.slice(-4),reason:approval.message});continue;}
    const canonical=await VapiClient.getAssistant();
    if(!canonical.ok||!canonical.data.model){this.heartbeat.lastResult='assistant_unavailable';return;}
    if(!config.VAPI_PHONE_NUMBER_ID&&!(config.TWILIO_VOICE_NUMBER&&config.TWILIO_ACCOUNT_SID&&config.TWILIO_AUTH_TOKEN)){this.heartbeat.lastResult='outbound_number_missing';return;}
    // Serialize reservations across server replicas; re-read gates, state and capacity.
    const reserved=await db.transaction(async tx=>{
     await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext('campaign-autodialer-reservation'))`);
     const [freshCamp,freshMember,attempts]=await Promise.all([tx.query.campaigns.findFirst({where:(c,{eq})=>eq(c.id,camp.id)}),tx.query.campaignMembers.findFirst({where:(m,{eq})=>eq(m.id,item.member.id)}),tx.query.callAttempts.findMany()]);
     const controls=await OperationalSettingsService.getSettings();const capacity=dialerCapacity(attempts,now,await tx.query.humanHandoffs.findMany());
     if((!freshCamp||!(freshCamp.status==='running'||item.callback&&['ready','active'].includes(freshCamp.status)))||freshMember?.status!=='active'||freshMember.nextContactAt&&freshMember.nextContactAt>now&&!item.callback||freshMember.selectedPhoneNumberId&&freshMember.selectedPhoneNumberId!==ctx.phone.id||!controls.effective.outboundCalls||!controls.effective.campaignAutodispatch||!capacity.available||!capacity.paced)return null;
     await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${ctx.loan.id}))`);
     if(item.callback){const cb=await tx.query.callbacks.findFirst({where:(c,{eq})=>eq(c.id,item.callback!.id)});if(cb?.status!=='scheduled'||!isAutomaticBorrowerCallback(cb)||cb.callbackScheduledDatetime>now)return null;}
     if(attempts.some(a=>a.loanId===ctx.loan.id&&!a.endedAt&&activeDialStatuses.includes(a.callStatus)))return null;
     const fresh=await evaluateContact(ctx.loan.id,camp.id,ctx.phone.id,'telephone',now);
     if(!fresh.evaluation.eligible)return null;
     const [attempt]=await tx.insert(callAttempts).values({loanId:ctx.loan.id,campaignId:camp.id,borrowerId:ctx.borrower?.id,phoneNumberId:ctx.phone.id,referenceNumber:`AUTO-${crypto.randomUUID()}`,callStatus:'dispatch_requested',callMode:team?'OWNER_AUTHORIZED_TEST':'NORMAL_DIAL',initiationSource:'CAMPAIGN_AUTODIALER',dialedPhoneE164:ctx.phone.phoneE164,selectedPhoneSnapshot:{authorization:team?'Operator explicitly started this confirmed team campaign; Twilio recipient verification passed.':'Servicing gates and destination authorization passed.',campaignMemberId:item.member.id}}).returning();
     const [session]=await tx.insert(conversationSessions).values({sessionId:`BROWSER-${crypto.randomUUID()}`,loanId:ctx.loan.id,campaignId:camp.id,borrowerId:ctx.borrower?.id,phoneNumberId:ctx.phone.id,transportType:'PSTN',sourceProvenance:isBrowserTestAccount(ctx.loan)?'browser_account_test':'live_telephone',participantContext:{authorizedTelephoneAttemptId:attempt.id}}).returning();
     return {attempt,session};
    });
    if(!reserved)continue;
    const {attempt,session}=reserved;this.heartbeat.lastAttemptId=attempt.id;
    const policy=browserPracticePolicy(canonical.data.model);const callback=`${new URL(config.PUBLIC_BASE_URL).origin}/api/v1/webhooks/browser/${session.sessionId}/${signBrowserSession(session.sessionId)}`;
    const payload:any={assistantId:config.VAPI_ASSISTANT_ID,customer:{number:ctx.phone.phoneE164,name:ctx.borrower?`${ctx.borrower.firstName} ${ctx.borrower.lastName}`:'Borrower'},assistantOverrides:{firstMessage:policy.firstMessage,firstMessageMode:policy.firstMessageMode,startSpeakingPlan:policy.startSpeakingPlan,artifactPlan:policy.artifactPlan,monitorPlan:{controlEnabled:true,controlAuthenticationEnabled:true},server:{url:callback},serverMessages:['tool-calls','end-of-call-report','status-update','speech-update','transcript','user-interrupted'],variableValues:{loan_id:ctx.loan.id,borrower_id:ctx.borrower?.id,borrower_first_name:ctx.borrower?.firstName,borrower_last_name:ctx.borrower?.lastName,servicer_legal_name:'Mortgage Servicing',recording_disclosure_text:'This conversation is being recorded.',recording_consent_required:'true',callAttemptId:session.sessionId,browser_session_id:session.sessionId,interaction_reference:attempt.referenceNumber},model:{...canonical.data.model,messages:policy.modelMessages,tools:browserTools(callback)}}};
    if(config.VAPI_PHONE_NUMBER_ID)payload.phoneNumberId=config.VAPI_PHONE_NUMBER_ID;else payload.phoneNumber={twilioPhoneNumber:config.TWILIO_VOICE_NUMBER,twilioAccountSid:config.TWILIO_ACCOUNT_SID,twilioAuthToken:config.TWILIO_AUTH_TOKEN};
    try{
     const [latestCamp,latestMember]=await Promise.all([db.query.campaigns.findFirst({where:(c,{eq})=>eq(c.id,camp.id)}),db.query.campaignMembers.findFirst({where:(m,{eq})=>eq(m.id,item.member.id)})]);
     const latestSettings=await OperationalSettingsService.getSettings();
     if(latestCamp?.status!=='running'||latestMember?.status!=='active'||latestMember.selectedPhoneNumberId&&latestMember.selectedPhoneNumberId!==ctx.phone.id||!latestSettings.effective.outboundCalls||!latestSettings.effective.campaignAutodispatch)throw Object.assign(new Error('Campaign stopped before provider dispatch.'),{definitive:true});
     const final=await evaluateContact(ctx.loan.id,camp.id,ctx.phone.id,'telephone',new Date(),attempt.id);
     if(!final.evaluation.eligible)throw Object.assign(new Error(final.evaluation.reason||'Contact blocked at dispatch.'),{definitive:true});
     if(item.callback){const cb=await db.query.callbacks.findFirst({where:(c,{eq})=>eq(c.id,item.callback!.id)});if(cb?.status!=='scheduled'||cb.callbackScheduledDatetime>new Date())throw Object.assign(new Error('Callback was cancelled or rescheduled before dispatch.'),{definitive:true});}
     const result=await campaignProvider.create(payload);
     await db.update(callAttempts).set({vapiCallId:result.id,callStatus:'provider_accepted'}).where(eq(callAttempts.id,attempt.id));
     await db.update(conversationSessions).set({vapiCallId:result.id}).where(eq(conversationSessions.id,session.id));
     const nextContact=new Date(now.getTime()+(Math.max(camp.cooldownHours,4,item.member.contactCadenceDays*24)+(ctx.loan.contactAttemptCount%3))*3600000);
     await db.update(campaignMembers).set({lastContactAt:now,nextContactAt:nextContact,updatedAt:now}).where(eq(campaignMembers.id,item.member.id));
     if(item.callback){await db.update(callbacks).set({status:'dispatched'}).where(eq(callbacks.id,item.callback.id));await db.update(scheduledJobs).set({status:'dispatched',resultingCallAttemptId:attempt.id,dispatchedAt:now,updatedAt:now}).where(eq(scheduledJobs.callbackId,item.callback.id));}
     await db.update(loans).set({contactAttemptCount:sql`${loans.contactAttemptCount}+1`,lastContactDate:now,updatedAt:now}).where(eq(loans.id,ctx.loan.id));
     await db.insert(stateChangeLog).values({loanId:ctx.loan.id,sessionId:session.sessionId,fieldName:'campaign_automatic_call_requested',newValue:{campaignId:camp.id,attemptId:attempt.id,providerCallId:result.id},changedBy:'campaign_autodialer'});
     this.heartbeat.lastResult='provider_accepted';
    }catch(error:any){
     const definitive=error.definitive===true;
     await db.update(callAttempts).set({callStatus:definitive?'tech_failure':'dispatch_unconfirmed',isTechnicalFailure:definitive,failureDetail:error.message,...(definitive?{endedAt:new Date()}:{} )}).where(eq(callAttempts.id,attempt.id));
     await db.update(conversationSessions).set({sessionStatus:'failed',...(definitive?{endedAt:new Date()}:{}),updatedAt:new Date()}).where(eq(conversationSessions.id,session.id));
     await db.update(campaignMembers).set({status:'paused',updatedAt:new Date()}).where(and(eq(campaignMembers.id,item.member.id),eq(campaignMembers.status,'active')));
     this.heartbeat.lastResult=definitive?'provider_rejected_review_required':'dispatch_unconfirmed_review_required';
    }
    return; // At most one initiation per poll, even with a larger capacity ceiling.
   }
   this.heartbeat.lastResult='no_due_eligible_contacts';
  }finally{this.busy=false;}
 }
}
