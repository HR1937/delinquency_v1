import { db } from '../../db/client';
import {reserveSpecialist} from '../escalation/HumanHandoff';
import { callbacks, scheduledJobs, stateChangeLog } from '../../db/schema';
import { eq, sql } from 'drizzle-orm';

export class CallbackInputError extends Error { constructor(message:string, public status:400|404|409=400){super(message);} }
export function callbackInstant(value:unknown) {
  if(typeof value!=='string'||!/(Z|[+-]\d{2}:\d{2})$/i.test(value)||!Number.isFinite(Date.parse(value))) throw new CallbackInputError('Use a valid ISO datetime with an explicit UTC offset.');
  return new Date(value);
}
export function callbackTimezone(value:unknown) {
  if(typeof value!=='string'||!value)throw new CallbackInputError('A borrower IANA timezone is required.');
  try{new Intl.DateTimeFormat('en',{timeZone:value}).format();}catch{throw new CallbackInputError('A valid IANA timezone is required.');}
  return value;
}
export function sameCallbackTimezone(a:string,b:string){
 const alias=(s:string)=>s==='Asia/Calcutta'?'Asia/Kolkata':s;
 try{return alias(new Intl.DateTimeFormat('en',{timeZone:alias(a)}).resolvedOptions().timeZone)===alias(new Intl.DateTimeFormat('en',{timeZone:alias(b)}).resolvedOptions().timeZone);}catch{return false;}
}
/** Called under the conversation lock; cancellation and replacement share the same transaction. */
export async function cancelSessionCallbacks(tx:any,sessionId:string,actor:string,reason:string){
 const pending=await tx.execute(sql`SELECT * FROM callbacks WHERE conversation_session_id=${sessionId} AND status='scheduled' FOR UPDATE`);
 for(const cb of pending){
  const jobs=await tx.execute(sql`SELECT id,status FROM scheduled_jobs WHERE callback_id=${cb.id} FOR UPDATE`);
  if(jobs.some((j:any)=>['running','dispatched','provider_accepted','dispatch_requested','dispatch_unconfirmed'].includes(j.status)))throw new CallbackInputError('The callback is already being dispatched; its provider state must be checked before changing it.',409);
  await tx.execute(sql`UPDATE callbacks SET status='cancelled' WHERE id=${cb.id}`);
  await tx.execute(sql`UPDATE scheduled_jobs SET status='cancelled',claimed_at=NULL,lease_expires_at=NULL,claimed_by_worker=NULL,updated_at=now() WHERE callback_id=${cb.id} AND status IN ('scheduled','claimed','awaiting_staff','blocked_at_execution','dispatch_blocked_phase3','dispatch_blocked_phase4')`);
  await tx.execute(sql`UPDATE specialist_bookings SET status='cancelled' WHERE callback_id=${cb.id} AND status='reserved'`);
  await tx.insert(stateChangeLog).values({loanId:cb.loan_id,fieldName:'callback_cancelled',previousValue:{callbackId:cb.id,due:cb.callback_scheduled_datetime,status:cb.status},newValue:{callbackId:cb.id,status:'cancelled'},reason,changedBy:actor});
 }
 if(pending.length)await tx.execute(sql`UPDATE human_escalations SET status='resolved',resolved_at=now(),updated_at=now() WHERE conversation_session_id=${sessionId} AND reason='SCHEDULED_SPECIALIST_CALLBACK' AND status NOT IN ('closed','resolved')`);
 return pending.map((cb:any)=>cb.id);
}
export async function updateCallback(id:string, body:Record<string,any>, actor:string) {
  if(!/^[0-9a-f]{8}-[0-9a-f-]{27}$/i.test(id))throw new CallbackInputError('Invalid callback identifier.');
  if(body.status!==undefined&&!['scheduled','completed','cancelled'].includes(body.status))throw new CallbackInputError('Invalid callback status.');
  const due=body.callbackScheduledDatetime===undefined?undefined:callbackInstant(body.callbackScheduledDatetime);
  const timezone=body.callbackTimezoneIana===undefined?undefined:callbackTimezone(body.callbackTimezoneIana);
  return db.transaction(async tx=>{
    await tx.execute(sql`SELECT id FROM callbacks WHERE id=${id} FOR UPDATE`);
    const cb=await tx.query.callbacks.findFirst({where:(c,{eq})=>eq(c.id,id)});
    if(!cb)throw new CallbackInputError('Callback not found',404);
    await tx.execute(sql`SELECT id FROM scheduled_jobs WHERE callback_id=${id} FOR UPDATE`);
    const jobs=await tx.query.scheduledJobs.findMany({where:(j,{eq})=>eq(j.callbackId,id)});
    if(jobs.some(j=>['dispatched','provider_accepted'].includes(j.status)))throw new CallbackInputError('A linked provider request has already been dispatched; review it before changing this callback.',409);
    if(due && body.status===undefined && cb.status!=='scheduled')throw new CallbackInputError('Choose scheduled status explicitly when reopening a completed or cancelled callback.');
    const status=body.status??cb.status;
    let assignedContactId=cb.assignedContactId;
    if(cb.assignedContactId&&status==='scheduled'&&(due||cb.status!=='scheduled')){
      const at=due??cb.callbackScheduledDatetime;if(at<=new Date())throw new CallbackInputError('Choose a future specialist appointment.');
      await tx.execute(sql`UPDATE specialist_bookings SET status='cancelled' WHERE callback_id=${id} AND status='reserved'`);
      const booking=await reserveSpecialist(tx,{id:cb.conversationSessionId,phoneNumberId:cb.phoneNumberId},at);
      assignedContactId=booking.contactId;await tx.execute(sql`UPDATE human_escalations SET assigned_contact_id=${booking.contactId},assigned_to=${booking.name},updated_at=now() WHERE conversation_session_id=${cb.conversationSessionId} AND reason='SCHEDULED_SPECIALIST_CALLBACK' AND status NOT IN ('closed','resolved')`);await tx.execute(sql`UPDATE specialist_bookings SET callback_id=${id} WHERE id=${booking.bookingId}`);
    }
    if(cb.assignedContactId&&status!=='scheduled')await tx.execute(sql`UPDATE specialist_bookings SET status=${status} WHERE callback_id=${id} AND status='reserved'`);
    const [updated]=await tx.update(callbacks).set({
      assignedContactId,...(due?{callbackScheduledDatetime:due}:{}),...(timezone?{callbackTimezoneIana:timezone}:{}),
      ...(body.humanReadableNote!==undefined?{humanReadableNote:body.humanReadableNote}:{}),status,completedAt:status==='completed'?new Date():null,
    }).where(eq(callbacks.id,id)).returning();
    // An explicit link prevents another callback on the same account from being changed.
    for(const job of jobs)await tx.update(scheduledJobs).set({
      status:status==='scheduled'?(cb.sourceType==='SPECIALIST_CALLBACK'||cb.assignedContactId?'awaiting_staff':'scheduled'):status,
      completedAt:status==='completed'?new Date():null,
      dueAtUtc:due??cb.callbackScheduledDatetime,originalTimezoneIana:timezone??cb.callbackTimezoneIana,
      ...(body.humanReadableNote!==undefined?{notes:body.humanReadableNote}:{}),
      claimedAt:null,leaseExpiresAt:null,claimedByWorker:null,blockedAtExecutionReason:null,updatedAt:new Date(),
    }).where(eq(scheduledJobs.id,job.id));
    await tx.insert(stateChangeLog).values({loanId:cb.loanId,fieldName:status==='cancelled'?'callback_cancelled':due?'callback_rescheduled':'callback_updated',
      previousValue:{callbackId:id,due:cb.callbackScheduledDatetime,status:cb.status},newValue:{callbackId:id,due:updated.callbackScheduledDatetime,status,linkedJobIds:jobs.map(j=>j.id)},changedBy:actor});
    return updated;
  });
}
