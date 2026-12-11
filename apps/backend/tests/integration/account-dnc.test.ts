import {beforeAll,afterAll,test,expect} from 'bun:test';
import {app} from '../../src/index';
import {db} from '../../src/db/client';
import {loans,dncRecords} from '../../src/db/schema';
import {assertDisposableTestDatabase,cleanupTestLoans} from '../test-cleanup';

let loan:any,otherLoan:any;
const patch=(accountDnc:boolean)=>app.request(new Request(`http://localhost/api/v1/accounts/${loan.id}`,{method:'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify({accountDnc,reason:'Documented DNC correction for isolated test'})}));
beforeAll(async()=>{
 assertDisposableTestDatabase();
 [loan,otherLoan]=await db.insert(loans).values([1,2].map(i=>({loanNumber:`DNC-TEST-${crypto.randomUUID()}-${i}`,recordPurpose:'browser_test',dpd:10,delinquencyBucket:'1-30',pastDueAmount:'100',totalToCure:'110',servicingTimezone:'Asia/Kolkata'}))).returning();
});
afterAll(async()=>{await cleanupTestLoans([loan.id,otherLoan.id]);});

test('unchecking account DNC clears every account restriction and preserves number-only and other-account records',async()=>{
 const records=await db.insert(dncRecords).values([
  {loanId:loan.id,scope:'account'},
  {loanId:loan.id,scope:'account'},
  {loanId:loan.id,scope:'both'},
  {loanId:loan.id,scope:'number'},
  {loanId:otherLoan.id,scope:'account'},
 ]).returning();
 const response=await patch(false);expect(response.status).toBe(200);expect((await response.json()).accountDnc).toBe(false);
 for(const record of records){
  const saved=await db.query.dncRecords.findFirst({where:(d,{eq})=>eq(d.id,record.id)});
  expect(saved?.isActive).toBe(record.scope==='number'||record.loanId===otherLoan.id);
 }
 const repeated=await patch(false);expect(repeated.status).toBe(200);expect((await repeated.json()).accountDnc).toBe(false);
 const detail=await app.request(`http://localhost/api/v1/accounts/${loan.id}`);expect((await detail.json()).accountDnc).toBe(false);
});

test('checking account DNC again creates an active restriction without duplicating it on repeated saves',async()=>{
 for(let i=0;i<2;i++){const response=await patch(true);expect(response.status).toBe(200);expect((await response.json()).accountDnc).toBe(true);}
 const active=await db.query.dncRecords.findMany({where:(d,{and,eq})=>and(eq(d.loanId,loan.id),eq(d.scope,'account'),eq(d.isActive,true))});
 expect(active).toHaveLength(1);
});
