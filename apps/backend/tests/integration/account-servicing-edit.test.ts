import {beforeAll,beforeEach,afterAll,test,expect} from 'bun:test';
import {app} from '../../src/index';
import {db} from '../../src/db/client';
import {loans} from '../../src/db/schema';
import {eq} from 'drizzle-orm';
import {localDate} from '../../src/domain/accounts/ServicingClock';
import {assertDisposableTestDatabase,cleanupTestLoans} from '../test-cleanup';
let loan:any;
const patch=(body:any,legacy=false)=>app.request(new Request(`http://localhost/api/v1/accounts/${loan.id}${legacy?'/test-flags':''}`,{method:'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}));
const saved=()=>db.query.loans.findFirst({where:(l,{eq})=>eq(l.id,loan.id)});
beforeAll(async()=>{
 assertDisposableTestDatabase();
 [loan]=await db.insert(loans).values({loanNumber:`SERVICING-EDIT-${crypto.randomUUID()}`,recordPurpose:'browser_test',dpd:10,delinquencyBucket:'1-30',pastDueAmount:'100',totalToCure:'110',servicingTimezone:'Asia/Kolkata'}).returning();
});
beforeEach(async()=>{await db.update(loans).set({dpd:10,dpdBaseline:10,dpdAsOfDate:localDate(new Date(),'Asia/Kolkata'),servicingTimezone:'Asia/Kolkata',pastDueAmount:'100',totalToCure:'110',isBankrupt:false}).where(eq(loans.id,loan.id));});
afterAll(async()=>{await cleanupTestLoans([loan.id]);});
test('the full retained servicing form saves with its unchanged timezone and no correction reason',async()=>{
 const response=await patch({...await saved(),dpd:20,pastDueAmount:'1250.00',totalToCure:'1350.00',upb:'180000.00',piPayment:'',isBankrupt:false});
 expect(response.status).toBe(200);const body=await response.json();expect(body.success).toBe(true);
 const row=await saved();expect(row?.dpd).toBe(20);expect(row?.dpdBaseline).toBe(20);expect(row?.dpdAsOfDate).toBe(localDate(new Date(),'Asia/Kolkata'));expect(Number(row?.pastDueAmount)).toBe(1250);expect(Number(row?.upb)).toBe(180000);expect(row?.piPayment).toBeNull();
});
test('invalid timezone produces a useful 400 without changing the account',async()=>{
 const r=await patch({servicingTimezone:'Not/AZone',dpd:20,isBankrupt:true});expect(r.status).toBe(400);expect((await r.json()).error).toBe('A valid account servicing IANA timezone is required.');expect((await saved())?.isBankrupt).toBe(false);expect((await saved())?.dpd).toBe(10);
});
test('an actual timezone change still requires correction evidence before writes',async()=>{
 const r=await patch({servicingTimezone:'Europe/London',dpd:20});expect(r.status).toBe(400);expect((await r.json()).error).toContain('Document why');expect((await saved())?.servicingTimezone).toBe('Asia/Kolkata');expect((await saved())?.dpd).toBe(10);
});
test('missing account calendar returns 422 instead of an undefined route-context error',async()=>{
 await db.update(loans).set({servicingTimezone:null}).where(eq(loans.id,loan.id));
 const r=await patch({servicingTimezone:null,dpd:20});expect(r.status).toBe(422);expect((await r.json()).error).toBe('Set the account servicing timezone before updating DPD.');expect((await saved())?.dpd).toBe(10);
});
test('documented timezone change and explicit DPD save together',async()=>{
 const r=await patch({servicingTimezone:'Europe/London',reason:'Operator-confirmed account calendar correction',dpd:20});expect(r.status).toBe(200);const row=await saved();expect(row?.servicingTimezone).toBe('Europe/London');expect(row?.dpdBaseline).toBe(20);expect(row?.dpdAsOfDate).toBe(localDate(new Date(),'Europe/London'));
});
test('non-calendar edits do not require manufacturing a timezone for an account that lacks one',async()=>{
 await db.update(loans).set({servicingTimezone:null}).where(eq(loans.id,loan.id));const r=await patch({servicingTimezone:null,pastDueAmount:'1250',isBankrupt:true});expect(r.status).toBe(200);expect((await saved())?.isBankrupt).toBe(true);expect((await saved())?.servicingTimezone).toBeNull();
});
test('the legacy flags endpoint returns the same meaningful validation error',async()=>{
 const r=await patch({servicingTimezone:'Invalid/Zone'},true);expect(r.status).toBe(400);expect((await r.json()).error).toBe('A valid account servicing IANA timezone is required.');
});
