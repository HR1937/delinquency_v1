import { db } from '../src/db/client';
import { qaEscalationRecipients } from '../src/db/schema';
import { eq } from 'drizzle-orm';
import { assertDisposableTestDatabase } from './test-cleanup';

/** Tests own their contact configuration; runtime migration must never invent recipients. */
export async function installEscalationFixtures() {
  assertDisposableTestDatabase();
  const restore:Array<{id:string;prior:typeof qaEscalationRecipients.$inferSelect|null}>=[];
  for(let i=0;i<3;i++){
    const key=['AGENT_A','AGENT_B','AGENT_C'][i];
    const phone=`+1555555010${i+1}`;
    const prior=await db.query.qaEscalationRecipients.findFirst({where:(r,{eq})=>eq(r.agentKey,key)});
    const values={agentKey:key,displayName:`Escalation Contact ${i+1}`,phoneE164:phone,phoneMasked:`+1 (***) ***-010${i+1}`,isActive:true,notes:'Disposable integration test configuration'};
    const [saved]=prior?await db.update(qaEscalationRecipients).set(values).where(eq(qaEscalationRecipients.id,prior.id)).returning():await db.insert(qaEscalationRecipients).values(values).returning();
    restore.push({id:saved.id,prior:prior||null});
  }
  return async()=>{for(const row of restore){if(row.prior)await db.update(qaEscalationRecipients).set(row.prior).where(eq(qaEscalationRecipients.id,row.id));else await db.delete(qaEscalationRecipients).where(eq(qaEscalationRecipients.id,row.id));}};
}
