import {browserVoiceToken,browserIdentity} from '../domain/escalation/BrowserVoiceBridge';
import {Hono} from 'hono';
import twilio from 'twilio';
import {db} from '../db/client';
import {sql,eq} from 'drizzle-orm';
import {config} from '../config';
import {requireOperatorAuth} from '../utils/security';
import {humanEscalations,conversationSessions} from '../db/schema';
import {getHandoff,latestHandoff,handoffView,startHumanHandoff,cancelHandoff,conferenceXml,handoffUrl,handoffBase,handoffClient,notifyHandoffFailure,advanceHumanQueue,staffBriefing} from '../domain/escalation/HumanHandoff';

export const handoffRoutes=new Hono();handoffRoutes.use('*',requireOperatorAuth);
handoffRoutes.get('/sessions/:id/browser-token',async c=>{
 const session=await db.query.conversationSessions.findFirst({where:(s,{eq})=>eq(s.id,c.req.param('id'))});
 if(!session||session.transportType==='PSTN'||session.endedAt)return c.json({error:'Active browser conversation required'},409);
 try{return c.json({token:browserVoiceToken(session.id)},{headers:{'Cache-Control':'no-store'}});}catch(e){return c.json({error:(e as Error).message},503);}
});
handoffRoutes.post('/sessions/:id/browser-ready',async c=>{
 const session=await db.query.conversationSessions.findFirst({where:(s,{eq})=>eq(s.id,c.req.param('id'))});if(!session||session.endedAt||session.transportType==='PSTN')return c.json({error:'Active browser conversation required'},409);
 await db.update(conversationSessions).set({participantContext:sql`coalesce(${conversationSessions.participantContext},'{}'::jsonb)||${JSON.stringify({browserAudioReadyAt:new Date().toISOString()})}::jsonb`}).where(eq(conversationSessions.id,session.id));return c.json({success:true});
});
handoffRoutes.get('/sessions/:id',async c=>{const row=await latestHandoff(c.req.param('id'));if(!row){const session=await db.query.conversationSessions.findFirst({where:(s,{eq})=>eq(s.id,c.req.param('id'))});return c.json({handoff:null,sessionActive:!!session&&!session.endedAt});}const contact=await db.query.qaEscalationRecipients.findFirst({where:(r,{eq})=>eq(r.id,row.contact_id)});return c.json({handoff:{...handoffView(row),staffName:contact?.displayName}});});
handoffRoutes.post('/sessions/:id',async c=>{try{const b=await c.req.json();return c.json(await startHumanHandoff(c.req.param('id'),b.reason||'HUMAN_REQUESTED',b.notes||'Operator requested live handoff',undefined,b.phoneBridgeConsent===true));}catch(e){return c.json({error:(e as Error).message},422);}});
handoffRoutes.post('/:id/cancel',async c=>{const body=await c.req.json().catch(()=>({}));await cancelHandoff(await getHandoff(c.req.param('id')),undefined,body.endConversation===true);return c.json({success:true});});
export const handoffWebhooks=new Hono();
handoffWebhooks.use('*',async(c,next)=>{
 const body=await c.req.parseBody();const url=handoffBase()+new URL(c.req.url).pathname;
 if(!config.TWILIO_AUTH_TOKEN||body.AccountSid!==config.TWILIO_ACCOUNT_SID||!twilio.validateRequest(config.TWILIO_AUTH_TOKEN,c.req.header('x-twilio-signature')||'',url,body as Record<string,string>))return c.text('Invalid provider signature',401);
 c.set('handoffBody' as never,body as never);return next();
});
handoffWebhooks.post('/:id/:action',async c=>{
 const id=c.req.param('id'),action=c.req.param('action');if(!/^[0-9a-f-]{36}$/i.test(id))return c.text('Not found',404);
 const row=await getHandoff(id),body=c.get('handoffBody' as never) as any;if(!row)return c.text('Not found',404);
 const response=new twilio.twiml.VoiceResponse();
 if(action==='conference-status'){
  if(body.FriendlyName!==`servicing-${id}`||row.conference_sid&&row.conference_sid!==body.ConferenceSid)return c.text('Conference mismatch',403);
  const event=body.StatusCallbackEvent;
  if(event==='participant-join'&&![row.human_call_sid,row.borrower_call_sid].includes(body.CallSid))return c.text('Unexpected participant',403);
  if(['completed','cancelled','declined','failed','unavailable'].includes(row.status))return c.text('OK');
  if(event==='participant-join'){
   if(!['accepted','connecting','connected'].includes(row.status))return c.text('Handoff not accepted',409);
   if(body.CallSid===row.human_call_sid)await db.execute(sql`UPDATE human_handoffs SET human_joined_at=coalesce(human_joined_at,now()),conference_sid=${String(body.ConferenceSid)},updated_at=now() WHERE id=${id}`);
   if(body.CallSid===row.borrower_call_sid)await db.execute(sql`UPDATE human_handoffs SET borrower_joined_at=coalesce(borrower_joined_at,now()),conference_sid=${String(body.ConferenceSid)},updated_at=now() WHERE id=${id}`);
   const fresh=await getHandoff(id);if(fresh.human_joined_at&&fresh.borrower_joined_at){await db.execute(sql`UPDATE human_handoffs SET status='connected',updated_at=now() WHERE id=${id}`);await db.update(humanEscalations).set({status:'in_progress',updatedAt:new Date()}).where(eq(humanEscalations.id,row.escalation_id));}
  }
  if(event==='conference-end'||event==='participant-leave')await db.execute(sql`UPDATE human_handoffs SET status=CASE WHEN status='connected' THEN 'completed' ELSE 'failed' END,updated_at=now() WHERE id=${id}`);
  return c.text('OK');
 }
 if(action==='borrower-status'){if(row.borrower_call_sid&&body.CallSid!==row.borrower_call_sid)return c.text('Call mismatch',403);if(['busy','no-answer','failed','canceled','completed'].includes(body.CallStatus)&&!['connected','completed','cancelled'].includes(row.status)){await db.execute(sql`UPDATE human_handoffs SET status='failed',failure_reason='Borrower telephone leg did not connect',updated_at=now() WHERE id=${id}`);if(row.human_call_sid)await handoffClient().calls(row.human_call_sid).update({status:'completed'}).catch(()=>{});}return c.text('OK');}
 if(!row.human_call_sid&&['offer','staff-status'].includes(action)){const contact=await db.query.qaEscalationRecipients.findFirst({where:(r,{eq})=>eq(r.id,row.contact_id)});if(body.To!==contact?.phoneE164||body.From!==config.TWILIO_VOICE_NUMBER)return c.text('Call target mismatch',403);await db.execute(sql`UPDATE human_handoffs SET human_call_sid=${String(body.CallSid)} WHERE id=${id} AND human_call_sid IS NULL`);row.human_call_sid=String(body.CallSid);}
 if(row.human_call_sid&&body.CallSid!==row.human_call_sid)return c.text('Call mismatch',403);
 if(action==='offer'){
  if(row.expires_at&&new Date(row.expires_at)<=new Date()||!['ringing','reserved'].includes(row.status)){response.hangup();return c.body(response.toString(),200,{'Content-Type':'text/xml'});}
  const gather=response.gather({input:['dtmf'],numDigits:1,timeout:10,action:handoffUrl(id,'accept'),method:'POST',actionOnEmptyResult:true});
  const session=await db.query.conversationSessions.findFirst({where:(s,{eq})=>eq(s.id,row.conversation_session_id)});
  const borrower=session?.borrowerId?await db.query.borrowers.findFirst({where:(b,{eq})=>eq(b.id,session.borrowerId!)}):null;
  const review=await db.query.humanEscalations.findFirst({where:(e,{eq})=>eq(e.id,row.escalation_id)});
  gather.say(staffBriefing(borrower?[borrower.firstName,borrower.lastName].filter(Boolean).join(' '):'',review?.reason||'HUMAN_REQUESTED'));
  response.hangup();
 }
 if(action==='accept'){
  const currentSession=await db.query.conversationSessions.findFirst({where:(s,{eq})=>eq(s.id,row.conversation_session_id)});
  const currentPhone=currentSession?.phoneNumberId?await db.query.phoneNumbers.findFirst({where:(p,{eq})=>eq(p.id,currentSession.phoneNumberId!)}):null;
  const stops=currentSession?.loanId?await db.query.dncRecords.findMany({where:(d,{and,eq})=>and(eq(d.loanId,currentSession.loanId!),eq(d.isActive,true))}):[];
  if(!currentSession||currentSession.endedAt&&!['accepted','connecting','connected'].includes(row.status)||!currentPhone?.isActive||currentPhone.dnc||stops.some(d=>['account','both'].includes(d.scope)||d.phoneNumberId===currentPhone.id)){await db.execute(sql`UPDATE human_handoffs SET status='cancelled',failure_reason='Caller ended or contact suppression changed before acceptance',updated_at=now() WHERE id=${id}`);response.hangup();return c.body(response.toString(),200,{'Content-Type':'text/xml'});}
  if(body.Digits==='1'&&['accepted','connecting','connected'].includes(row.status))return c.body(conferenceXml(id,'staff'),200,{'Content-Type':'text/xml'});
  if(body.Digits!=='1'||!['ringing','reserved'].includes(row.status)||new Date(row.expires_at)<=new Date()){
   const declined=await db.execute(sql`UPDATE human_handoffs SET status='retry_pending',failure_reason='Representative declined or did not confirm acceptance',updated_at=now() WHERE id=${id} AND human_call_sid=${String(body.CallSid)} AND status IN ('ringing','reserved') RETURNING id`);if(!declined.length){response.hangup();return c.body(response.toString(),200,{'Content-Type':'text/xml'});}if(!await advanceHumanQueue(row)){await db.execute(sql`UPDATE human_handoffs SET status='unavailable' WHERE id=${id} AND status='retry_pending' AND human_call_sid=${String(body.CallSid)}`);void notifyHandoffFailure(row);}response.say('The conversation was not connected.');response.hangup();
  }else{
   const claimed=await db.execute(sql`UPDATE human_handoffs SET status='accepted',updated_at=now() WHERE id=${id} AND human_call_sid=${String(body.CallSid)} AND status IN ('ringing','reserved') RETURNING id`);if(!claimed.length)return c.body(conferenceXml(id,'staff'),200,{'Content-Type':'text/xml'});
   if(row.borrower_call_sid){
    try{const client=handoffClient();const caller=await client.calls(row.borrower_call_sid).fetch();if(caller.accountSid!==config.TWILIO_ACCOUNT_SID||caller.status!=='in-progress')throw new Error('Caller unavailable');await client.calls(row.borrower_call_sid).update({twiml:conferenceXml(id,'borrower')});await db.execute(sql`UPDATE human_handoffs SET status='connecting',updated_at=now() WHERE id=${id} AND status='accepted'`);}
    catch{await db.execute(sql`UPDATE human_handoffs SET status='failed',failure_reason='Borrower connection could not join the conference',updated_at=now() WHERE id=${id}`);response.say('The borrower could not be connected.');response.hangup();return c.body(response.toString(),200,{'Content-Type':'text/xml'});}
   }else{
    try{const session=await db.query.conversationSessions.findFirst({where:(s,{eq})=>eq(s.id,row.conversation_session_id)});const phone=session?.phoneNumberId?await db.query.phoneNumbers.findFirst({where:(p,{eq})=>eq(p.id,session.phoneNumberId!)}):null;if(!phone?.isActive||phone.dnc)throw new Error('Caller unavailable');const caller=await handoffClient().calls.create({from:config.TWILIO_VOICE_NUMBER,to:`client:${browserIdentity(session!.id)}`,twiml:conferenceXml(id,'borrower'),timeout:25,statusCallback:handoffUrl(id,'borrower-status'),statusCallbackMethod:'POST',statusCallbackEvent:['completed']});await db.execute(sql`UPDATE human_handoffs SET borrower_call_sid=${caller.sid},status='connecting',updated_at=now() WHERE id=${id}`);}
    catch{await db.execute(sql`UPDATE human_handoffs SET status='failed',failure_reason='Borrower telephone connection could not be started',updated_at=now() WHERE id=${id}`);response.say('The borrower could not be connected.');response.hangup();return c.body(response.toString(),200,{'Content-Type':'text/xml'});}
   }
   return c.body(conferenceXml(id,'staff'),200,{'Content-Type':'text/xml'});
  }
 }
 if(action==='staff-status'){
  if(row.status==='retry_pending')return c.text('OK');
  if(['busy','no-answer','failed','canceled','completed'].includes(body.CallStatus)&&!['connected','completed','cancelled','declined','failed'].includes(row.status)){
   const claimed=await db.execute(sql`UPDATE human_handoffs SET status=${['ringing','reserved'].includes(row.status)?'retry_pending':'unavailable'},failure_reason=${`Representative call ended: ${body.CallStatus}; no completed handoff confirmed`},updated_at=now() WHERE id=${id} AND human_call_sid=${String(body.CallSid)} AND status=${row.status} RETURNING id`);
   if(!claimed.length)return c.text('OK');
   if(row.borrower_call_sid&&(row.status==='connecting'||row.human_joined_at))await handoffClient().calls(row.borrower_call_sid).update({status:'completed'}).catch(()=>{});
   if(!['ringing','reserved'].includes(row.status)||!await advanceHumanQueue(row)){await db.execute(sql`UPDATE human_handoffs SET status='unavailable' WHERE id=${id} AND status='retry_pending' AND human_call_sid=${String(body.CallSid)}`);void notifyHandoffFailure(row);}
  }
  return c.text('OK');
 }

 return c.body(response.toString(),200,{'Content-Type':'text/xml'});
});
