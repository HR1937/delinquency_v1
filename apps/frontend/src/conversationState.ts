export type TranscriptLine = { role: 'user' | 'assistant'; text: string; timestamp: string };
export type ConversationEvent = { label: string; timestamp: string; error?: boolean };
export function callEndLabel(reason?:string){return ({'assistant-ended-call':'Assistant ended the conversation','customer-ended-call':'Participant hung up','silence-timed-out':'No response timeout','max-duration-reached':'Conversation duration limit reached','manually-canceled':'Conversation stopped by operator'} as Record<string,string>)[reason||'']||reason?.replace(/[-_]/g,' ')||'Not reported';}
export function outcomeLabel(value:string|null|undefined){
  if(!value)return 'Outcome not recorded';
  return ({NO_RPC_VERIFICATION_FAILURE:'Identity not confirmed',NO_RPC_NO_ANSWER:'No answer',NO_RPC_WRONG_NUMBER:'Wrong person or number',NO_RPC_THIRD_PARTY:'Third party answered',NO_RPC_DNC_REQUESTED:'Do not contact requested',NO_RPC_VOICEMAIL:'Voicemail',RPC_NO_RESOLUTION:'Verified contact — no resolution',RPC_PAYMENT_PROMISED:'Payment promised',RPC_PAYMENT_MADE_DURING_CALL:'Payment reported',RPC_CALLBACK_REQUESTED:'Callback requested',RPC_HARDSHIP_REFERRED:'Hardship review requested',RPC_DISPUTE:'Dispute recorded',RPC_REFUSED:'Declined to continue',TECH_FAILURE:'Technical failure'} as Record<string,string>)[value]||value.replace(/_/g,' ').toLowerCase();
}
export const activeVoicePhases = ['connecting_human','human_connected','authorizing', 'requesting_microphone', 'connecting', 'connected', 'ending'];
export function voiceError(error: any): string {
  const extract=(value:any,depth=0):string=>{
    if(depth>6||value==null)return '';
    if(typeof value==='string')return value;
    if(Array.isArray(value))return value.map(v=>extract(v,depth+1)).filter(Boolean).join('; ');
    if(typeof value==='object')for(const key of ['data','body','response',...(typeof value.error==='object'?['error']:[]),'message','errorMsg','error','details']){const found=extract(value[key],depth+1);if(found)return found;}
    return '';
  };
  const text = extract(error) || 'The voice connection failed.';
  if (/NotAllowedError|Permission denied|permission.*denied/i.test(`${error?.name || ''} ${text}`)) return 'Microphone access was denied. Allow microphone access in your browser site settings, then try again.';
  if (/NotFoundError|Requested device not found/i.test(`${error?.name || ''} ${text}`)) return 'No microphone was found. Connect a microphone and try again.';
  if (/NotReadableError|Could not start audio source/i.test(`${error?.name || ''} ${text}`)) return 'The microphone is unavailable or in use by another application. Check the device and try again.';
  return text;
}
export function transcriptEvent(message: any, now = new Date().toISOString()): { line: TranscriptLine; final: boolean } | null {
  if (message?.type !== 'transcript' || !['user', 'assistant'].includes(message.role) || typeof message.transcript !== 'string' || !message.transcript.trim()) return null;
  return { line: { role: message.role, text: message.transcript, timestamp: now }, final: message.transcriptType === 'final' };
}
export function isNearTranscriptBottom(scrollHeight: number, scrollTop: number, clientHeight: number) {
  return scrollHeight - scrollTop - clientHeight <= 72;
}
