import {test,expect} from 'bun:test';
import {assessBrowserName,decodeSpelling,providerNameUtterance} from '../../src/domain/accounts/BrowserNameVerification';
import {browserPracticePolicy,identitySpeakingPlan} from '../../src/providers/vapi/BrowserCallPolicy';
const expected={firstName:'Hetvi',lastName:'Purohit'};
const advance=(result:any)=>({nameCheckState:result.nameCheckState,nameVerificationAttempts:result.nameVerificationAttempts,recordingConsent:result.recordingConsent,recordingConsentDeclined:result.recordingConsentDeclined,browserNameVerified:result.verified});
test('partial names ask only for missing parts and do not count as failures',()=>{
 const first=assessBrowserName(expected,{fullName:'Hetvi',recordingConsent:true});expect(first.verified).toBe(false);expect(first.nextAction).toBe('ask_last_name');expect(first.nameVerificationAttempts).toBe(0);
 expect(assessBrowserName(expected,{lastName:'Purohit'},advance(first)).verified).toBe(true);
 const last=assessBrowserName(expected,{lastName:'Purohit'});expect(last.nextAction).toBe('ask_first_name');expect(assessBrowserName(expected,{firstName:'Hetvi',recordingConsent:true},advance(last)).verified).toBe(true);
});
test('a consent-only follow-up preserves a previously matched full name',()=>{
 const name=assessBrowserName(expected,{fullName:'Hetvi Purohit'});expect(name.nextAction).toBe('ask_recording_permission');
 expect(assessBrowserName(expected,{recordingConsent:true},advance(name)).verified).toBe(true);
 expect(assessBrowserName(expected,{recordingConsent:true}).nextAction).toBe('ask_name');
});
test('spelling formats, letter names and phonetic alphabet input normalize without fuzzy authorization',()=>{
 for(const spelledFirstName of ['H-E-T-V-I','H. E. T. V. I.','H E T V I','hetvi','aitch ee tee vee eye','Hotel Echo Tango Victor India','H as in Hotel, E as in Echo, T as in Tango, V as in Victor, I as in India']){
  expect(assessBrowserName(expected,{spelledFirstName,spelledLastName:'P-U-R-O-H-I-T',recordingConsent:true}).verified).toBe(true);
 }
 expect(decodeSpelling('double you')).toBe('w');
 for(const fullName of ['Hithvi Purohit','JTVI Purohit','Hetvi Patel','Other Person','Hetvi Purohit 123'])expect(assessBrowserName(expected,{fullName,recordingConsent:true}).verified).toBe(false);
});
test('latest correction in one utterance wins even if model arguments contain the old spelling',()=>{
 const result=assessBrowserName(expected,{spelledFirstName:'JTVI',spelledLastName:'PUROHIT'},{recordingConsent:true},'JTVI, P-U-R-O-H-I-T. H-E-T-V-I, P-U-R-O-H-I-T.');
 expect(result.verified).toBe(true);expect(result.usedProviderSpellingCorrection).toBe(true);
 expect(assessBrowserName(expected,{fullName:'Hithvi Purohit. Actually Hetvi Purohit',recordingConsent:true}).verified).toBe(true);
 expect(assessBrowserName(expected,{fullName:'Hetvi Purohit. Actually Other Person',recordingConsent:true}).verified).toBe(false);
 const prose=assessBrowserName(expected,{spelledFirstName:'H-E-T-V-I',spelledLastName:'P-U-R-O-H-I-T',recordingConsent:true},{},'My first name is H-E-T-V-I and my last name is P-U-R-O-H-I-T.');expect(prose.verified).toBe(true);expect(prose.usedProviderSpellingCorrection).toBe(false);
});
test('corrected first name retains an already matched surname and earlier recording consent',()=>{
 const initial=assessBrowserName(expected,{fullName:'Hithvi Purohit',recordingConsent:true});expect(initial.missingFields).toEqual(['firstName']);expect(initial.nextAction).toBe('ask_spelling');
 const fixed=assessBrowserName(expected,{spelledFirstName:'H-E-T-V-I'},advance(initial));expect(fixed.verified).toBe(true);
});
test('repeated equivalent failures and consent questions do not exhaust attempts',()=>{
 let r=assessBrowserName(expected,{fullName:'JTVI Purohit',recordingConsent:true});
 for(let i=0;i<5;i++)r=assessBrowserName(expected,{spelledFirstName:'J-T-V-I',spelledLastName:'P-U-R-O-H-I-T'},advance(r));
 expect(r.nameVerificationAttempts).toBe(1);expect(r.canRetry).toBe(true);
 expect(assessBrowserName(expected,{},advance(r)).nameVerificationAttempts).toBe(1);
});
test('two different complete mismatches can stop, but a volunteered correction still verifies',()=>{
 let prior:any={recordingConsent:true},result:any;
 for(const fullName of ['Other One','Other Two']){result=assessBrowserName(expected,{fullName},prior);prior=advance(result);}
 expect(result.nextAction).toBe('end_call');expect(result.canRetry).toBe(false);
 expect(assessBrowserName(expected,{fullName:'Hetvi Purohit'},prior).verified).toBe(true);
});
test('recording refusal, revocation and wrong-person/refusal statements remain authoritative',()=>{
 const valid=assessBrowserName(expected,{fullName:'Hetvi Purohit',recordingConsent:true});
 for(const response of [{recordingConsent:false},{notBorrower:true},{declinedVerification:true}]){const r=assessBrowserName(expected,response,advance(valid));expect(r.verified).toBe(false);expect(r.nextAction).toBe('end_call');}
 expect(assessBrowserName(expected,{fullName:'Hetvi Purohit',recordingConsent:'yes'}).verified).toBe(false);
 const refused=assessBrowserName(expected,{fullName:'Hetvi Purohit',recordingConsent:false});expect(assessBrowserName(expected,{},advance(refused)).verified).toBe(false);
 expect(assessBrowserName(expected,{fullName:'Hetvi Purohit',recordingConsent:true},{},'I do not consent to recording.').verified).toBe(false);
 expect(assessBrowserName(expected,{fullName:'Hetvi Purohit',recordingConsent:true},{},'You have the wrong number.').nextAction).toBe('end_call');
});
test('compound names and ordinary accent/apostrophe/hyphen formatting are supported exactly',()=>{
 expect(assessBrowserName({firstName:'José Luis',lastName:"O’Neill"},{firstName:'Jose Luis',lastName:"O'Neill",recordingConsent:true}).verified).toBe(true);
 expect(assessBrowserName({firstName:'Anne-Marie',lastName:'van der Meer'},{fullName:'Anne Marie van der Meer',recordingConsent:true}).verified).toBe(true);
 expect(assessBrowserName(expected,{fullName:'Unknown Hetvi Purohit',recordingConsent:true}).verified).toBe(false);
});
test('provider context uses the last user turn, never the assistant or a model-selected earlier candidate',()=>{
 expect(providerNameUtterance({artifact:{messages:[{role:'user',message:'old'},{role:'assistant',message:'not evidence'},{role:'user',message:'latest'}]}})).toBe('latest');
 expect(providerNameUtterance({artifact:{messages:[{role:'assistant',message:'Hetvi Purohit'}]}})).toBe('');
 expect(providerNameUtterance({artifact:{messages:[]},messages:[{role:'user',message:'latest fallback'}]})).toBe('latest fallback');
});
test('saved prompt and per-call policy agree on clarification, latest correction and complete mismatch limits',()=>{
 const original="The maximum is two verification attempts for this PoC unless trusted configuration specifies a stricter limit. Do not keep probing or invent alternative questions.";
 const policy=browserPracticePolicy({messages:[{role:'system',content:original}]});const text=policy.modelMessages[0].content;
 expect(text).not.toContain(original);expect(text).toContain('two distinct complete mismatching');expect(text).toContain('LAST complete correction');expect(text).toContain('canRetry true');
 const again=browserPracticePolicy({messages:policy.modelMessages});expect(again.modelMessages[0].content).toBe(text);
 const rule=identitySpeakingPlan.customEndpointingRules[0];expect(new RegExp(rule.regex).test('Please spell only your first name')).toBe(true);expect(new RegExp(rule.regex).test('What happened with the payment?')).toBe(false);expect(rule.timeoutSeconds).toBe(2);
});
