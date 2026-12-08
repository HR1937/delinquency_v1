import { expect, test } from 'bun:test';
import { TelephoneDestinationPolicy } from '../../src/providers/twilio/TelephoneDestinationPolicy';
const number='+15555550401';
function client(type='Trial',numbers:string[]=[],status='active') {
  let reads=0;
  return {api:{accounts:()=>({fetch:async()=>({sid:'isolated-account',ownerAccountSid:'isolated-account',type,status})})},outgoingCallerIds:{list:async()=>{reads++;return numbers.map(phoneNumber=>({phoneNumber}));}},reads:()=>reads};
}
test('trial telephone destination is blocked unless provider verification exists',async()=>{
  const blocked=await TelephoneDestinationPolicy.check(number,client());expect(blocked.permitted).toBe(false);expect(blocked.code).toBe('TWILIO_DESTINATION_NOT_VERIFIED');
  const passed=await TelephoneDestinationPolicy.check(number,client('Trial',[number]));expect(passed.permitted).toBe(true);expect(passed.verificationRequired).toBe(true);expect(passed.message).toContain('other dispatch checks');
});
test('full account passes this provider rule without requiring a trial allowlist',async()=>{
  const mock=client('Full');const result=await TelephoneDestinationPolicy.check(number,mock);expect(result.permitted).toBe(true);expect(result.verificationRequired).toBe(false);expect(mock.reads()).toBe(0);
});
test('inactive accounts and failed checks remain blocked',async()=>{
  expect((await TelephoneDestinationPolicy.check(number,client('Trial',[],'suspended'))).code).toBe('TWILIO_ACCOUNT_INACTIVE');
  expect((await TelephoneDestinationPolicy.check(number,{api:{accounts:()=>({fetch:async()=>{throw new Error('isolated failure');}})}})).code).toBe('TWILIO_DESTINATION_CHECK_FAILED');
  expect((await TelephoneDestinationPolicy.check(number,client('unrecognized'))).permitted).toBe(false);
});
test('subaccounts retain their owning trial account restriction',async()=>{
  const mock=client('Full');mock.api.accounts=(id?:string)=>({fetch:async()=>id==='parent'?{sid:'parent',ownerAccountSid:'parent',type:'Trial',status:'active'}:{sid:'child',ownerAccountSid:'parent',type:'Full',status:'active'}});
  expect((await TelephoneDestinationPolicy.check(number,mock)).code).toBe('TWILIO_DESTINATION_NOT_VERIFIED');
});
