import {browserBridgeConfigured} from './BrowserVoiceBridge';
import twilio from 'twilio';
import {db} from '../../db/client';
import {sql,eq} from 'drizzle-orm';
import {config} from '../../config';
import {humanEscalations,conversationSessions,stateChangeLog} from '../../db/schema';
import {TelephoneDestinationPolicy} from '../../providers/twilio/TelephoneDestinationPolicy';
import {VapiClient} from '../../providers/vapi/VapiClient';
import {sanitizeText} from '../../utils/sanitizer';

export const humanProvider={client:()=>twilio(config.TWILIO_ACCOUNT_SID,config.TWILIO_AUTH_TOKEN,{timeout:10000})};
export const handoffClient=()=>humanProvider.client();
export const handoffBase=()=>new URL(config.PUBLIC_BASE_URL).origin;
export const handoffUrl=(id:string,action:string)=>`${handoffBase()}/api/v1/webhooks/handoff/${id}/${action}`;
export function escalationPriority(reason:string){return /SAFETY|DISTRESS/i.test(reason)?1:/LEGAL|DISPUTE|DECEASED|SCRA/i.test(reason)?2:/HARDSHIP|LOSS_MITIGATION/i.test(reason)?3:4;}
/** Private staff introduction: controlled reasons, never a raw transcript or financial identifiers. */
export function staffBriefing(name:string,reason:string,notes=''){
 const borrower=sanitizeText(name).replace(/[\r\n\t]+/g,' ').replace(/\s+/g,' ').trim().slice(0,120)||'the borrower';
 const facts=`${reason} ${notes}`;
 const topic=/job[ _-]?loss|lost.{0,15}job|unemploy/i.test(facts)?'hardship assistance following a reported job loss':/medical|illness|hospital/i.test(facts)?'hardship assistance following reported medical difficulties':/SAFETY|DISTRESS/i.test(reason)?'urgent personal assistance':/HARDSHIP|LOSS_MITIGATION/i.test(reason)?'help with payment difficulties':/DISPUTE/i.test(reason)?'help with an account dispute':/LEGAL|ATTORNEY|SCRA|DECEASED/i.test(reason)?'specialist account assistance':'assistance from a human representative';
 return `Mortgage servicing transfer for ${borrower}, who needs ${topic}. The borrower is not connected to you yet. Press 1 to accept the live conversation, or 2 to decline.`;
}
export function staffAvailable(staff:any,at:Date,durationMinutes=0){
 return !!staff.isActive&&!!staff.handoffEnabled;
}
export function candidateStaff(staff:any[],borrowerNumber:string,at=new Date(),duration=0,excludeBorrower=true){
 const digits=(n:string)=>n.replace(/\D/g,'');
 return staff.filter(s=>(!excludeBorrower||digits(s.phoneE164)!==digits(borrowerNumber))&&staffAvailable(s,at,duration)).sort((a,b)=>a.routingRank-b.routingRank||a.id.localeCompare(b.id));
}
export async function getHandoff(id:string){return (await db.execute(sql`SELECT * FROM human_handoffs WHERE id=${id}`))[0] as any;}
export function handoffView(row:any){return row?{id:row.id,status:row.status,contactId:row.contact_id,expiresAt:row.expires_at,reason:row.failure_reason||null}:null;}
export async function latestHandoff(sessionId:string){return (await db.execute(sql`SELECT * FROM human_handoffs WHERE conversation_session_id=${sessionId} ORDER BY created_at DESC LIMIT 1`))[0] as any;}
export const humanAudioMode=(session:any):'browser'|'phone'=>session.transportType==='PSTN'||session.participantContext?.humanAudioMode==='phone'?'phone':'browser';

/** Ringing a person is not a successful transfer. Connection requires accepted staff + both conference legs. */
export async function startHumanHandoff(sessionId:string,reason:string,notes:string,clientOverride?:any,phoneBridgeConsent=false,spokenChoice?:{audioMode?:string;confirmed?:boolean}){
 let session=await db.query.conversationSessions.findFirst({where:(s,{eq})=>eq(s.id,sessionId)});
 if(!session?.loanId||!session.phoneNumberId||session.endedAt)throw new Error('An active account conversation is required.');
 // Protected handling survives unavailable or cancelled routing; an ordinary human request is not hardship.
 if(/HARDSHIP|LOSS_MITIGATION|SAFETY|DISPUTE|LEGAL|ATTORNEY|SCRA|DECEASED/i.test(reason))await db.update(conversationSessions).set({participantContext:sql`coalesce(${conversationSessions.participantContext},'{}'::jsonb)||'{"paymentDiscussionStopped":true}'::jsonb`}).where(eq(conversationSessions.id,session.id));
 const existing=await latestHandoff(session.id);if(existing){const contact=await db.query.qaEscalationRecipients.findFirst({where:(r,{eq})=>eq(r.id,existing.contact_id)});return {success:!['failed','unavailable','cancelled','declined','unconfirmed'].includes(existing.status),...handoffView(existing),audioMode:humanAudioMode(session),staffName:contact?.displayName,message:'Existing transfer retained with its confirmed audio choice. Do not ask the audio choice again or place a duplicate call.'};}
 if(session.transportType!=='PSTN'&&spokenChoice?.confirmed===true&&['browser','phone'].includes(spokenChoice.audioMode||'')){
  await db.transaction(async tx=>{
   await tx.execute(sql`SELECT id FROM conversation_sessions WHERE id=${session!.id} FOR UPDATE`);
   if((await tx.execute(sql`SELECT id FROM human_handoffs WHERE conversation_session_id=${session!.id}`)).length)return;
   await tx.update(conversationSessions).set({participantContext:sql`coalesce(${conversationSessions.participantContext},'{}'::jsonb)||${JSON.stringify({humanAudioMode:spokenChoice.audioMode,humanPhoneConsent:spokenChoice.audioMode==='phone',humanAudioChoiceSource:'borrower_voice'})}::jsonb`}).where(eq(conversationSessions.id,session!.id));
  });
  session=(await db.query.conversationSessions.findFirst({where:(s,{eq})=>eq(s.id,sessionId)}))!;
 }
 if(session.transportType!=='PSTN'&&session.participantContext?.requireHumanAudioChoice===true&&!['browser','phone'].includes(session.participantContext?.humanAudioMode))return {success:false,status:'choice_required',code:'TRANSFER_AUDIO_CHOICE_REQUIRED',message:'No call was made. Ask the borrower by voice: Would you like to keep speaking here in the browser, or continue on your saved phone? Wait for their answer, then retry with audioMode browser or phone and audioChoiceConfirmed true. No button is required. This is not representative unavailability.'};
 const phone=await db.query.phoneNumbers.findFirst({where:(p,{eq})=>eq(p.id,session.phoneNumberId!)});if(!phone)throw new Error('Conversation contact missing.');
 if(!config.TWILIO_VOICE_NUMBER||!config.TWILIO_ACCOUNT_SID||!config.TWILIO_AUTH_TOKEN)throw new Error('Telephone integration is not configured.');
 if(session.transportType!=='PSTN'&&humanAudioMode(session)==='phone'){
  if(session.participantContext?.humanPhoneConsent!==true)return {success:false,code:'PHONE_CONTINUATION_NOT_AUTHORIZED',status:'unavailable',message:'Ask the borrower by voice to choose phone continuation before a borrower phone call can be made.'};
  if(!(await TelephoneDestinationPolicy.check(phone.phoneE164,clientOverride)).permitted)return {success:false,code:'BORROWER_DESTINATION_NOT_APPROVED',status:'unavailable',message:'The borrower telephone destination is not approved by the provider. Nobody was called.'};
 }
 if(humanAudioMode(session)==='browser'){
  if(!browserBridgeConfigured())return {success:false,status:'unavailable',code:'BROWSER_AUDIO_NOT_CONFIGURED',message:'The browser-to-phone audio bridge is not configured. Nobody was called. Do not claim the borrower number is busy or offer to call that same number twice.'};
  const ready=(session.participantContext as any)?.browserAudioReadyAt;
  if(!ready||Date.now()-Date.parse(ready)>3600000)return {success:false,status:'unavailable',code:'BROWSER_AUDIO_NOT_READY',message:'Representative browser audio is not connected yet. Explain that the browser audio connection is not ready; do not claim staff are busy. Nobody was called.'};
 }

 let borrowerCallSid:string|null=null;
 if(session.transportType==='PSTN'){
  if(!session.vapiCallId)throw new Error('Provider call reference is missing.');
  const call=await VapiClient.getCall(session.vapiCallId);if(!call.ok||call.data.status!=='in-progress'||call.data.phoneCallProvider!=='twilio'||!/^CA[0-9a-f]{32}$/i.test(call.data.phoneCallProviderId||''))throw new Error('An active Twilio borrower call is required.');
  borrowerCallSid=call.data.phoneCallProviderId;
 }
 const roster=await db.query.qaEscalationRecipients.findMany();
 const candidates=candidateStaff(roster,phone.phoneE164,new Date(),0,humanAudioMode(session)==='phone');
 const eligible=[];for(const contact of candidates){if((await TelephoneDestinationPolicy.check(contact.phoneE164,clientOverride)).permitted)eligible.push(contact);}
 const reserved=await db.transaction(async tx=>{
  const locked=(await tx.execute(sql`SELECT * FROM conversation_sessions WHERE id=${session.id} FOR UPDATE`))[0] as any;
  if(locked.ended_at||humanAudioMode({...session,participantContext:locked.participant_context})!==humanAudioMode(session))throw new Error('Conversation or transfer audio choice changed; please retry.');
  const duplicate=(await tx.execute(sql`SELECT * FROM human_handoffs WHERE conversation_session_id=${session.id}`))[0];if(duplicate)return {duplicate};
  const [review]=await tx.insert(humanEscalations).values({loanId:session.loanId!,conversationSessionId:session.id,reason,priority:escalationPriority(reason),notes:sanitizeText(notes)}).returning();
  for(const contact of eligible){
   await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${contact.id}))`);
   const busy=await tx.execute(sql`SELECT id FROM human_handoffs WHERE contact_id=${contact.id} AND (status='connected' OR status IN ('reserved','ringing','accepted','connecting','unconfirmed') AND expires_at>now())`);
   if(busy.length)continue;
   const rows=await tx.execute(sql`INSERT INTO human_handoffs(conversation_session_id,escalation_id,contact_id,borrower_call_sid,attempted_contact_ids) VALUES(${session.id},${review.id},${contact.id},${borrowerCallSid},${JSON.stringify([contact.id])}::jsonb) RETURNING *`);
   await tx.update(humanEscalations).set({assignedContactId:contact.id,assignedTo:contact.displayName}).where(eq(humanEscalations.id,review.id));
   await tx.update(conversationSessions).set({participantContext:sql`coalesce(${conversationSessions.participantContext},'{}'::jsonb)||'{"humanHandoffPending":true}'::jsonb`}).where(eq(conversationSessions.id,session.id));
   return {row:rows[0],contact};
  }
  return {unavailable:true,reviewId:review.id};
 });
 if('duplicate'in reserved)return {success:true,...handoffView(reserved.duplicate),message:'Transfer already requested; no second call was placed.'};
 if('unavailable'in reserved)return {success:false,execution:'review_saved',escalationId:reserved.reviewId,status:'unavailable',code:!candidates.length?'NO_ENABLED_REPRESENTATIVE':!eligible.length?'STAFF_DESTINATION_NOT_APPROVED':'STAFF_BUSY',clock:servicingClock(phone.timezoneIana||'UTC'),message:!candidates.length?'No eligible representative is enabled in the human queue. Human review saved; no call placed. Ask for the preferred callback time and save a specialist callback request.':!eligible.length?'Available staff destinations are not approved by the telephone provider. No call placed; human review saved.':'Representatives are already occupied or reserved. Ask for the preferred callback time and save a specialist callback request; no live connection is confirmed.'};
 const row=reserved.row as any,client=clientOverride||handoffClient();
 try{
  await db.execute(sql`UPDATE human_handoffs SET status='ringing' WHERE id=${row.id}`);
  const call=await client.calls.create({from:config.TWILIO_VOICE_NUMBER,to:reserved.contact.phoneE164,url:handoffUrl(row.id,'offer'),method:'POST',timeout:25,statusCallback:handoffUrl(row.id,'staff-status'),statusCallbackMethod:'POST',statusCallbackEvent:['initiated','ringing','answered','completed']});
  await db.execute(sql`UPDATE human_handoffs SET human_call_sid=${call.sid},updated_at=now() WHERE id=${row.id}`);
  await db.insert(stateChangeLog).values({loanId:session.loanId,sessionId:session.sessionId,fieldName:'human_transfer_requested',newValue:{handoffId:row.id,staffName:reserved.contact.displayName,status:'ringing'},changedBy:'servicing_assistant'});
  return {success:true,id:row.id,status:'ringing',audioMode:humanAudioMode(session),staffName:reserved.contact.displayName,message:humanAudioMode(session)==='phone'?'Phone continuation confirmed. Calling the helper first for a private briefing; after acceptance the saved borrower phone is connected. Do not ask the audio choice again or claim connection before both parties join.':'Browser continuation confirmed. Only the highest-priority permitted helper phone is called; the borrower stays in the browser. Matching saved borrower/helper numbers are allowed. Do not ask the audio choice again or claim connection before both parties join.'};
 }catch(error){await db.execute(sql`UPDATE human_handoffs SET status='unconfirmed',failure_reason='Staff dial request could not be confirmed; do not repeat automatically',updated_at=now() WHERE id=${row.id}`);return {success:false,id:row.id,status:'unconfirmed',message:'The staff call could not be confirmed. No transfer is confirmed; the human review remains saved. Do not redial automatically.'};}
}

export function conferenceXml(id:string,role:'staff'|'borrower'){
 const response=new twilio.twiml.VoiceResponse();
 response.dial({timeLimit:1800}).conference({participantLabel:role,startConferenceOnEnter:role==='borrower',endConferenceOnExit:true,beep:false,maxParticipants:2,record:'do-not-record',statusCallback:handoffUrl(id,'conference-status'),statusCallbackMethod:'POST',statusCallbackEvent:['start','end','join','leave']},`servicing-${id}`);
 return response.toString();
}
export async function cancelHandoff(row:any,clientOverride?:any,endConversation=false,reason='Application cancelled the human connection'){
 if(!row||['completed','cancelled','failed','declined','unavailable'].includes(row.status))return;
 await db.execute(sql`UPDATE human_handoffs SET status='cancelled',failure_reason=${reason},updated_at=now() WHERE id=${row.id}`);
 await db.update(conversationSessions).set({participantContext:sql`coalesce(${conversationSessions.participantContext},'{}'::jsonb)-'humanHandoffPending'`}).where(eq(conversationSessions.id,row.conversation_session_id));
 const client=clientOverride||handoffClient();
 const session=await db.query.conversationSessions.findFirst({where:(s,{eq})=>eq(s.id,row.conversation_session_id)});
 const endBorrower=endConversation||session?.transportType!=='PSTN'||['accepted','connecting','connected'].includes(row.status);
 for(const sid of [row.human_call_sid,...(endBorrower?[row.borrower_call_sid]:[])].filter(Boolean))await client.calls(sid).update({status:'completed'}).catch(()=>{});
}

export async function notifyHandoffFailure(row:any,announcement?:string){
 try{const session=await db.query.conversationSessions.findFirst({where:(s,{eq})=>eq(s.id,row.conversation_session_id)});if(!session?.vapiCallId||session.endedAt)return;const result=await VapiClient.getCall(session.vapiCallId);if(!result.ok||result.data.status!=='in-progress'||!result.data.monitor?.controlUrl)return;const url=new URL(result.data.monitor.controlUrl);if(url.protocol!=='https:'||!url.hostname.endsWith('.vapi.ai'))return;
 await fetch(url,{method:'POST',headers:{'Content-Type':'application/json',Authorization:`Bearer ${config.VAPI_PUBLIC_KEY}`},body:JSON.stringify(announcement?{type:'say',content:'Just one more moment. I am trying the next representative.'}:{type:'add-message',message:{role:'system',content:'The backend confirms that the requested human connection did not complete. Tell the caller truthfully and offer to check a specialist callback at their preferred time using specialist true. Do not claim any appointment or staff attendance. Confirm only the saved callback request.'},triggerResponseEnabled:true}),signal:AbortSignal.timeout(5000)});
 }catch{/* Stored status and the operator UI retain the failure even if the active audio control is unavailable. */}
}

/** A specialist callback is a real staff reservation, not an unsupported promise of availability. */
export async function reserveSpecialist(tx:any,session:any,at:Date){
 const phone=await tx.query.phoneNumbers.findFirst({where:(p:any,{eq}:any)=>eq(p.id,session.phoneNumberId)});
 const roster=await tx.query.qaEscalationRecipients.findMany();
 for(const contact of candidateStaff(roster,phone.phoneE164,at,15)){
  await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${contact.id}))`);
  const end=new Date(at.getTime()+15*60000);
  const overlap=await tx.execute(sql`SELECT id FROM specialist_bookings WHERE contact_id=${contact.id} AND status='reserved' AND starts_at<${end.toISOString()} AND ends_at>${at.toISOString()}`);
  if(overlap.length)continue;
  const rows=await tx.execute(sql`INSERT INTO specialist_bookings(contact_id,conversation_session_id,starts_at,ends_at) VALUES(${contact.id},${session.id},${at.toISOString()},${end.toISOString()}) RETURNING id`);
  return {bookingId:rows[0].id,contactId:contact.id,name:contact.displayName};
 }
 throw new Error('No servicing representative has a free configured slot at that time. Ask for a different preferred time; no callback was confirmed.');
}

/** An ended AI call must not leave a representative ringing. Accepted transfers own their phone legs. */
export async function cancelPendingHandoff(sessionId:string){
 const row=await latestHandoff(sessionId);
 if(row&&['reserved','ringing','retry_pending'].includes(row.status))await cancelHandoff(row,undefined,true,'Assistant session ended before the representative accepted');
}

export function servicingClock(timezone:string,now=new Date()){
 const date=new Intl.DateTimeFormat('en-CA',{timeZone:timezone,year:'numeric',month:'2-digit',day:'2-digit'}).format(now);
 const tomorrow=new Date(date+'T12:00:00Z');tomorrow.setUTCDate(tomorrow.getUTCDate()+1);
 return {nowUtc:now.toISOString(),timezone,localDate:date,tomorrowDate:tomorrow.toISOString().slice(0,10),localDateTime:new Intl.DateTimeFormat('en-GB',{timeZone:timezone,dateStyle:'full',timeStyle:'short'}).format(now)};
}
/** Compatibility name: resolves a requested local callback time, never staff availability. */
export async function specialistAvailability(session:any,options:{relativeDay?:string;localTime?:string}={},now=new Date()){
 const phone=await db.query.phoneNumbers.findFirst({where:(p,{eq})=>eq(p.id,session.phoneNumberId)});
 if(!phone?.timezoneIana)throw new Error('Borrower timezone is missing.');
 const clock=servicingClock(phone.timezoneIana,now),slots:any[]=[];
 if(options.localTime&&!/^([01]\d|2[0-3]):[0-5]\d$/.test(options.localTime))throw new Error('Use a valid local time HH:mm.');
 if(options.localTime){
  const target=options.relativeDay==='tomorrow'?clock.tomorrowDate:clock.localDate;
  const dateFormat=new Intl.DateTimeFormat('en-CA',{timeZone:phone.timezoneIana,year:'numeric',month:'2-digit',day:'2-digit'});
  const timeFormat=new Intl.DateTimeFormat('en-GB',{timeZone:phone.timezoneIana,hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
  for(let t=Math.floor(now.getTime()/60000)*60000+60000;t<=now.getTime()+48*3600000;t+=60000){
   const at=new Date(t);
   if(dateFormat.format(at)===target&&timeFormat.format(at)===options.localTime){slots.push({scheduledDatetime:at.toISOString(),timezone:phone.timezoneIana,localDate:target,localTime:options.localTime});break;}
  }
 }
 return {success:true,clock,slots,reserved:false,availabilityConfirmed:false,message:slots.length?'Requested local time resolved. No staff calendar checked and no appointment reserved. Save with schedule_callback, then confirm only the callback request.':'No future requested local time resolved. Ask for the preferred time if missing; otherwise clarify whether the caller means today or another date. Do not invent staff unavailability or a next available slot.'};
}

/** Advance only on a confirmed unanswered/busy/declined leg; uncertain requests never redial. */
export async function advanceHumanQueue(previous:any){
 const session=await db.query.conversationSessions.findFirst({where:(s,{eq})=>eq(s.id,previous.conversation_session_id)});
 if(!session||session.endedAt)return false;
 const phone=await db.query.phoneNumbers.findFirst({where:(p,{eq})=>eq(p.id,session.phoneNumberId!)});
 if(!phone?.isActive||phone.dnc)return false;
 const stops=await db.query.dncRecords.findMany({where:(d,{and,eq})=>and(eq(d.loanId,session.loanId!),eq(d.isActive,true))});if(stops.some(d=>['account','both'].includes(d.scope)||d.phoneNumberId===phone.id))return false;
 const roster=candidateStaff(await db.query.qaEscalationRecipients.findMany(),phone.phoneE164,new Date(),0,humanAudioMode(session)==='phone');
 const tried=new Set([...(previous.attempted_contact_ids||[]),previous.contact_id]);
 for(const contact of roster.filter(c=>!tried.has(c.id))){
  if(!(await TelephoneDestinationPolicy.check(contact.phoneE164)).permitted)continue;
  const claimed=await db.transaction(async tx=>{
   await tx.execute(sql`SELECT id FROM human_handoffs WHERE id=${previous.id} FOR UPDATE`);
   const fresh=(await tx.execute(sql`SELECT * FROM human_handoffs WHERE id=${previous.id}`))[0] as any;
   if(!fresh||!['unavailable','declined','retry_pending'].includes(fresh.status)||fresh.human_call_sid!==previous.human_call_sid)return false;
   await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${contact.id}))`);
   const busy=await tx.execute(sql`SELECT id FROM human_handoffs WHERE id<>${previous.id} AND contact_id=${contact.id} AND (status='connected' OR status IN ('reserved','ringing','accepted','connecting','retry_pending','unconfirmed') AND expires_at>now())`);
   if(busy.length)return false;
   await tx.execute(sql`UPDATE human_handoffs SET contact_id=${contact.id},attempted_contact_ids=${JSON.stringify([...tried,contact.id])}::jsonb,status='retry_pending',failure_reason='Trying the next representative after no answer, busy or decline',expires_at=now()+interval '3 minutes',updated_at=now() WHERE id=${previous.id}`);
   await tx.update(humanEscalations).set({assignedContactId:contact.id,assignedTo:contact.displayName,updatedAt:new Date()}).where(eq(humanEscalations.id,previous.escalation_id));return true;
  });
  if(!claimed)continue;
  await notifyHandoffFailure(previous,'The previous representative was busy, did not answer or declined. Tell the borrower: Just one more moment, I am trying the next representative. Do not offer a callback yet; the backend is calling the next person now.');
  const ready=await db.execute(sql`UPDATE human_handoffs SET status='ringing',human_call_sid=NULL,updated_at=now() WHERE id=${previous.id} AND status='retry_pending' RETURNING id`);
  if(!ready.length)return false;
  try{const call=await handoffClient().calls.create({from:config.TWILIO_VOICE_NUMBER,to:contact.phoneE164,url:handoffUrl(previous.id,'offer'),method:'POST',timeout:25,statusCallback:handoffUrl(previous.id,'staff-status'),statusCallbackMethod:'POST',statusCallbackEvent:['initiated','ringing','answered','completed']});await db.execute(sql`UPDATE human_handoffs SET human_call_sid=${call.sid},updated_at=now() WHERE id=${previous.id} AND status='ringing' AND human_call_sid IS NULL`);}
  catch{await db.execute(sql`UPDATE human_handoffs SET status='unconfirmed',failure_reason='Next staff dial could not be confirmed; automatic retries stopped',updated_at=now() WHERE id=${previous.id}`);}
  return true;
 }
 return false;
}
