import {db} from '../../db/client';
import {stateChangeLog} from '../../db/schema';

/** Servicing inbox only: these human callback requests are never automatic borrower dials. */
export async function urgentServicingRequests(){
 const [callbacks,loans,borrowers,reads,escalations,phones]=await Promise.all([
  db.query.callbacks.findMany({where:(c,{and,eq})=>and(eq(c.sourceType,'SPECIALIST_CALLBACK'),eq(c.status,'scheduled'))}),
  db.query.loans.findMany(),db.query.borrowers.findMany(),
  db.query.stateChangeLog.findMany({where:(s,{eq})=>eq(s.fieldName,'urgent_servicing_read')}),
  db.query.humanEscalations.findMany({where:(h,{eq})=>eq(h.reason,'RETRY_EXHAUSTED')}),
  db.query.phoneNumbers.findMany(),
 ]);
 const rows:any[]=callbacks.map(cb=>{
  const fingerprint=JSON.stringify([cb.callbackScheduledDatetime.toISOString(),cb.callbackTimezoneIana,cb.humanReadableNote]);
  return {id:cb.id,loanId:cb.loanId,contactNumber:phones.find(p=>p.id===cb.phoneNumberId)?.phoneE164,loan:loans.find(l=>l.id===cb.loanId),borrower:borrowers.find(b=>b.loanId===cb.loanId&&b.isPrimary),
   requestedAt:cb.callbackRequestedAt,requestedTime:cb.callbackScheduledDatetime,timezone:cb.callbackTimezoneIana,
   summary:cb.humanReadableNote||'Borrower requested a specialist callback.',fingerprint,
   unread:!reads.some(r=>(r.newValue as any)?.notificationId===cb.id&&(r.newValue as any)?.fingerprint===fingerprint),
   instruction:'Human servicing team must call the borrower at the requested time. The automated dialer will not execute this specialist request. Staff attendance is not confirmed.'};
 });
 for(const h of escalations.filter(h=>!['resolved','closed'].includes(h.status))){const fingerprint=JSON.stringify([h.notes,h.status]);rows.push({id:h.id,loanId:h.loanId,contactNumber:phones.find(p=>p.loanId===h.loanId&&p.isPrimary)?.phoneE164,loan:loans.find(l=>l.id===h.loanId),borrower:borrowers.find(b=>b.loanId===h.loanId&&b.isPrimary),requestedAt:h.createdAt,requestedTime:null,timezone:null,summary:h.notes,fingerprint,unread:!reads.some(r=>(r.newValue as any)?.notificationId===h.id&&(r.newValue as any)?.fingerprint===fingerprint),instruction:'Automatic retries stopped. Servicing team must review and decide further contact; no borrower appointment was agreed.'});}
 return rows.sort((a,b)=>Number(b.unread)-Number(a.unread)||new Date(a.requestedTime||a.requestedAt).getTime()-new Date(b.requestedTime||b.requestedAt).getTime());
}
export async function readUrgentServicingRequest(id:string){
 const item=(await urgentServicingRequests()).find(n=>n.id===id);if(!item)return false;
 if(item.unread)await db.insert(stateChangeLog).values({loanId:item.loanId,fieldName:'urgent_servicing_read',newValue:{notificationId:id,fingerprint:item.fingerprint},changedBy:'operator'});
 return true;
}
