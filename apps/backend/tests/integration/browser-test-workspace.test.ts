import {afterAll,beforeAll,expect,test} from 'bun:test';
import {config} from '../../src/config';
import {browserPracticePolicy} from '../../src/providers/vapi/BrowserCallPolicy';
import {app} from '../../src/index';
import {db} from '../../src/db/client';
import {campaigns,loans,borrowers,phoneNumbers,campaignMembers,campaignMembershipAudit,stateChangeLog,scheduledJobs,conversationSessions} from '../../src/db/schema';
import {eq,inArray} from 'drizzle-orm';
import {evaluateContact} from '../../src/domain/eligibility/EvaluationService';
import {assertDisposableTestDatabase} from '../test-cleanup';
const req=(path:string,method='GET',body?:unknown)=>app.request(new Request(`http://localhost/api/v1${path}`,{method,headers:{'Content-Type':'application/json'},body:body===undefined?undefined:JSON.stringify(body)}));
let loan:any,camp:any,servicing:any,verified:any;
beforeAll(async()=>{
  assertDisposableTestDatabase();
  const defaults=await (await req('/browser-tests/defaults','POST',{})).json();
  const response=await req('/accounts','POST',defaults);expect(response.status).toBe(201);loan=(await response.json()).loan;
  const suffix=crypto.randomUUID();
  [camp]=await db.insert(campaigns).values({name:`Browser example ${suffix}`,dpdMin:1,dpdMax:59,recordPurpose:'browser_test',status:'draft'}).returning();
  [verified]=await db.insert(campaigns).values({name:`Verified browser ${suffix}`,dpdMin:1,dpdMax:59,recordPurpose:'browser_test',requireVerifiedContact:true}).returning();
  [servicing]=await db.insert(campaigns).values({name:`Servicing ${suffix}`,dpdMin:1,dpdMax:59}).returning();
});
afterAll(async()=>{
  if(loan){for(const table of [stateChangeLog,scheduledJobs,conversationSessions,campaignMembershipAudit,campaignMembers,phoneNumbers,borrowers] as const)await db.delete(table).where(eq((table as any).loanId,loan.id));await db.delete(loans).where(eq(loans.id,loan.id));}
  if(camp)await db.delete(campaigns).where(inArray(campaigns.id,[camp.id,servicing.id,verified.id]));
});
test('ten templates rotate while account numbers increase and no consent is invented',async()=>{
  const rows=[];for(let i=0;i<11;i++)rows.push(await (await req('/browser-tests/defaults','POST',{})).json());
  expect(new Set(rows.map(r=>r.loanNumber)).size).toBe(11);
  expect(rows[0].templateNumber).toBe(rows[10].templateNumber);
  for(let i=0;i<rows.length;i++){
    expect(rows[i].timezoneIana).toBe('Asia/Kolkata');expect(rows[i].tcpaConsent).toBe(false);
    expect(rows[i].totalToCure).toBeTruthy();expect(rows[i].phoneE164).toMatch(/^\+120255501\d{2}$/);
    if(i)expect(Number(rows[i].loanNumber.slice(6))).toBeGreaterThan(Number(rows[i-1].loanNumber.slice(6)));
  }
  expect((await req('/accounts','POST',{...rows[0],recordPurpose:'operational'})).status).toBe(422);
});
test('browser-test records are isolated from servicing and original reference views',async()=>{
  for(const scope of ['operational','reference'])expect((await (await req(`/accounts?scope=${scope}`)).json()).some((r:any)=>r.id===loan.id)).toBe(false);
  expect((await (await req('/accounts?scope=browser_test')).json()).some((r:any)=>r.id===loan.id)).toBe(true);
});
test('browser campaign enrollment works without verification but verified cohorts and servicing reject it',async()=>{
  expect((await req(`/campaigns/${servicing.id}/members`,'POST',{loanId:loan.id})).status).toBe(422);
  expect((await req(`/campaigns/${verified.id}/members`,'POST',{loanId:loan.id})).status).toBe(422);
  expect((await req(`/campaigns/${camp.id}/members`,'POST',{loanId:loan.id})).status).toBe(201);
});
test('browser examples pass at midnight IST without verified numbers, but telephone dispatch stays blocked',async()=>{
  const midnight=new Date('2026-11-25T18:45:00Z');
  const browser=await evaluateContact(loan.id,camp.id,undefined,'browser',midnight);expect(browser.evaluation.eligible).toBe(true);expect(browser.phone.isVerified).toBe(false);expect(browser.phone.tcpaConsent).toBe(false);
  const telephone=await evaluateContact(loan.id,camp.id,undefined,'telephone',midnight);expect(telephone.evaluation.eligible).toBe(false);expect(telephone.evaluation.reason).toContain('separate explicit owner authorization');
});
test('draft activation and pause/resume persist real campaign state',async()=>{
  expect((await req(`/operations/campaigns/${camp.id}/prepare`,'POST')).status).toBe(200);
  expect((await db.query.campaigns.findFirst({where:(c,{eq})=>eq(c.id,camp.id)}))?.status).toBe('ready');
  expect((await req(`/campaigns/${camp.id}/status`,'PATCH',{status:'paused'})).status).toBe(200);
  expect((await req('/browser/sessions','POST',{loanId:loan.id,campaignId:camp.id})).status).toBeOneOf([422,423]);
  expect((await req(`/operations/campaigns/${camp.id}/prepare`,'POST')).status).toBe(200);
  expect((await db.query.campaigns.findFirst({where:(c,{eq})=>eq(c.id,camp.id)}))?.status).toBe('ready');
});

test('campaign workspace batches account membership and the same current eligibility decision',async()=>{
 const result=await (await req(`/operations/campaigns/${camp.id}/workspace?scope=browser_test&channel=browser`)).json();
 expect(result.campaignId).toBe(camp.id);expect(result.members.length).toBe(1);expect(result.members[0].loanId).toBe(loan.id);
 expect(result.members[0].eligibility.eligible).toBe((await evaluateContact(loan.id,camp.id,undefined,'browser')).evaluation.eligible);expect(result.queue[0].priorityRank).toBe(1);
});
test('practice opening initiates disclosure and backend requires both name match and recording permission',async()=>{
 const model={messages:[{role:'system',content:'Existing canonical instructions.'}]};const policy=browserPracticePolicy(model);
 expect(policy.firstMessageMode).toBe('assistant-speaks-first');expect(policy.firstMessage).toContain('recorded');expect(policy.firstMessage).toContain('good time to talk');expect(model.messages[0].content).toBe('Existing canonical instructions.');
 const [record]=await db.insert(conversationSessions).values({sessionId:`BROWSER-NAME-${crypto.randomUUID()}`,loanId:loan.id,sourceProvenance:'browser_account_test',borrowerId:(await db.query.borrowers.findFirst({where:(b,{eq})=>eq(b.loanId,loan.id)}))!.id,campaignId:camp.id}).returning();
 const invoke=async(tool:string,payload:any={})=>await (await app.request(new Request(`http://localhost/api/v1/tools/${tool}`,{method:'POST',headers:{'Content-Type':'application/json','x-vapi-secret':config.VAPI_WEBHOOK_SECRET},body:JSON.stringify({callAttemptId:record.sessionId,...payload})}))).json();
 expect((await invoke('get-borrower-context')).error).toBe('BROWSER_IDENTITY_REQUIRED');
 expect((await invoke('verify-identity',{method:'name',response:{fullName:'Wrong person',recordingConsent:true}})).verified).toBe(false);
 const person=await db.query.borrowers.findFirst({where:(b,{eq})=>eq(b.loanId,loan.id)});const fullName=`${person!.firstName} ${person!.lastName}`;
 expect((await invoke('verify-identity',{method:'name',response:{fullName,recordingConsent:false}})).verified).toBe(false);
 expect((await invoke('verify-identity',{method:'name',response:{fullName:fullName.toUpperCase(),recordingConsent:true}})).verified).toBe(true);
 expect((await invoke('get-borrower-context')).success).toBe(true);
});
