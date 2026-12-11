import {beforeAll,afterAll,test,expect} from 'bun:test';
import {db} from '../../src/db/client';
import {loans,conversationSessions,callbacks,humanEscalations,stateChangeLog} from '../../src/db/schema';
import {saveBrowserOutcome} from '../../src/domain/disposition/BrowserOutcomeService';
import {assertDisposableTestDatabase,cleanupTestLoans} from '../test-cleanup';
const ids:string[]=[];
beforeAll(()=>assertDisposableTestDatabase());
afterAll(async()=>{await cleanupTestLoans(ids);});
async function fixture(){
 const [loan]=await db.insert(loans).values({loanNumber:`HARDSHIP-${crypto.randomUUID()}`,recordPurpose:'browser_test',dpd:30,delinquencyBucket:'1-30',pastDueAmount:'1250',totalToCure:'1250',servicingTimezone:'Asia/Kolkata'}).returning();ids.push(loan.id);
 const [session]=await db.insert(conversationSessions).values({loanId:loan.id,sessionId:`BROWSER-HARDSHIP-${crypto.randomUUID()}`,sourceProvenance:'browser_account_test',participantContext:{browserNameVerified:true,recordingConsent:true}}).returning();
 return {loan,session};
}
test('reported job loss opens hardship handling without claiming program eligibility, and repeated saves are idempotent',async()=>{
 const {loan,session}=await fixture();
 for(let i=0;i<2;i++)await saveBrowserOutcome(session.id,'RPC_HARDSHIP_REFERRED',{hardshipType:'job loss',borrowerStatedReason:'job loss',humanRouteRequired:true},'Borrower reported job loss and requested hardship assistance.');
 const saved=await db.query.loans.findFirst({where:(l,{eq})=>eq(l.id,loan.id)});expect(saved?.hasLossMitigation).toBe(true);expect(saved?.hardshipEligible).toBe(false);
 const s=await db.query.conversationSessions.findFirst({where:(s,{eq})=>eq(s.id,session.id)});expect((s?.participantContext as any).paymentDiscussionStopped).toBe(true);
 expect(await db.query.humanEscalations.findMany({where:(h,{eq})=>eq(h.conversationSessionId,session.id)})).toHaveLength(1);
 expect(await db.query.stateChangeLog.findMany({where:(s,{and,eq})=>and(eq(s.loanId,loan.id),eq(s.fieldName,'hardship_reported'))})).toHaveLength(1);
});
test('a final callback outcome preserves earlier hardship facts and the saved callback',async()=>{
 const {loan,session}=await fixture();await saveBrowserOutcome(session.id,'RPC_HARDSHIP_REFERRED',{hardshipType:'job loss',borrowerStatedReason:'job loss',humanRouteRequired:true},'Reported hardship.');
 const [cb]=await db.insert(callbacks).values({loanId:loan.id,conversationSessionId:session.id,sourceType:'SPECIALIST_CALLBACK',callbackRequestedAt:new Date(),callbackScheduledDatetime:new Date(Date.now()+86400000),callbackTimezoneIana:'Asia/Kolkata'}).returning();
 await saveBrowserOutcome(session.id,'RPC_CALLBACK_REQUESTED',{},'Specialist callback requested.');
 const s=await db.query.conversationSessions.findFirst({where:(s,{eq})=>eq(s.id,session.id)});expect(s?.structuredDisposition).toBe('RPC_CALLBACK_REQUESTED');expect(s?.structuredOutcome).toMatchObject({hardshipType:'job loss',borrowerStatedReason:'job loss',humanRouteRequired:true,callbackId:cb.id});
 expect(await db.query.callbacks.findMany({where:(c,{eq})=>eq(c.conversationSessionId,session.id)})).toHaveLength(1);
});
test('a human assistance request alone does not invent hardship',async()=>{
 const {loan,session}=await fixture();await saveBrowserOutcome(session.id,'RPC_NO_RESOLUTION',{humanRouteRequired:true,borrowerStatedReason:'Wants to ask a representative a question'},'Requested human assistance.');
 expect((await db.query.loans.findFirst({where:(l,{eq})=>eq(l.id,loan.id)}))?.hasLossMitigation).toBe(false);
});
