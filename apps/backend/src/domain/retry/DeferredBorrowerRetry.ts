import {db} from '../../db/client';
import {callbacks,scheduledJobs,stateChangeLog,humanEscalations} from '../../db/schema';
import {sql} from 'drizzle-orm';
import {evaluateContact} from '../eligibility/EvaluationService';
import {checkC7CallingWindow} from '../eligibility/PreDialChecks';

/** Owner-selected policy, not a timetable prescribed by the specification. */
export function retryCandidates(now:Date,zone:string,failures:number){
 const fmt=new Intl.DateTimeFormat('en-CA',{timeZone:zone,year:'numeric',month:'2-digit',day:'2-digit',weekday:'short',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
 const parts=(d:Date)=>Object.fromEntries(fmt.formatToParts(d).map(p=>[p.type,p.value]));
 const last=parts(now),result:Date[]=[];
 for(let t=Math.ceil((now.getTime()+4*3600000)/3600000)*3600000;t<=now.getTime()+7*86400000;t+=1800000){
  const d=new Date(t),p=parts(d),weekend=['Sat','Sun'].includes(p.weekday);
  if(p.day===last.day&&p.month===last.month||p.weekday===last.weekday||Number(p.hour)===Number(last.hour)||p.minute!=='00'||![9,11,14,16,18].includes(Number(p.hour))||weekend!==(failures>=2))continue;
  result.push(d);
 }
 return result;
}
export async function deferBorrowerRetry(sessionId:string,reason:string,now=new Date()){
 const session=await db.query.conversationSessions.findFirst({where:(s,{eq})=>eq(s.id,sessionId)});
 if(!session?.loanId||!session.phoneNumberId)throw new Error('An account contact is required.');
 const loan=await db.query.loans.findFirst({where:(l,{eq})=>eq(l.id,session.loanId!)});
 const phone=await db.query.phoneNumbers.findFirst({where:(p,{eq})=>eq(p.id,session.phoneNumberId!)});
 if(!phone?.timezoneIana)throw new Error('A confirmed borrower timezone is required.');
 return db.transaction(async tx=>{
  await tx.execute(sql`SELECT id FROM loans WHERE id=${session.loanId!} FOR UPDATE`);
  const events=await tx.query.stateChangeLog.findMany({where:(s,{and,eq})=>and(eq(s.loanId,session.loanId!),eq(s.fieldName,'borrower_retry_plan')),orderBy:(s,{desc})=>[desc(s.changedAt)]});
  const duplicate=events.find(e=>(e.newValue as any)?.sessionId===session.id);if(duplicate)return duplicate.newValue as any;
  const count=Number((events[0]?.newValue as any)?.count||0)+1;
  let due:Date|undefined;
  if(count<3)for(const candidate of retryCandidates(now,phone.timezoneIana!,count)){
   const ctx=await evaluateContact(session.loanId!,session.campaignId||undefined,phone.id,loan?.recordPurpose==='browser_test'?'browser':'telephone',candidate);
   const blocks=ctx.evaluation.checkResults.filter(g=>g.result==='fail'&&!['C11_CALLBACK','C12_CAPACITY'].includes(g.check));
   if(!blocks.length&&checkC7CallingWindow({phone,channel:'telephone'} as any,candidate).passed){due=candidate;break;}
  }
  const previous=await tx.query.callbacks.findMany({where:(c,{and,eq})=>and(eq(c.loanId,session.loanId!),eq(c.sourceType,'BORROWER_RETRY_PLAN'),eq(c.status,'scheduled'))});
  for(const cb of previous){await tx.execute(sql`UPDATE callbacks SET status='cancelled' WHERE id=${cb.id}`);await tx.execute(sql`UPDATE scheduled_jobs SET status='cancelled',updated_at=now() WHERE callback_id=${cb.id} AND status IN ('scheduled','awaiting_dispatch','awaiting_operator','blocked_at_execution')`);}
  let result:any;
  if(due){
   const [cb]=await tx.insert(callbacks).values({loanId:session.loanId!,conversationSessionId:session.id,phoneNumberId:phone.id,sourceType:'BORROWER_RETRY_PLAN',callbackRequestedAt:now,callbackScheduledDatetime:due,callbackTimezoneIana:phone.timezoneIana!,humanReadableNote:`No exact time agreed: ${reason}. Varied ${count>=2?'weekend':'weekday'} retry.`}).returning();
   await tx.insert(scheduledJobs).values({callbackId:cb.id,loanId:session.loanId!,campaignId:session.campaignId,phoneNumberId:phone.id,jobType:'BORROWER_CALLBACK',dueAtUtc:due,originalTimezoneIana:phone.timezoneIana!,scheduledBy:'bounded_retry_policy'});
   result={success:true,sessionId:session.id,count,stage:count>=2?'weekend_retry':'weekday_retry',callbackId:cb.id,scheduledDatetime:due.toISOString(),timezone:phone.timezoneIana,message:'A policy-selected retry was queued on another day and time. This is not a borrower-agreed appointment. Do not ask for the time again or promise a human callback.'};
  }else{
   await tx.insert(humanEscalations).values({loanId:session.loanId!,conversationSessionId:session.id,reason:'RETRY_EXHAUSTED',priority:2,notes:`${reason}. ${count} unsuccessful/deferred contacts; ${count>=3?'bounded retry limit reached':'no permitted varied retry within seven days'}. Servicing team must review; stop automatic retries.`});
   result={success:true,sessionId:session.id,count,stage:'human_review',message:'Urgent servicing review saved. No further automatic retry was scheduled. Do not promise an appointment.'};
  }
  await tx.insert(stateChangeLog).values({loanId:session.loanId!,fieldName:'borrower_retry_plan',newValue:result,changedBy:'bounded_retry_policy'});
  return result;
 });
}
