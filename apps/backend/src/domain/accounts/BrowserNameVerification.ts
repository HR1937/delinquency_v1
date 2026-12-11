import {createHash} from 'node:crypto';

const key=(value:string)=>value.normalize('NFKD').replace(/\p{M}/gu,'').toLocaleLowerCase('en').replace(/[^\p{L}\p{N}]/gu,'');
const alphabet:Record<string,string>={alpha:'a',bravo:'b',charlie:'c',delta:'d',echo:'e',foxtrot:'f',golf:'g',hotel:'h',india:'i',juliet:'j',juliett:'j',kilo:'k',lima:'l',mike:'m',november:'n',oscar:'o',papa:'p',quebec:'q',romeo:'r',sierra:'s',tango:'t',uniform:'u',victor:'v',whiskey:'w',xray:'x',yankee:'y',zulu:'z',ay:'a',bee:'b',see:'c',dee:'d',ee:'e',ef:'f',gee:'g',aitch:'h',eye:'i',jay:'j',kay:'k',el:'l',em:'m',en:'n',oh:'o',pee:'p',cue:'q',ar:'r',ess:'s',tee:'t',you:'u',vee:'v',ex:'x',why:'y',zee:'z',zed:'z'};
const nativeLetters:Record<string,string>={'एच':'h','ऐच':'h','ई':'e','इ':'e','ए':'a','टी':'t','वी':'v','आई':'i','पी':'p','यू':'u','आर':'r','ओ':'o','बी':'b','सी':'c','डी':'d','एफ':'f','जी':'g','जे':'j','के':'k','एल':'l','एम':'m','एन':'n','क्यू':'q','एस':'s','डब्ल्यू':'w','एक्स':'x','वाय':'y','ज़ेड':'z','ایچ':'h','ای':'e','اے':'a','ٹی':'t','وی':'v','آئی':'i','پی':'p','یو':'u','آر':'r','او':'o','بی':'b','سی':'c','ڈی':'d','ایف':'f','جی':'g','جے':'j','کے':'k','ایل':'l','ایم':'m','این':'n','کیو':'q','ایس':'s','ڈبلیو':'w','ایکس':'x','وائی':'y','زیڈ':'z'};
export function decodeSpelling(value:string){
 const text=value.normalize('NFKC').toLowerCase().replace(/\b([a-z])\s+(?:as in|for)\s+[a-z]+/g,'$1').replace(/\bdouble[ -]?you\b/g,'w');
 const tokens=text.split(/[\s,.-]+/).filter(Boolean).map(t=>nativeLetters[t]||t);
 if(tokens.length>1&&tokens.every(t=>/^[a-z]$/.test(t)||alphabet[t]))return tokens.map(t=>alphabet[t]||t).join('');
 return text;
}
const collapseLetters=(text:string)=>text.replace(/\b[a-z](?:[-.]+[a-z]){1,}\b/gi,p=>p.replace(/[-.]/g,'')).replace(/\b(?:[a-z]\s+){2,}[a-z]\b/gi,p=>p.replace(/\s/g,''));
export function latestNameText(value:string){
 if(/^(?:[a-z](?:[\s,.-]+|$))+$/i.test(value.trim()))return decodeSpelling(value.trim());
 // Sentence/correction boundaries choose the latest statement, never the candidate closest to the expected name.
 const text=collapseLetters(value.trim().slice(0,1000));
 const clauses=text.split(/[.!?;]+|\b(?:actually|sorry|i mean|correction)\b|\bno\s*,/gi).map(v=>v.trim()).filter(Boolean);
 let latest=clauses.at(-1)||'';
 for(let i=0;i<3;i++){const next=latest.replace(/^(?:(?:okay|yes|yeah)[,\s]+)*(?:my (?:full )?name is|i am|i'm|this is)[\s—-]+/i,'').trim();if(next===latest)break;latest=next;}
 return latest;
}
/** Only the authenticated provider message supplies this; the model's tool arguments cannot overwrite it. */
export function providerNameUtterance(message:any){
 const messages=[message.artifact?.messages,message.messages,message.artifact?.messagesOpenAIFormatted].find(v=>Array.isArray(v)&&v.length);
 if(!messages)return '';
 const last=messages.filter(m=>m.role==='user').at(-1);
 const text=last?.message||last?.content;
 if(typeof text!=='string')return '';
 const fragments:string[]=[];let prompted=false;
 for(const m of messages){
  const value=m.message||m.content;if(typeof value!=='string')continue;
  if(['assistant','bot'].includes(m.role)&&/spell|letter by letter|phonetic/i.test(value)){fragments.length=0;prompted=true;continue;}
  if(m.role!=='user'||!prompted)continue;
  const correction=/i said|i mean|actually/i.test(value);
  const clean=correction?value.split(/i said|i mean|actually/gi).at(-1)!.trim():value.trim();
  if(!/^(?:[a-z](?:[\s,.-]+|$))+$/i.test(clean)){fragments.length=0;continue;}
  if(correction&&fragments.length)fragments.pop();fragments.push(clean);
 }
 return (fragments.length>1?fragments.join(' '):text).slice(0,1000);
}
export function providerNameTurnKey(message:any){
 const messages=[message.artifact?.messages,message.messages,message.artifact?.messagesOpenAIFormatted].find(v=>Array.isArray(v)&&v.length)||[];
 const index=messages.findLastIndex((m:any)=>m.role==='user');if(index<0)return '';
 const last=messages[index];return createHash('sha256').update(JSON.stringify([last.time??last.secondsFromStart??index,last.message||last.content])).digest('hex');
}
/** A deterministic edit-similarity score, not a speech-recognition confidence or authentication probability. */
export function nameSimilarity(a:string,b:string){
 const x=Array.from(key(a)),y=Array.from(key(b));if(!x.length||!y.length)return 0;
 let row=y.map((_,i)=>i+1);row.unshift(0);
 for(let i=0;i<x.length;i++){const next=[i+1];for(let j=0;j<y.length;j++)next.push(Math.min(next[j]+1,row[j+1]+1,row[j]+(x[i]===y[j]?0:1)));row=next;}
 return 1-row[y.length]/Math.max(x.length,y.length);
}
export const NAME_MATCH_POLICY={accept:0.70,afterClarification:0.60,clearlyDifferent:0.40,acceptFullName:0.70,maxClarifications:1,maxNameQuestions:2,maxPermissionQuestions:1};
type ExpectedName=string|{firstName:string;lastName:string};
export function assessBrowserName(expected:ExpectedName,response:Record<string,any>,prior:Record<string,any>={},providerUtterance='',providerTurn=''){
 const words=typeof expected==='string'?expected.trim().split(/\s+/):[];
 const first=typeof expected==='string'?words[0]||'':expected.firstName,last=typeof expected==='string'?words.slice(1).join(' '):expected.lastName;
 const state=prior.nameCheckState||{},policy=NAME_MATCH_POLICY;
 let firstScore=state.firstScore??(state.firstConfirmed||prior.browserNameVerified?1:0),lastScore=state.lastScore??(state.lastConfirmed||prior.browserNameVerified?1:0);
 let full=typeof response.fullName==='string'?latestNameText(response.fullName):'';
 if(/^(?:(?:yeah|yes|okay|ok|sure)[,\s.!]*)*(?:go ahead)[\s.!]*$/i.test(full))full='';
 let suppliedFirst=typeof response.spelledFirstName==='string'?decodeSpelling(response.spelledFirstName):typeof response.firstName==='string'?response.firstName:'';
 let suppliedLast=typeof response.spelledLastName==='string'?decodeSpelling(response.spelledLastName):typeof response.lastName==='string'?response.lastName:'';
 const nativeDecoded=decodeSpelling(providerUtterance),nativeSpelling=/[\p{Script=Devanagari}\p{Script=Arabic}]/u.test(providerUtterance)&&/^[a-z]+$/.test(nativeDecoded);
 const candidate=latestNameText(nativeSpelling?nativeDecoded:providerUtterance),hasSpelling=nativeSpelling||/\b[a-z](?:[\s.-]+[a-z]){2,}\b/i.test(providerUtterance);
 const unambiguous=candidate.trim().split(/\s+/).length<=5&&!/\b(?:my|name|first|last|is|and|for|as|in|please|thanks|thank|yes|not)\b/i.test(candidate);
 let usedProviderSpellingCorrection=false;
 if(hasSpelling&&unambiguous){
  const single=!/[\s,]/.test(candidate);
  const target=state.pendingField||(suppliedLast&&key(suppliedLast)===key(candidate)?'last':suppliedFirst&&key(suppliedFirst)===key(candidate)?'first':firstScore>=policy.accept&&lastScore<policy.accept?'last':lastScore>=policy.accept&&firstScore<policy.accept?'first':null);
  if(key(candidate)===key(first+last)){full=candidate;suppliedFirst='';suppliedLast='';}
  else if(single&&target){full='';suppliedFirst=target==='first'?candidate:'';suppliedLast=target==='last'?candidate:'';}
  else if(!single||key(candidate)===key(first+last)){full=candidate;suppliedFirst='';suppliedLast='';}
  usedProviderSpellingCorrection=true;
 }
 if(full&&!suppliedFirst&&!suppliedLast){
  if(key(full)===key(first+last)){suppliedFirst=first;suppliedLast=last;}
  else if(!/\s/.test(full)&&key(full).length>=key(first).length+3&&nameSimilarity(key(full).slice(0,key(first).length),first)>=policy.accept&&key(last).startsWith(key(full).slice(key(first).length))){suppliedFirst=key(full).slice(0,key(first).length);suppliedLast=key(full).slice(key(first).length);}
  else if(state.pendingField==='last'&&!/\s/.test(full)){suppliedLast=full;}
  else if(state.pendingField==='first'&&!/\s/.test(full)){suppliedFirst=full;}
  else if(key(full)===key(first)){suppliedFirst=full;}
  else if(key(full)===key(last)){suppliedLast=full;}
  else{const parts=full.replace(/,/g,' ').trim().split(/\s+/),n=first.trim().split(/\s+/).length;suppliedFirst=parts.slice(0,n).join(' ');suppliedLast=parts.slice(n).join(' ');}
 }
 const nativeNameScriptMismatch=!nativeSpelling&&!response.spelledFirstName&&!response.spelledLastName&&[full,suppliedFirst,suppliedLast,providerUtterance].some(v=>/[\p{Script=Devanagari}\p{Script=Arabic}]/u.test(v));
 const valid=(v:string)=>!!key(v)&&v.length<=200;
 const inputKey=createHash('sha256').update(JSON.stringify([key(suppliedFirst),key(suppliedLast),response.recordingConsent,response.notBorrower,response.declinedVerification])).digest('hex');
 const turn=providerTurn||inputKey,duplicate=state.lastTurn===turn;
 const clarified=Number(state.clarificationCount||0),questions=Number(state.nameQuestions||0),permissions=Number(state.permissionQuestions||0);
 const newReply=!duplicate,hasInput=!!(suppliedFirst||suppliedLast);
 const threshold=clarified>0&&newReply&&hasInput?policy.afterClarification:policy.accept;
 let fragment=false;
 for(const [value,wanted,part,spelled] of [[suppliedFirst,first,'first',!!response.spelledFirstName],[suppliedLast,last,'last',!!response.spelledLastName]] as const){
  if(!value||nativeNameScriptMismatch)continue;
  if((spelled||state.pendingField)&&/[\p{Script=Devanagari}\p{Script=Arabic}]/u.test(value)){fragment=true;continue;}
  if((spelled||hasSpelling)&&key(value).length<=2&&key(wanted).length>key(value).length){fragment=true;continue;}
  const digits=(v:string)=>(key(v).match(/\d+/g)||[]).join('');
  const score=valid(value)&&digits(value)===digits(wanted)?nameSimilarity(value,wanted):0;
  if(part==='first')firstScore=score;else lastScore=score;
 }
 // Once a fuzzy match is accepted after clarification, a consent-only turn must not downgrade it.
 const fullScore=suppliedFirst&&suppliedLast?nameSimilarity(suppliedFirst+suppliedLast,first+last):0;
 const wholeNameAccepted=!nativeNameScriptMismatch&&!fragment&&!response.spelledFirstName&&!response.spelledLastName&&!!suppliedFirst&&!!suppliedLast&&firstScore>=policy.clearlyDifferent&&lastScore>=policy.clearlyDifferent&&fullScore>=policy.acceptFullName;
 const firstConfirmed=wholeNameAccepted||firstScore>=threshold||state.firstConfirmed===true&&(!suppliedFirst||duplicate);
 const lastConfirmed=wholeNameAccepted||!key(last)||lastScore>=threshold||state.lastConfirmed===true&&(!suppliedLast||duplicate);
 const nameMatches=!nativeNameScriptMismatch&&!!key(first)&&firstConfirmed&&lastConfirmed;
 const recordingRefusal=/\b(?:do not|don't)\s+(?:consent|agree)\b|\b(?:do not|don't|stop)\s+record(?:ing)?\b/i.test(providerUtterance);
 const wrongPerson=/^\s*(?:no[, ]+)?(?:i(?:'m| am) not (?:the borrower|the account holder)|you (?:have |have got |got )?(?:the )?wrong (?:person|number))/i.test(providerUtterance);
 const consentDeclined=recordingRefusal||response.recordingConsent===false||(response.recordingConsent===undefined&&prior.recordingConsentDeclined===true);
 const consent=!consentDeclined&&(response.recordingConsent===true||prior.recordingConsent===true);
 const stopped=wrongPerson||response.notBorrower===true||response.declinedVerification===true||consentDeclined;
 const verified=nameMatches&&consent&&!stopped;
 const clearMismatch=!nativeNameScriptMismatch&&!fragment&&hasInput&&(suppliedFirst&&firstScore<policy.clearlyDifferent||suppliedLast&&lastScore<policy.clearlyDifferent);
 const missingFields=[...(!firstConfirmed?['firstName']:[]),...(!lastConfirmed?['lastName']:[])];
 let nextAction:string;
 if(stopped)nextAction='end_call';
 else if(verified)nextAction='continue';
 else if(nativeNameScriptMismatch)nextAction=duplicate?'await_reply':clarified>=policy.maxClarifications||questions>=policy.maxNameQuestions?'end_call':'ask_spelling';
 else if(fragment)nextAction='await_spelling';
 else if(nameMatches)nextAction=duplicate?'await_reply':permissions>=policy.maxPermissionQuestions?'end_call':'ask_recording_permission';
 else if(clearMismatch)nextAction='end_call';
 else if(duplicate)nextAction='await_reply';
 else if(questions>=policy.maxNameQuestions)nextAction='end_call';
 else if(hasInput&&((suppliedFirst&&!firstConfirmed)||(suppliedLast&&!lastConfirmed)))nextAction=clarified>=policy.maxClarifications?'end_call':'ask_spelling';
 else if(!firstConfirmed&&!lastConfirmed)nextAction='ask_name';
 else nextAction=!firstConfirmed?'ask_first_name':'ask_last_name';
 const askName=['ask_name','ask_first_name','ask_last_name','ask_spelling'].includes(nextAction);
 const askSpelling=nextAction==='ask_spelling';
 const pendingField=missingFields.length===1?(missingFields[0]==='firstName'?'first':'last'):null;
 const message=nativeNameScriptMismatch&&nextAction==='ask_spelling'?'The name was transcribed in a different script; do not treat that as a wrong person or guess the Latin name. Ask once: Please spell your full name using English letters so I can confirm I heard it correctly. Keep any existing recording permission and wait for the reply.':verified?'Name similarity and recording permission accepted. Call get_borrower_context now; do not ask for names again.':stopped?'Respect the wrong-person statement or refusal. Disclose no account details and end politely.':nextAction==='end_call'?'The name is clearly different or the single clarification budget is exhausted. Do not ask for spelling again. Disclose no account details. Before ending, say: I am sorry, I could not reliably confirm your name from the audio, so I cannot discuss private account details. Thank you for your patience. Speak this explanation in full before calling endCall. Do not silently hang up or blame the caller.':nextAction==='await_spelling'?'Only a letter fragment was received. Remain silent and let the caller finish. Do not say thank you after letters, repeat a question or reset confirmed name parts.':nextAction==='await_reply'?'This turn was already evaluated. Do not ask the question again or call verify_identity repeatedly. Wait for a new caller reply.':nextAction==='ask_recording_permission'?'The name is accepted. Ask once for explicit permission to continue this recorded conversation; do not ask for either name again.':nextAction==='ask_first_name'?'Ask only for the first name; retain the surname.':nextAction==='ask_last_name'?'Ask only for the surname; retain the first name.':nextAction==='ask_name'?'Ask once for the full name; a general go-ahead is not a name.':'One brief clarification is allowed for only the unconfirmed name part. Do not restart verification or repeatedly ask for both names. Accept the next sufficiently similar correction; otherwise stop politely.';
 const attempts=Number(prior.nameVerificationAttempts||0)+(hasInput&&!nativeNameScriptMismatch&&!nameMatches&&!fragment&&newReply&&((suppliedFirst&&!firstConfirmed)||(suppliedLast&&!lastConfirmed))?1:0);
 return {verified,nameMatches,...(verified?{acceptedName:[first,last].filter(Boolean).join(' ')}:{}),recordingConsent:consent,recordingConsentDeclined:consentDeclined,...(nextAction==='end_call'&&!stopped?{closingMessage:'I’m sorry, I couldn’t reliably confirm your name from the audio, so I can’t discuss private account details. Thank you for your patience.'}:{}),nameVerificationAttempts:attempts,nextAction,missingFields,canRetry:askName||nextAction==='ask_recording_permission',usedProviderSpellingCorrection,
  nameSimilarity:{full:Math.round(fullScore*100),wholeNameAccepted,first:Math.round(firstScore*100),last:Math.round(lastScore*100),acceptanceThreshold:Math.round(threshold*100),metric:'normalized_edit_similarity_not_transcriber_confidence'},
  nameCheckState:{policyVersion:4,firstConfirmed,lastConfirmed,firstScore,lastScore,lastTurn:turn,clarificationCount:clarified+(askSpelling?1:0),nameQuestions:questions+(askName?1:0),permissionQuestions:permissions+(nextAction==='ask_recording_permission'?1:0),pendingField},message};
}
