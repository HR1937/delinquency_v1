import {normalizeBrowserName} from '../../providers/vapi/BrowserCallPolicy';
const spelling=(value:string)=>value.replace(/\b[a-z](?:[-.]+[a-z]){1,}\b/gi,part=>part.replace(/[-.]/g,''));
export function assessBrowserName(expected:string,response:Record<string,any>,prior:Record<string,any>={}){
  const explicit=[response.spelledFirstName,response.spelledLastName].filter(v=>typeof v==='string'&&v.trim());
  const supplied=explicit.length===2?explicit.map(v=>v.replace(/[^\p{L}\p{N}]/gu,'')).join(' '):spelling(String(response.fullName||''));
  const matches=!!supplied.trim()&&normalizeBrowserName(supplied)===normalizeBrowserName(expected);
  const consent=response.recordingConsent===undefined?prior.recordingConsent===true:response.recordingConsent===true;
  const attempts=Number(prior.nameVerificationAttempts||0)+(supplied.trim()?1:0);
  const verified=matches&&consent;
  const nextAction=verified?'continue':!supplied.trim()?'ask_name':matches?'ask_recording_permission':attempts<3?'ask_spelling':'end_call';
  return {verified,nameMatches:matches,recordingConsent:consent,nameVerificationAttempts:attempts,nextAction,
    message:verified?'Name and recording permission confirmed. Call get_borrower_context now, then continue the servicing conversation.':!supplied.trim()?'No name was supplied. Ask for the full name; never invent one.':matches?'The name is confirmed. Ask only for permission to continue the recorded conversation.':attempts<3?'The transcription may be incorrect. Ask the caller to spell their first and last names; then call verify_identity again using spelledFirstName and spelledLastName. Do not reveal the expected name or any account details.':'Name is still unconfirmed. Do not disclose account details. End politely with endCall. If the caller volunteers a correction before termination, verify the new spelling rather than reusing the earlier result.'};
}
