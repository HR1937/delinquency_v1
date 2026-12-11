import {browserReceipt} from './BrowserConversationReceipt';
import { db } from '../../db/client';
import { conversationSessions, ptpCommitments, servicingOutbox, stateChangeLog, loans, humanEscalations, dncRecords, phoneNumbers, callAttempts } from '../../db/schema';
import { eq, sql } from 'drizzle-orm';
import { sanitizePayload, sanitizeText } from '../../utils/sanitizer';
import { isReferenceAccount,isBrowserTestAccount } from '../accounts/RecordProvenance';
import {localDate} from '../accounts/ServicingClock';

export async function saveBrowserOutcome(sessionId:string, disposition:string, rawOutcome:Record<string,any>, notes:string) {
  const outcome=sanitizePayload(rawOutcome);
  const hasAmount=outcome.ptpAmount!==undefined&&outcome.ptpAmount!==null;
  const hasDate=outcome.ptpDate!==undefined&&outcome.ptpDate!==null;
  if(hasAmount&&!['number','string'].includes(typeof outcome.ptpAmount))throw new Error('Promise amount must be a numeric currency value.');
  if(hasAmount!==hasDate)throw new Error('A promise to pay requires both its actual amount and promised date.');
  if(hasAmount&&(!Number.isFinite(Number(outcome.ptpAmount))||Number(outcome.ptpAmount)<=0||Math.abs(Number(outcome.ptpAmount)*100-Math.round(Number(outcome.ptpAmount)*100))>0.000001||!/^\d{4}-\d{2}-\d{2}$/.test(outcome.ptpDate)||!Number.isFinite(Date.parse(outcome.ptpDate))||new Date(outcome.ptpDate).toISOString().slice(0,10)!==outcome.ptpDate))throw new Error('Use a positive promise amount with at most two decimal places and a valid YYYY-MM-DD promised date.');
  if(outcome.promiseWithdrawn===true&&hasAmount)throw new Error('A withdrawn promise cannot also contain a new promise amount/date. Clarify the latest intention.');
  // A voice statement is not an external payment confirmation.
  if(outcome.paymentConfirmed===true){outcome.paymentConfirmed=false;outcome.paymentConfirmationSource='borrower_reported_unconfirmed';}
  return db.transaction(async tx=>{
    await tx.execute(sql`SELECT id FROM conversation_sessions WHERE id=${sessionId} FOR UPDATE`);
    const session=await tx.query.conversationSessions.findFirst({where:(s,{eq})=>eq(s.id,sessionId)});
    if(!session?.loanId||session.sourceProvenance==='internal_team_test')throw new Error('A borrower account is required for servicing outcomes.');
    const callback=await tx.query.callbacks.findFirst({where:(c,{and,eq})=>and(eq(c.conversationSessionId,session.id),eq(c.status,'scheduled'))});
    if((disposition==='RPC_CALLBACK_REQUESTED'||outcome.callbackScheduled===true)&&!callback)throw new Error('No callback was saved. Run schedule_callback successfully before claiming a callback outcome.');
    outcome.callbackScheduled=!!callback;if(callback){outcome.callbackId=callback.id;outcome.callbackScheduledDatetime=callback.callbackScheduledDatetime.toISOString();}

    disposition=browserReceipt(session,Array.isArray(session.transcript)?session.transcript:[],disposition).disposition||disposition;
    if(outcome.disposition)outcome.disposition=disposition;
    if(disposition.startsWith('NO_RPC_'))outcome.rpc=false;
    else if(disposition.startsWith('RPC_')&&(session.participantContext as any)?.browserNameVerified===true)outcome.rpc=true;
    const telephoneAttemptId=(session.participantContext as any)?.authorizedTelephoneAttemptId;
    if(session.sourceProvenance==='browser_account_test'&&!(session.participantContext as any)?.browserNameVerified&&hasAmount)throw new Error('Identity must be confirmed before recording a payment promise.');
    const loan=await tx.query.loans.findFirst({where:(l,{eq})=>eq(l.id,session.loanId!)});
    if(!loan||isReferenceAccount(loan)&&!isBrowserTestAccount(loan))throw new Error('Reference records cannot receive operational servicing outcomes.');
    // A later callback/payment outcome must not erase an already reported hardship.
    const previousOutcome=session.structuredOutcome as Record<string,any>|null;
    if(previousOutcome?.hardshipType&&outcome.hardshipType===undefined){
      outcome.hardshipType=previousOutcome.hardshipType;
      if(outcome.borrowerStatedReason===undefined)outcome.borrowerStatedReason=previousOutcome.borrowerStatedReason;
    }
    const hardship=!!(typeof outcome.hardshipType==='string'&&outcome.hardshipType.trim())||disposition==='RPC_HARDSHIP_REFERRED';
    if(hardship){
      outcome.humanRouteRequired=true;
      await tx.update(loans).set({hasLossMitigation:true,updatedAt:new Date()}).where(eq(loans.id,session.loanId));
      await tx.update(conversationSessions).set({participantContext:sql`coalesce(${conversationSessions.participantContext},'{}'::jsonb)||'{"paymentDiscussionStopped":true}'::jsonb`}).where(eq(conversationSessions.id,session.id));
      if(!loan.hasLossMitigation)await tx.insert(stateChangeLog).values({loanId:session.loanId,sessionId:session.sessionId,fieldName:'hardship_reported',previousValue:{hasLossMitigation:false},newValue:{hasLossMitigation:true,hardshipType:outcome.hardshipType||null,humanRouteRequired:true},reason:sanitizeText(notes),changedBy:'vapi_provider_assistant'});
    }
    const dispute=outcome.disputeRecorded===true||disposition==='RPC_DISPUTE';
    const legal=disposition==='RPC_LEGAL_TRIGGER';
    const scra=disposition==='RPC_SCRA_PROTECTED';
    if(dispute||legal||scra)await tx.update(loans).set({...(dispute?{hasActiveDispute:true}:{}),...(legal?{hasLegalTrigger:true}:{}),...(scra?{isScra:true}:{})}).where(eq(loans.id,session.loanId));
    if(outcome.dnc||disposition==='NO_RPC_DNC_REQUESTED'){
      const scope=(session.participantContext as any)?.dncScope==='number'?'number':'account';
      const prior=await tx.query.dncRecords.findFirst({where:(d,{and,eq})=>and(eq(d.loanId,session.loanId!),eq(d.scope,scope),eq(d.isActive,true),...(scope==='number'?[eq(d.phoneNumberId,session.phoneNumberId!)]:[]))});
      if(!prior)await tx.insert(dncRecords).values({loanId:session.loanId,phoneNumberId:scope==='number'?session.phoneNumberId:null,scope,source:'borrower_voice_request'});
    }
    if(['NO_RPC_WRONG_NUMBER','RPC_WRONG_NUMBER'].includes(disposition)&&session.phoneNumberId)await tx.update(phoneNumbers).set({isActive:false,isVerified:false,updatedAt:new Date()}).where(eq(phoneNumbers.id,session.phoneNumberId));
    if(dispute||legal||scra||outcome.humanRouteRequired||outcome.hardshipType||['RPC_HARDSHIP_REFERRED','RPC_SAFETY_ESCALATED'].includes(disposition)){
      const prefix=`[Browser session ${session.sessionId}]`;
      const prior=await tx.query.humanEscalations.findFirst({where:(h,{and,eq})=>and(eq(h.loanId,session.loanId!),sql`(${h.conversationSessionId}=${session.id} OR ${h.notes} LIKE ${prefix+'%'})`)});
      if(!prior)await tx.insert(humanEscalations).values({conversationSessionId:session.id,loanId:session.loanId,reason:dispute?'DISPUTE_RESEARCH':legal?'LEGAL_ROUTE':scra?'SCRA_PROTECTED':disposition==='RPC_SAFETY_ESCALATED'?'SAFETY_ESCALATION':outcome.escalationReason||'HARDSHIP_LOSS_MITIGATION',priority:disposition==='RPC_SAFETY_ESCALATED'?1:3,notes:sanitizeText(`${prefix} ${notes}`)});
    }
    const receipt=browserReceipt({...session,dispositionNotes:notes},Array.isArray(session.transcript)?session.transcript:[],disposition);
    let commitmentId:string|null=null;
    const prior=await tx.query.ptpCommitments.findFirst({where:(p,{eq})=>eq(p.conversationSessionId,session.id)});
    const confirmed=!!prior?.paymentConfirmedAt||['paid','fulfilled'].includes(prior?.status||'');
    if((hasAmount||outcome.promiseWithdrawn===true)&&confirmed)throw new Error('A payment-confirmed commitment requires an explicit correction workflow; do not rewrite it.');
    if(disposition==='RPC_PROMISE_TO_PAY'&&(outcome.promiseWithdrawn===true||!hasAmount&&!['pending','overdue_review'].includes(prior?.status||'')))throw new Error('A promise-to-pay outcome requires an actual active commitment; a withdrawn promise is not active.');
    if(hasAmount){
      const phone=session.phoneNumberId?await tx.query.phoneNumbers.findFirst({where:(p,{eq})=>eq(p.id,session.phoneNumberId!)}):null;
      const zone=loan.servicingTimezone||phone?.timezoneIana;if(!zone)throw new Error('Confirm the account timezone before recording a promise date.');
      if(outcome.ptpDate<localDate(new Date(),zone))throw new Error('The submitted promise date is in the past in the account timezone. Resolve the agreed date before saving.');
      const values={amount:Number(outcome.ptpAmount).toFixed(2),promisedDate:outcome.ptpDate,promisedTimezoneIana:zone,status:'pending',updatedAt:new Date()};
      const [saved]=prior?await tx.update(ptpCommitments).set(values).where(eq(ptpCommitments.id,prior.id)).returning():await tx.insert(ptpCommitments).values({...values,loanId:session.loanId,conversationSessionId:session.id,callAttemptId:null,status:'pending'}).returning();
      commitmentId=saved.id;
      await tx.insert(stateChangeLog).values({loanId:session.loanId,sessionId:session.sessionId,fieldName:'browser_promise_to_pay_recorded',previousValue:prior||null,newValue:{commitmentId,amount:values.amount,promisedDate:values.promisedDate,status:saved.status},changedBy:'vapi_provider_assistant'});
    }else if(outcome.promiseWithdrawn===true){
      if(prior&&['pending','overdue_review'].includes(prior.status)){await tx.update(ptpCommitments).set({status:'cancelled',updatedAt:new Date()}).where(eq(ptpCommitments.id,prior.id));await tx.insert(stateChangeLog).values({loanId:session.loanId,sessionId:session.sessionId,fieldName:'promise_withdrawn',previousValue:{commitmentId:prior.id,status:prior.status},newValue:{commitmentId:prior.id,status:'cancelled'},reason:notes,changedBy:'vapi_provider_assistant'});}
      outcome.ptpAmount=null;outcome.ptpDate=null;
    }else if(prior&&['pending','overdue_review'].includes(prior.status)){
      commitmentId=prior.id;outcome.ptpAmount=Number(prior.amount);outcome.ptpDate=prior.promisedDate;
    }
    await tx.update(conversationSessions).set({summary:session.summarySource==='vapi_structured_output'?session.summary:receipt.summary,summarySource:session.summarySource==='vapi_structured_output'?session.summarySource:'local_receipt',structuredDisposition:disposition,structuredOutcome:outcome,dispositionNotes:sanitizeText(notes),updatedAt:new Date()}).where(eq(conversationSessions.id,session.id));
    if(session.transportType==='PSTN'&&telephoneAttemptId)await tx.update(callAttempts).set({disposition,isRightPartyContact:outcome.rpc===true,identityVerificationMethod:'temporary_name_only',identityVerificationStatus:(session.participantContext as any)?.browserNameVerified?'verified_name_only':'not_verified',identityVerificationAttempts:Number((session.participantContext as any)?.nameVerificationAttempts||0),structuredOutcome:outcome,updatedAt:new Date()}).where(eq(callAttempts.id,telephoneAttemptId));
    const payload={conversationId:session.id,sessionId:session.sessionId,channel:session.transportType==='PSTN'?'telephone':'browser',loanId:session.loanId,borrowerId:session.borrowerId,campaignId:session.campaignId,disposition,outcome,commitmentId,toolRecordedAt:new Date().toISOString()};
    const priorOutbox=await tx.query.servicingOutbox.findFirst({where:(o,{eq})=>eq(o.conversationSessionId,session.id)});
    if(priorOutbox?.deliveryStatus==='synced_external')throw new Error('An externally acknowledged outcome requires an explicit correction workflow.');
    if(priorOutbox)await tx.update(servicingOutbox).set({payload,deliveryStatus:'saved_locally',updatedAt:new Date()}).where(eq(servicingOutbox.id,priorOutbox.id));
    else await tx.insert(servicingOutbox).values({conversationSessionId:session.id,loanId:session.loanId,referenceNumber:session.sessionId,adapterTarget:loan.recordPurpose==='browser_test'?'BROWSER_TEST_ONLY':'SERVICING_SYSTEM',deliveryStatus:'saved_locally',payload});
    await tx.insert(stateChangeLog).values({loanId:session.loanId,sessionId:session.sessionId,fieldName:'browser_outcome_processed',newValue:{disposition,commitmentId,dispute,legal,scra,deliveryStatus:'saved_locally'},changedBy:'vapi_provider_assistant'});
    return {commitmentId,hardshipRecorded:hardship};
  });
}
