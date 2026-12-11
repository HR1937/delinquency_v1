import {db} from '../../db/client';
import {stateChangeLog} from '../../db/schema';

/** Servicing inbox only: these human callback requests are never automatic borrower dials. */
export async function urgentServicingRequests(){
 const [callbacks,loans,borrowers,reads]=await Promise.all([
  db.query.callbacks.findMany({where:(c,{and,eq})=>and(eq(c.sourceType,'SPECIALIST_CALLBACK'),eq(c.status,'scheduled'))}),
  db.query.loans.findMany(),db.query.borrowers.findMany(),
  db.query.stateChangeLog.findMany({where:(s,{eq})=>eq(s.fieldName,'urgent_servicing_read')}),
 ]);
 return callbacks.map(cb=>{
  const fingerprint=JSON.stringify([cb.callbackScheduledDatetime.toISOString(),cb.callbackTimezoneIana,cb.humanReadableNote]);
  return {id:cb.id,loanId:cb.loanId,loan:loans.find(l=>l.id===cb.loanId),borrower:borrowers.find(b=>b.loanId===cb.loanId&&b.isPrimary),
   requestedAt:cb.callbackRequestedAt,requestedTime:cb.callbackScheduledDatetime,timezone:cb.callbackTimezoneIana,
   summary:cb.humanReadableNote||'Borrower requested a specialist callback.',fingerprint,
   unread:!reads.some(r=>(r.newValue as any)?.notificationId===cb.id&&(r.newValue as any)?.fingerprint===fingerprint),
   instruction:'Human servicing team must call the borrower at the requested time. The automated dialer will not execute this specialist request. Staff attendance is not confirmed.'};
 }).sort((a,b)=>Number(b.unread)-Number(a.unread)||a.requestedTime.getTime()-b.requestedTime.getTime());
}
export async function readUrgentServicingRequest(id:string){
 const item=(await urgentServicingRequests()).find(n=>n.id===id);if(!item)return false;
 if(item.unread)await db.insert(stateChangeLog).values({loanId:item.loanId,fieldName:'urgent_servicing_read',newValue:{notificationId:id,fingerprint:item.fingerprint},changedBy:'operator'});
 return true;
}
