import {test,expect} from 'bun:test';
import {assessBrowserName,decodeSpelling,providerNameUtterance,providerNameTurnKey} from '../../src/domain/accounts/BrowserNameVerification';
import {browserPracticePolicy,identitySpeakingPlan} from '../../src/providers/vapi/BrowserCallPolicy';
import {browserTools} from '../../src/providers/vapi/BrowserTools';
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
test('spelling formats normalize and clearly different names remain rejected',()=>{
 for(const spelledFirstName of ['H-E-T-V-I','H. E. T. V. I.','H E T V I','hetvi','aitch ee tee vee eye','Hotel Echo Tango Victor India','H as in Hotel, E as in Echo, T as in Tango, V as in Victor, I as in India']){
  expect(assessBrowserName(expected,{spelledFirstName,spelledLastName:'P-U-R-O-H-I-T',recordingConsent:true}).verified).toBe(true);
 }
 expect(decodeSpelling('double you')).toBe('w');
 for(const fullName of ['Hetvi Patel','Other Person','Hetvi Purohit 123'])expect(assessBrowserName(expected,{fullName,recordingConsent:true}).verified).toBe(false);
});
test('latest correction in one utterance wins even if model arguments contain the old spelling',()=>{
 const result=assessBrowserName(expected,{spelledFirstName:'JTVI',spelledLastName:'PUROHIT'},{recordingConsent:true},'JTVI, P-U-R-O-H-I-T. H-E-T-V-I, P-U-R-O-H-I-T.');
 expect(result.verified).toBe(true);expect(result.usedProviderSpellingCorrection).toBe(true);
 expect(assessBrowserName(expected,{fullName:'Hithvi Purohit. Actually Hetvi Purohit',recordingConsent:true}).verified).toBe(true);
 expect(assessBrowserName(expected,{fullName:'Hetvi Purohit. Actually Other Person',recordingConsent:true}).verified).toBe(false);
 const prose=assessBrowserName(expected,{spelledFirstName:'H-E-T-V-I',spelledLastName:'P-U-R-O-H-I-T',recordingConsent:true},{},'My first name is H-E-T-V-I and my last name is P-U-R-O-H-I-T.');expect(prose.verified).toBe(true);expect(prose.usedProviderSpellingCorrection).toBe(false);
});
test('corrected first name retains an already matched surname and earlier recording consent',()=>{
 const initial=assessBrowserName(expected,{firstName:'Hithvi',recordingConsent:true},{nameCheckState:{lastConfirmed:true,lastScore:1}});expect(initial.missingFields).toEqual(['firstName']);expect(initial.nextAction).toBe('ask_spelling');
 const fixed=assessBrowserName(expected,{spelledFirstName:'H-E-T-V-I'},advance(initial));expect(fixed.verified).toBe(true);
});
test('duplicate tool calls wait without repeating clarification or consuming more questions',()=>{
 let r=assessBrowserName(expected,{firstName:'JTVI',recordingConsent:true},{nameCheckState:{lastConfirmed:true,lastScore:1}},'','turn-1');
 expect(r.nextAction).toBe('ask_spelling');
 for(let i=0;i<5;i++)r=assessBrowserName(expected,{spelledFirstName:'J-T-V-I',spelledLastName:'P-U-R-O-H-I-T'},advance(r),'','turn-1');
 expect(r.nameVerificationAttempts).toBe(1);expect(r.nextAction).toBe('await_reply');expect(r.nameCheckState.clarificationCount).toBe(1);
});
test('clearly different names stop immediately; a later volunteered close correction can still succeed',()=>{
 const wrong=assessBrowserName(expected,{fullName:'Other Person',recordingConsent:true});expect(wrong.nextAction).toBe('end_call');expect(wrong.canRetry).toBe(false);
 expect(assessBrowserName(expected,{fullName:'Hetvi Purohit'},advance(wrong)).verified).toBe(true);
});
test('the reported Purohilt and dropped-P spellings are accepted without a spelling loop',()=>{
 const first=assessBrowserName(expected,{fullName:'Hetvi Purohilt'},{},'','turn-1');expect(first.nameMatches).toBe(true);expect(first.nameSimilarity.last).toBeGreaterThanOrEqual(70);expect(first.nextAction).toBe('ask_recording_permission');
 expect(assessBrowserName(expected,{recordingConsent:true},advance(first),'','turn-2').verified).toBe(true);
 expect(assessBrowserName(expected,{fullName:'My name is— My name is Hetvi Purohilt',recordingConsent:true}).verified).toBe(true);
 expect(assessBrowserName(expected,{fullName:'Yeah, go ahead.'}).nextAction).toBe('ask_name');
 const partial=assessBrowserName(expected,{firstName:'Hetvi',recordingConsent:true});
 const surname=assessBrowserName(expected,{spelledLastName:'U-R-O-H-I-T'},advance(partial),'U-R-O-H-I-T.','turn-last');expect(surname.verified).toBe(true);expect(surname.missingFields).toEqual([]);
});
test('borderline similarity gets one clarification, never an alternating first/last loop',()=>{
 const first=assessBrowserName(expected,{firstName:'JTVI',recordingConsent:true},{nameCheckState:{lastConfirmed:true,lastScore:1}},'','turn-1');expect(first.nextAction).toBe('ask_spelling');expect(first.missingFields).toEqual(['firstName']);
 const close=assessBrowserName(expected,{spelledFirstName:'J-T-V-I'},advance(first),'','turn-2');expect(close.verified).toBe(true);
 const uncertain=assessBrowserName(expected,{spelledFirstName:'X-X-X'},advance(first),'','turn-2');expect(uncertain.nextAction).toBe('end_call');expect(uncertain.canRetry).toBe(false);
});
test('single-letter fragments wait silently and never clear a confirmed first name',()=>{
 const initial=assessBrowserName(expected,{firstName:'Hetvi',recordingConsent:true});
 let state=advance(initial);
 for(const [i,fragment] of ['P','P-U','P-U-R-O-H-I-T'].entries()){
  const r=assessBrowserName(expected,{spelledLastName:fragment},state,fragment,'letter-turn-'+i);
  expect(r.nameCheckState.firstConfirmed).toBe(true);expect(r.nextAction).toBe(i<2?'await_spelling':'continue');state=advance(r);
 }
});
test('missing-name and recording-permission questions have a hard budget',()=>{
 let r=assessBrowserName(expected,{}, {},'','turn-1');expect(r.nextAction).toBe('ask_name');
 r=assessBrowserName(expected,{},advance(r),'','turn-2');expect(r.nextAction).toBe('ask_name');
 r=assessBrowserName(expected,{},advance(r),'','turn-3');expect(r.nextAction).toBe('end_call');
 const name=assessBrowserName(expected,{fullName:'Hetvi Purohit'},{},'','name-turn');expect(name.nextAction).toBe('ask_recording_permission');
 expect(assessBrowserName(expected,{},advance(name),'','unclear-permission').nextAction).toBe('end_call');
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
 expect(text).not.toContain(original);expect(text).toContain('at least 70 percent');expect(text).toContain('LAST complete self-correction');expect(text).toContain('ONE brief clarification');
 const again=browserPracticePolicy({messages:policy.modelMessages});expect(again.modelMessages[0].content).toBe(text);
 const rule=identitySpeakingPlan.customEndpointingRules[0];expect(new RegExp(rule.regex).test('Please spell only your first name')).toBe(true);expect(new RegExp(rule.regex).test('What happened with the payment?')).toBe(false);expect(rule.timeoutSeconds).toBe(3);const letterRule=identitySpeakingPlan.customEndpointingRules[1];expect(new RegExp(letterRule.regex).test('P. U.')).toBe(true);expect(new RegExp(letterRule.regex).test('My full name is Hetvi')).toBe(false);
});

test('spelled letters split across acknowledgements assemble as one surname and an explicit correction replaces a misheard letter',()=>{
 const messages=[{role:'bot',message:'Please spell your surname.'},{role:'user',message:'E.'},{role:'user',message:'P. I said, I said, I said P.'},{role:'bot',message:'Thank you.'},...['U.','R. O.','H. I. T.'].map(message=>({role:'user',message}))];
 const assembled=providerNameUtterance({artifact:{messages}});expect(decodeSpelling(assembled).replace(/[^a-z]/g,'')).toBe('purohit');
 const first=assessBrowserName(expected,{firstName:'Hetvi',recordingConsent:true});
 expect(assessBrowserName(expected,{spelledLastName:'T'},advance(first),assembled,'letters-complete').verified).toBe(true);
 const turn=providerNameTurnKey({artifact:{messages}});expect(providerNameTurnKey({artifact:{messages:[...messages,{role:'tool_calls'}]}})).toBe(turn);
 expect(providerNameTurnKey({artifact:{messages:[...messages,{role:'user',message:'New reply'}]}})).not.toBe(turn);
});
test('the previous exact-attempt prompt clause is removed rather than left in conflict with the new policy',()=>{
 const old='The backend counts at most two distinct complete mismatching name submissions. Partial names, consent-only follow-ups and duplicate checks are clarification, not failed attempts. Follow nextAction exactly: verified false with canRetry true is NOT a final rejection. A volunteered corrected spelling must be evaluated before ending. Never invent additional verification questions.';
 expect(browserPracticePolicy({messages:[{role:'system',content:old}]}).modelMessages[0].content).not.toContain(old);
});
test('verification cannot automatically interrupt letters with a request-start acknowledgement',()=>{
 const tools=browserTools('https://example.invalid/callback');
 expect(tools.find(t=>t.function.name==='verify_identity')?.messages.filter(m=>m.type==='request-start')).toEqual([{type:'request-start',content:''}]);
 expect(tools.find(t=>t.function.name==='send_payment_link')?.messages[0].content).toContain('send that text');
});

// Missing request-start triggers Vapi defaults; [] is not silence.
test('read-only and bookkeeping tools explicitly suppress provider filler defaults',()=>{
 const tools=browserTools('https://example.invalid/callback');
 for(const name of ['verify_identity','get_borrower_context','log_disposition','prepare_closing']){
  const tool=tools.find(t=>t.function.name===name)!;
  expect(tool.messages.filter(m=>m.type==='request-start')).toEqual([{type:'request-start',content:''}]);
 }
});
test('read-back discloses the accepted name only after both match and recording permission',()=>{
 const expected={firstName:'Hetvi',lastName:'Purohit'};
 const accepted=assessBrowserName(expected,{fullName:'Hetvi Purohilt',recordingConsent:true});
 expect(accepted.verified).toBe(true);expect(accepted.acceptedName).toBe('Hetvi Purohit');
 expect(assessBrowserName(expected,{fullName:'Hetvi Purohilt'}).acceptedName).toBeUndefined();
 expect(assessBrowserName(expected,{fullName:'John Smith',recordingConsent:true}).acceptedName).toBeUndefined();
});

test('a blank dashboard template cannot remove the full servicing policy or duplicate it on reapplication',()=>{
 const p=browserPracticePolicy({messages:[{role:'system',content:'This is a blank template with minimal defaults.'}]});
 const text=p.modelMessages[0].content;expect(text).toContain('EARLY-STAGE DELINQUENCY VOICE AGENT');expect(text).toContain('Do not announce unavailable SMS');expect(text).toContain('Never invent another surname');
 expect(browserPracticePolicy({messages:p.modelMessages}).modelMessages).toEqual(p.modelMessages);
});


test('reported Hidve Purohit is accepted by full-name score without asking for spelling',()=>{
 for(const fullName of ['Hidve Purohit','Hithvi Purohit']){const r=assessBrowserName(expected,{fullName,recordingConsent:true});expect(r.verified).toBe(true);expect(r.nextAction).toBe('continue');expect(r.nameSimilarity.wholeNameAccepted).toBe(true);}
 expect(assessBrowserName(expected,{fullName:'Hidve Purohit'}).nextAction).toBe('ask_recording_permission');
 expect(assessBrowserName(expected,{fullName:'Other Purohit',recordingConsent:true}).verified).toBe(false);
});

test('Hindi and Urdu English-letter spellings recover a pending first name without losing surname or consent',()=>{
 const prior={recordingConsent:true,nameCheckState:{lastConfirmed:true,lastScore:1,firstScore:0.4,pendingField:'first',clarificationCount:1}};
 for(const spelled of ['एच ई टी वी आई','ایچ ای ٹی وی آئی']){expect(decodeSpelling(spelled)).toBe('hetvi');expect(assessBrowserName(expected,{spelledFirstName:spelled},prior).verified).toBe(true);expect(assessBrowserName(expected,{spelledFirstName:'unrecognized'},prior,spelled).verified).toBe(true);}
 expect(assessBrowserName(expected,{spelledFirstName:'अचु ए टी वी आई'},prior).nextAction).toBe('await_spelling');
});


test('joined clipped HTTVIPUR preserves the close first name and needs only the surname correction',()=>{
 const a=assessBrowserName(expected,{fullName:'HTTVIPUR',recordingConsent:true});expect(a.nameCheckState.firstConfirmed).toBe(true);
 const b=assessBrowserName(expected,{spelledLastName:'P-U-R-O-H-I-T'},advance(a));expect(b.verified).toBe(true);expect(b.nextAction).toBe('continue');
 const bad=assessBrowserName(expected,{fullName:'Other Person',recordingConsent:true});expect(bad.closingMessage).toContain('audio');expect(bad.message).toContain('endCall');
});


test('a Devanagari full-name transcription gets one English spelling clarification, not a wrong-person rejection',()=>{
 const r=assessBrowserName(expected,{fullName:'हेतवे पुरोहित'},{},'हेतवे पुरोहित.','native-turn');
 expect(r.verified).toBe(false);expect(r.nextAction).toBe('ask_spelling');expect(r.nameVerificationAttempts).toBe(0);
 expect(assessBrowserName(expected,{fullName:'हेतवे पुरोहित'},advance(r),'हेतवे पुरोहित.','native-turn').nextAction).toBe('await_reply');expect(r.message).toContain('English letters');
 const corrected=assessBrowserName(expected,{fullName:'Hetvi Purohit'},advance(r),'Hetvi Purohit','corrected-turn');
 expect(corrected.nameMatches).toBe(true);expect(corrected.verified).toBe(false);expect(corrected.nextAction).toBe('ask_recording_permission');
 expect(assessBrowserName(expected,{recordingConsent:true},advance(corrected),'Yes, you have my permission.','consent-turn').verified).toBe(true);
});

test('native-script recovery remains bounded and never accepts a model-supplied transliteration without clarification',()=>{
 const r=assessBrowserName(expected,{fullName:'Hetvi Purohit',recordingConsent:true},{},'हेतवे पुरोहित','native-turn');
 expect(r.verified).toBe(false);expect(r.nextAction).toBe('ask_spelling');
 const again=assessBrowserName(expected,{fullName:'हेतवे पुरोहित'},advance(r),'हेतवे पुरोहित','second-turn');
 expect(again.nextAction).toBe('end_call');expect(again.closingMessage).toContain('audio');
});


test('verification completion reinforces the explanation and the hang-up tool cannot replace it with a generic goodbye',()=>{
 const tools=browserTools('https://example.invalid/callback');
 expect(tools.find(t=>t.function.name==='verify_identity')?.messages.find(m=>m.type==='request-complete')).toMatchObject({role:'system',content:expect.stringContaining('closingMessage')});
 expect(tools.find(t=>t.type==='endCall')?.messages).toEqual([{type:'request-start',content:''}]);
});


test('Ravi, Devang Kamdar and Hiren are supported without restricting verification to example names',()=>{
 for(const person of [{firstName:'Ravi',lastName:''},{firstName:'Devang',lastName:'Kamdar'},{firstName:'Hiren',lastName:''},{firstName:'Asha',lastName:'Rao'}]){
  const fullName=[person.firstName,person.lastName].filter(Boolean).join(' ');
  expect(assessBrowserName(person,{fullName,recordingConsent:true}).verified).toBe(true);
  expect(assessBrowserName(person,{fullName:'Other Person',recordingConsent:true}).verified).toBe(false);
 }
 for(const [person,native] of [[{firstName:'Ravi',lastName:''},'रवि'],[{firstName:'Devang',lastName:'Kamdar'},'देवांग कामदार'],[{firstName:'Hiren',lastName:''},'हिरेन']] as const)expect(assessBrowserName(person,{fullName:native}).nextAction).toBe('ask_spelling');
});
