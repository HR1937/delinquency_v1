import {createHash} from 'node:crypto';

const key=(value:string)=>value.normalize('NFKD').replace(/\p{M}/gu,'').toLocaleLowerCase('en').replace(/[^\p{L}\p{N}]/gu,'');
const alphabet:Record<string,string>={alpha:'a',bravo:'b',charlie:'c',delta:'d',echo:'e',foxtrot:'f',golf:'g',hotel:'h',india:'i',juliet:'j',juliett:'j',kilo:'k',lima:'l',mike:'m',november:'n',oscar:'o',papa:'p',quebec:'q',romeo:'r',sierra:'s',tango:'t',uniform:'u',victor:'v',whiskey:'w',xray:'x',yankee:'y',zulu:'z',ay:'a',bee:'b',see:'c',dee:'d',ee:'e',ef:'f',gee:'g',aitch:'h',eye:'i',jay:'j',kay:'k',el:'l',em:'m',en:'n',oh:'o',pee:'p',cue:'q',ar:'r',ess:'s',tee:'t',you:'u',vee:'v',ex:'x',why:'y',zee:'z',zed:'z'};
export function decodeSpelling(value:string){
 const text=value.normalize('NFKC').toLowerCase().replace(/\b([a-z])\s+(?:as in|for)\s+[a-z]+/g,'$1').replace(/\bdouble[ -]?you\b/g,'w');
 const tokens=text.split(/[\s,.-]+/).filter(Boolean);
 if(tokens.length>1&&tokens.every(t=>/^[a-z]$/.test(t)||alphabet[t]))return tokens.map(t=>alphabet[t]||t).join('');
 return text;
}
const collapseLetters=(text:string)=>text.replace(/\b[a-z](?:[-.]+[a-z]){1,}\b/gi,p=>p.replace(/[-.]/g,'')).replace(/\b(?:[a-z]\s+){2,}[a-z]\b/gi,p=>p.replace(/\s/g,''));
export function latestNameText(value:string){
 // Sentence/correction boundaries choose the latest statement, never the candidate closest to the expected name.
 const text=collapseLetters(value.trim().slice(0,1000));
 const clauses=text.split(/[.!?;]+|\b(?:actually|sorry|i mean|correction)\b|\bno\s*,/gi).map(v=>v.trim()).filter(Boolean);
 return (clauses.at(-1)||'').replace(/^(?:(?:okay|yes|yeah)[,\s]+)*(?:my (?:full )?name is|i am|i'm|this is)\s+/i,'').trim();
}
/** Only the authenticated provider message supplies this; the model's tool arguments cannot overwrite it. */
export function providerNameUtterance(message:any){
 const messages=[message.artifact?.messages,message.messages,message.artifact?.messagesOpenAIFormatted].find(v=>Array.isArray(v)&&v.length);
 if(!messages)return '';
 const last=messages.filter(m=>m.role==='user').at(-1);
 const text=last?.message||last?.content;
 return typeof text==='string'?text.slice(0,1000):'';
}
type ExpectedName=string|{firstName:string;lastName:string};
export function assessBrowserName(expected:ExpectedName,response:Record<string,any>,prior:Record<string,any>={},providerUtterance=''){
 const parts=typeof expected==='string'?expected.trim().split(/\s+/):[];
 const first=typeof expected==='string'?parts[0]||'':expected.firstName;
 const last=typeof expected==='string'?parts.slice(1).join(' '):expected.lastName;
 const expectedKey=key(`${first} ${last}`),firstKey=key(first),lastKey=key(last);
 const state=prior.nameCheckState||{};
 let firstConfirmed=state.firstConfirmed===true,lastConfirmed=state.lastConfirmed===true;
 // Older verified sessions remain verified on consent-only follow-ups, but explicit changes are checked again.
 if(prior.browserNameVerified===true&&!prior.nameCheckState){firstConfirmed=true;lastConfirmed=true;}
 const recordingRefusal=/\b(?:do not|don't)\s+(?:consent|agree)\b|\b(?:do not|don't|stop)\s+record(?:ing)?\b/i.test(providerUtterance);
 const wrongPerson=/^\s*(?:no[, ]+)?(?:i(?:'m| am) not (?:the borrower|the account holder)|you (?:have |have got |got )?(?:the )?wrong (?:person|number))/i.test(providerUtterance);
 const consentDeclined=recordingRefusal||response.recordingConsent===false||(response.recordingConsent===undefined&&prior.recordingConsentDeclined===true);
 const consent=consentDeclined?false:response.recordingConsent===true||prior.recordingConsent===true;
 let full=typeof response.fullName==='string'?latestNameText(response.fullName):'';
 let suppliedFirst=typeof response.spelledFirstName==='string'?decodeSpelling(response.spelledFirstName):typeof response.firstName==='string'?response.firstName:'';
 let suppliedLast=typeof response.spelledLastName==='string'?decodeSpelling(response.spelledLastName):typeof response.lastName==='string'?response.lastName:'';
 const hasSpelling=/\b[a-z](?:[\s.-]+[a-z]){2,}\b/i.test(providerUtterance);
 const negated=/\b(?:not|isn't|is not|someone else|wrong person)\b/i.test(providerUtterance);
 let usedProviderSpellingCorrection=false;
 const candidate=latestNameText(providerUtterance);
 const unambiguous=candidate.trim().split(/\s+/).length<=5&&!/\b(?:my|name|first|last|is|and|for|as|in|please|thanks|thank|yes)\b/i.test(candidate);
 if(hasSpelling&&!negated&&unambiguous){full=candidate;suppliedFirst='';suppliedLast='';usedProviderSpellingCorrection=true;}
 let mismatch=false,hasInput=false;
 const valid=(value:string)=>!!key(value)&&value.length<=200;
 if(suppliedFirst||suppliedLast){
  if(suppliedFirst){hasInput=true;firstConfirmed=valid(suppliedFirst)&&key(suppliedFirst)===firstKey;mismatch ||= !firstConfirmed;}
  if(suppliedLast){hasInput=true;lastConfirmed=valid(suppliedLast)&&key(suppliedLast)===lastKey;mismatch ||= !lastConfirmed;}
 }else if(full){
  hasInput=true;const value=key(full);
  if(valid(full)&&value===expectedKey&&!!firstKey){firstConfirmed=true;lastConfirmed=true;}
  else if(valid(full)&&value===firstKey&&!!lastKey){firstConfirmed=true;}
  else if(valid(full)&&value===lastKey&&!!firstKey){lastConfirmed=true;}
  else{const words=full.replace(/[,]+/g,' ').trim().split(/\s+/),count=first.trim().split(/\s+/).length;
   firstConfirmed=valid(full)&&words.length>count&&key(words.slice(0,count).join(' '))===firstKey;
   lastConfirmed=valid(full)&&words.length>count&&key(words.slice(count).join(' '))===lastKey;mismatch=true;
  }
 }
 const effectiveKey=suppliedFirst||suppliedLast?key(`${suppliedFirst||(firstConfirmed?first:'')} ${suppliedLast||(lastConfirmed?last:'')}`):key(full);
 const fingerprint=hasInput?createHash('sha256').update(effectiveKey).digest('hex'):'';
 const fingerprints:Array<string>=Array.isArray(state.mismatchFingerprints)?state.mismatchFingerprints:[];
 const completeSubmission=!!(suppliedFirst&&suppliedLast||suppliedFirst&&lastConfirmed||suppliedLast&&firstConfirmed||full.trim().split(/\s+/).length>1);
 const distinctMismatch=mismatch&&completeSubmission&&!fingerprints.includes(fingerprint);
 const attempts=Math.max(0,Number(prior.nameVerificationAttempts)||0)+(distinctMismatch?1:0);
 const nameMatches=!!expectedKey&&firstConfirmed&&lastConfirmed;
 const stopped=wrongPerson||response.notBorrower===true||response.declinedVerification===true||consentDeclined;
 const verified=nameMatches&&consent&&!stopped;
 const missingFields=!firstConfirmed&&!lastConfirmed?['firstName','lastName']:!firstConfirmed?['firstName']:!lastConfirmed?['lastName']:[];
 const nextAction=stopped?'end_call':verified?'continue':nameMatches?'ask_recording_permission':attempts>=2?'end_call':mismatch?'ask_spelling':!hasInput&&!firstConfirmed&&!lastConfirmed?'ask_name':!firstConfirmed?'ask_first_name':'ask_last_name';
 const instruction=verified?'Name and recording permission confirmed. Call get_borrower_context now and continue.':stopped?'Respect the refusal, wrong-person statement or recording refusal. Do not disclose account details; end politely.':nextAction==='end_call'?'Two distinct complete mismatching name submissions remain unconfirmed. Do not disclose account details. Offer the available human assistance or end politely. A new volunteered correction must still be evaluated.':nextAction==='ask_recording_permission'?'Name is confirmed. Ask only for recording permission; do not ask for the name again.':nextAction==='ask_last_name'?'Only the first name is confirmed. Ask for the surname, not both names or an invented identity.':nextAction==='ask_first_name'?'The surname is confirmed. Ask only for the first name.':nextAction==='ask_name'?'No usable name was supplied. Ask for the full name, one question at a time.':'This is a clarification, NOT a final identity rejection. Ask only for the unconfirmed name part to be spelled slowly. Retain confirmed parts and recording consent. Use the LAST correction from the complete utterance, not an earlier misheard spelling. Do not end or claim verification is impossible while this nextAction asks for clarification.';
 return {verified,nameMatches,recordingConsent:consent,recordingConsentDeclined:consentDeclined,nameVerificationAttempts:attempts,nextAction,missingFields,canRetry:!stopped&&!verified&&attempts<2,usedProviderSpellingCorrection,
  nameCheckState:{firstConfirmed,lastConfirmed,mismatchFingerprints:[...fingerprints,...(distinctMismatch?[fingerprint]:[])].slice(-2)},message:instruction};
}
