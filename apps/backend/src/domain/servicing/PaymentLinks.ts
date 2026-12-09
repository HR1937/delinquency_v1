import {randomBytes,createHash} from 'node:crypto';
import {db} from '../../db/client';
import {sql} from 'drizzle-orm';
import twilio from 'twilio';
import {config} from '../../config';
import {OperationalSettingsService} from '../settings/OperationalSettingsService';
import {isReferenceAccount,isBrowserTestAccount} from '../accounts/RecordProvenance';
import {internalBrowserParticipants} from '../accounts/InternalBrowserParticipants';
import {smsMessages} from '../../db/schema';
const hash=(token:string)=>createHash('sha256').update(token).digest('hex');
export async function sendPaymentInformationLink(params:{loanId:string;phoneId:string;sessionId?:string;callAttemptId?:string;consent:boolean;amount?:number;clientMock?:any}) {
 if(params.consent!==true)throw new Error('Explicit permission to send this SMS is required.');
 if(!(await OperationalSettingsService.getSettings()).effective.sms)throw new Error('SMS is off. No message was sent.');
 const loan=await db.query.loans.findFirst({where:(l,{eq})=>eq(l.id,params.loanId)});
 const phone=await db.query.phoneNumbers.findFirst({where:(p,{eq})=>eq(p.id,params.phoneId)});
 if(!loan||!phone||phone.loanId!==loan.id||!phone.isActive||phone.dnc||loan.isBankrupt||loan.isLitigation||loan.isDeceased||loan.hasActiveDispute||loan.hasLegalTrigger||loan.isScra||loan.hasLossMitigation)throw new Error('Contact or account is suppressed. No message was sent.');
 const dnc=await db.query.dncRecords.findMany({where:(d,{and,eq})=>and(eq(d.loanId,loan.id),eq(d.isActive,true))});
 if(dnc.some(d=>['account','both'].includes(d.scope)||d.phoneNumberId===phone.id))throw new Error('Contact is suppressed. No message was sent.');
 if(isReferenceAccount(loan)){
   const participantId=loan.scenarioType?.startsWith('browser_team:')?loan.scenarioType.slice('browser_team:'.length):'';
   const participant=(await internalBrowserParticipants()).find(p=>p.id===participantId);
   const recipient=participant?await db.query.qaEscalationRecipients.findFirst({where:(r,{eq})=>eq(r.id,participant.id)}):null;
   if(!isBrowserTestAccount(loan)||!participant||recipient?.phoneE164!==phone.phoneE164)throw new Error('Only owner-confirmed team accounts may receive an explicitly requested link.');
 }else if(phone.tcpaConsent!==true||!phone.consentEvidence)throw new Error('Documented messaging authorization is required.');
 const amount=params.amount??Number(loan.totalToCure);
 if(!Number.isFinite(amount)||amount<=0||amount>Number(loan.totalToCure)||Math.abs(Math.round(amount*100)-amount*100)>0.000001)throw new Error('Use an explicit positive amount up to the recorded total to cure, with at most two decimal places.');
 if(!params.sessionId&&!params.callAttemptId)throw new Error('A verified conversation is required.');
 if(params.sessionId){const s=await db.query.conversationSessions.findFirst({where:(s,{eq})=>eq(s.id,params.sessionId!)});const ctx=s?.participantContext as any;if(!s||s.loanId!==loan.id||s.phoneNumberId!==phone.id||s.endedAt||!ctx?.browserNameVerified||ctx.recordingConsent!==true)throw new Error('Identity and recording permission must be confirmed first.');if(ctx.paymentDiscussionStopped||s.structuredDisposition==='RPC_HARDSHIP_REFERRED')throw new Error('Hardship handling must not request payment.');}
 if(params.sessionId){const active=await db.execute(sql`SELECT id FROM human_handoffs WHERE conversation_session_id=${params.sessionId} AND status IN ('reserved','ringing','retry_pending','accepted','connecting','connected','unconfirmed')`);if(active.length)throw new Error('A human connection is in progress. Cancel it successfully before resuming automated payment assistance.');}
 const base=new URL(config.PUBLIC_BASE_URL);if(base.protocol!=='https:'&&!['localhost','127.0.0.1'].includes(base.hostname))throw new Error('A public HTTPS URL is required.');
 const token=randomBytes(32).toString('base64url'),key=`${params.sessionId||params.callAttemptId}:${params.phoneId}:${amount.toFixed(2)}`;
 const rows=await db.execute(sql`INSERT INTO payment_links(token_hash,loan_id,conversation_session_id,call_attempt_id,phone_number_id,request_key,amount,expires_at,consent_recorded_at)
 VALUES(${hash(token)},${loan.id},${params.sessionId||null},${params.callAttemptId||null},${phone.id},${key},${amount.toFixed(2)},now()+interval '24 hours',now()) ON CONFLICT(request_key) DO NOTHING RETURNING id`);
 if(!rows.length){const prior=await db.execute(sql`SELECT status,provider_message_sid FROM payment_links WHERE request_key=${key}`);return {success:!!prior[0]?.provider_message_sid,status:prior[0]?.status,message:'This link request was already processed. No second message was sent.'};}
 try{
  const client=params.clientMock||twilio(config.TWILIO_ACCOUNT_SID,config.TWILIO_AUTH_TOKEN,{timeout:10000});
  const message=await client.messages.create({from:config.TWILIO_SMS_FROM_NUMBER||config.TWILIO_VOICE_NUMBER,to:phone.phoneE164,statusCallback:`${base.origin}/api/v1/webhooks/twilio/status`,body:`Mortgage Servicing: Your payment information link for USD ${amount.toFixed(2)}: ${base.origin}/pay/${token}. This page does not collect payment. Expires in 24 hours.`});
  await db.execute(sql`UPDATE payment_links SET status=${message.status||'queued'},provider_message_sid=${message.sid} WHERE id=${rows[0].id}`);
  await db.insert(smsMessages).values({loanId:loan.id,callAttemptId:params.callAttemptId||null,twilioMessageSid:message.sid,fromNumber:config.TWILIO_SMS_FROM_NUMBER||config.TWILIO_VOICE_NUMBER,toNumberMasked:phone.phoneE164.slice(-4),messageType:'payment_information_link',status:message.status||'queued',sentAt:new Date()});
  return {success:true,status:message.status||'queued',message:'SMS accepted by the messaging provider. Delivery and payment are not confirmed.'};
 }catch(error){await db.execute(sql`UPDATE payment_links SET status='unconfirmed',error='Provider request failed or timed out; reconcile before retrying' WHERE id=${rows[0].id}`);throw new Error('SMS completion is unconfirmed. Do not repeat this request; check message history.');}
}
export async function paymentInformationPage(token:string){
 if(!/^[\w-]{43}$/.test(token))return null;
 const rows=await db.execute(sql`SELECT amount,currency,expires_at FROM payment_links WHERE token_hash=${hash(token)} AND expires_at>now()`);
 if(!rows.length)return null;
 const row=rows[0];
 return `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Payment information | Mortgage Servicing</title><style>body{font:18px system-ui;background:#f1f6f7;color:#173641;margin:0;padding:8vh 24px}main{max-width:600px;margin:auto;background:white;border-radius:16px;padding:32px}strong{font-size:36px;display:block;margin:24px 0}</style><main><h1>Your payment information link</h1><p>This is a demo payment link. No payment is collected on this page.</p><p>Amount selected for this conversation:</p><strong>USD ${Number(row.amount).toFixed(2)}</strong><p>This amount does not confirm a payment, settlement, modification, or cure of delinquency. No card or bank details are requested.</p><p>The link expires 24 hours after it was issued. Contact your servicer through an independently verified channel for actual payment.</p></main></html>`;
}
