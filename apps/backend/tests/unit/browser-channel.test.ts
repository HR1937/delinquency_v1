import { describe, test, expect } from 'bun:test';
import { PreDialGate } from '../../src/domain/eligibility/PreDialGate';
import type { PreDialContext } from '../../src/domain/eligibility/PreDialChecks';
const now = new Date('2026-11-25T10:00:00Z');
function context(): PreDialContext {return {
  channel:'browser',loan:{id:'loan',dpd:18,isBankrupt:false,isLitigation:false,isDeceased:false,hasLossMitigation:false,hasActiveDispute:false,contactAttemptCount:0,priorityScore:null},
  phone:{id:'phone',phoneE164:'+15555550123',lineType:'unknown',tcpaConsent:false,dnc:false,timezoneIana:'Asia/Kolkata',isHygieneVerified:false,isVerified:true,isActive:true,preferredContactWindowStart:null,preferredContactWindowEnd:null},
  campaign:{id:'campaign',dpdMin:1,dpdMax:30,maxAttempts:10,dailyCap:2,weeklyCap:6,cooldownHours:4},accountDnc:false,numberDnc:false,activeV1Restrictions:[],pendingCallbacks:[],recentCallAttempts:[],activeConcurrentCalls:0,
};}
describe('Channel-specific eligibility',()=>{
  test('browser examples need neither verification nor outbound hours, while direct telephone gates reject them',()=>{
    const c=context();c.loan.recordPurpose='browser_test';c.isBrowserTest=true;c.phone.isVerified=false;
    const midnight=new Date('2026-11-25T18:45:00Z');expect(PreDialGate.evaluate(c,midnight).eligible).toBe(true);
    c.channel='telephone';c.phone.isHygieneVerified=true;c.phone.lineType='mobile';c.phone.tcpaConsent=true;
    c.isBrowserTest=false;expect(PreDialGate.evaluate(c,now).checkResults[0].result).toBe('fail');
  });
  test('browser accepts team verification without telephone hygiene or consent',()=>expect(PreDialGate.evaluate(context(),now).eligible).toBe(true));
  test('carrier hygiene never counts as internal verification',()=>{const c=context();c.phone.isVerified=false;c.phone.isHygieneVerified=true;expect(PreDialGate.evaluate(c,now).eligible).toBe(false);});
  test('browser preserves account DNC, disputes, and protected handling',()=>{
    for(const field of ['isBankrupt','hasActiveDispute','hasLossMitigation','isScra','hasLegalTrigger'] as const){const c=context();c.loan[field]=true;expect(PreDialGate.evaluate(c,now).eligible).toBe(false);}
    const c=context();c.accountDnc=true;expect(PreDialGate.evaluate(c,now).eligible).toBe(false);
  });
  test('telephone cannot substitute team verification for carrier readiness',()=>{const c=context();c.channel='telephone';expect(PreDialGate.evaluate(c,now).eligible).toBe(false);});
  test('timezone missing or invalid fails closed',()=>{for(const zone of [null,'Not/AZone']){const c=context();c.phone.timezoneIana=zone;expect(PreDialGate.evaluate(c,now).eligible).toBe(false);}});
  test('daily and weekly attempts remain separate from the cycle cap',()=>{const c=context();c.recentCallAttempts=[5,10].map((h,i)=>({id:String(i),initiatedAt:new Date(now.getTime()-h*3600000),isTechnicalFailure:false}));expect(PreDialGate.evaluate(c,now).allBlockingReasons).toContain('BLOCKED_DAILY_CAP');});
  test('overnight preferred hours use borrower local time',()=>{const c=context();c.phone.preferredContactWindowStart='20:00';c.phone.preferredContactWindowEnd='07:00';expect(PreDialGate.evaluate(c,now).allBlockingReasons).toContain('BLOCKED_PREFERRED_CONTACT_WINDOW');});
  test('inactive contacts cannot be used',()=>{const c=context();c.phone.isActive=false;expect(PreDialGate.evaluate(c,now).eligible).toBe(false);});
  test('future temporary restrictions do not suppress the present',()=>{const c=context();c.activeV1Restrictions=[{id:'future',timeStart:null,timeEnd:null,restrictionStart:new Date(now.getTime()+3600000)}];expect(PreDialGate.evaluate(c,now).eligible).toBe(true);});
  test('expired restrictions do not suppress later conversations',()=>{const c=context();c.activeV1Restrictions=[{id:'expired',timeStart:null,timeEnd:null,restrictionEnd:new Date(now.getTime()-3600000)}];expect(PreDialGate.evaluate(c,now).eligible).toBe(true);});
  test('recurring restrictions respect borrower-local hours',()=>{const c=context();c.activeV1Restrictions=[{id:'recurring',timeStart:'15:00',timeEnd:'16:00',timezoneIana:'Asia/Kolkata',dayOfWeek:['wed']}];expect(PreDialGate.evaluate(c,now).allBlockingReasons).toContain('BLOCKED_V1_RESTRICTION');});
});
