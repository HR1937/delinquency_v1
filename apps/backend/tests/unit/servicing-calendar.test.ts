import {test,expect} from 'bun:test';
import {currentDpd,localDate,calendarDays,delinquencyBucket} from '../../src/domain/accounts/ServicingClock';
import {browserPracticePolicy,browserSummaryDefinition} from '../../src/providers/vapi/BrowserCallPolicy';
import {providerSentiment} from '../../src/domain/disposition/BrowserConversationReceipt';
import {checkC9V1Restrictions} from '../../src/domain/eligibility/PreDialChecks';
const loan={dpd:30,dpdBaseline:30,dpdAsOfDate:'2026-11-26',servicingTimezone:'America/New_York',recordPurpose:'operational'};
test('DPD crosses the borrower midnight, independently of India and UTC midnight',()=>{
 expect(currentDpd(loan,new Date('2026-11-27T04:59:59Z'))).toBe(30);
 expect(currentDpd(loan,new Date('2026-11-27T05:00:00Z'))).toBe(31);
 expect(currentDpd({...loan,servicingTimezone:'Asia/Kolkata'},new Date('2026-11-26T18:30:00Z'))).toBe(31);
 expect(delinquencyBucket(31)).toBe('31-59');
});
test('calendar aging handles both DST transitions and leap days, without elapsed-hour assumptions',()=>{
 expect(calendarDays('2026-03-07',localDate(new Date('2026-03-09T04:00:00Z'),'America/New_York'))).toBe(2);
 expect(calendarDays('2026-10-31',localDate(new Date('2026-11-02T05:00:00Z'),'America/New_York'))).toBe(2);
 expect(calendarDays('2028-02-28','2028-03-01')).toBe(2);
 expect(()=>calendarDays('2027-02-31','2027-03-04')).toThrow();
});
test('refreshes are absolute and never compound, rewind, invent a delinquency or age preserved references',()=>{
 const now=new Date('2026-12-02T12:00:00Z');
 const aged=currentDpd(loan,now);expect(aged).toBe(36);expect(currentDpd({...loan,dpd:aged},now)).toBe(36);
 expect(currentDpd(loan,new Date('2026-11-25T12:00:00Z'))).toBe(30);
 expect(currentDpd({...loan,dpd:0,dpdBaseline:0},now)).toBe(0);
 for(const fields of [{isSeeded:true},{batchId:'original-generated'},{scenarioType:'original-reference'},{recordPurpose:'reference'}])expect(currentDpd({...loan,...fields},now)).toBe(30);
 expect(currentDpd({...loan,servicingTimezone:null},now)).toBe(30);
 expect(currentDpd({...loan,recordPurpose:'browser_test',scenarioType:'browser_team:fixture'},now)).toBe(36);
});
test('spoken opening is professional, disclosure precedes name, and applying the runtime policy is idempotent',()=>{
 const first=browserPracticePolicy({messages:[{role:'system',content:'Canonical privacy and hardship rules.'}]});
 expect(first.firstMessage.toLowerCase()).not.toMatch(/demo|practice|sample|test/);
 expect(first.firstMessage).toContain('Is now a good time to talk?');
 expect(first.firstMessage).not.toContain('full name');
 expect(first.modelMessages[0].content).toContain('A yes to availability is not recording consent');
 expect(first.modelMessages[0].content).toContain('A name answer alone is not recording consent');
 expect(first.modelMessages[0].content).toContain('For hardship stop payment requests');
 expect(browserPracticePolicy({messages:first.modelMessages}).modelMessages).toEqual(first.modelMessages);
 expect(browserSummaryDefinition.schema.required).toContain('sentiment');
});
test('provider sentiment is explicit and sourced, never invented when analysis is absent',()=>{
 expect(providerSentiment({})).toBeNull();
 expect(providerSentiment({artifact:{structuredOutputs:{s:{name:'servicing_call_summary',result:{sentiment:'frustrated',sentimentReason:'Expressed frustration, then accepted follow-up.'}}}}})).toEqual({label:'frustrated',reason:'Expressed frustration, then accepted follow-up.',source:'provider_ai'});
 expect(providerSentiment({artifact:{structuredOutputs:{s:{name:'servicing_call_summary',result:{sentiment:'medical diagnosis'}}}}})).toBeNull();
});
test('an overnight Monday restriction continues into Tuesday, using its start weekday',()=>{
 const ctx:any={phone:{timezoneIana:'Asia/Kolkata'},activeV1Restrictions:[{timezoneIana:'Asia/Kolkata',dayOfWeek:[1],timeStart:'22:00:00',timeEnd:'02:00:00'}]};
 expect(checkC9V1Restrictions(ctx,new Date('2026-11-30T17:30:00Z')).passed).toBe(false);
 expect(checkC9V1Restrictions(ctx,new Date('2026-11-30T19:30:00Z')).passed).toBe(false);
 expect(checkC9V1Restrictions(ctx,new Date('2026-11-29T19:30:00Z')).passed).toBe(true);
 expect(checkC9V1Restrictions(ctx,new Date('2026-11-30T20:30:00Z')).passed).toBe(true);
});
