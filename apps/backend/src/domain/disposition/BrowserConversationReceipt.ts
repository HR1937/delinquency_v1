import {sanitizeText} from '../../utils/sanitizer';
export function browserReceipt(session:any,lines:any[]=[],requestedDisposition?:string,providerEndedReason=''){
  const context=session.participantContext||{};
  const answered=lines.some(l=>l.role==='user'&&String(l.text||'').trim())||Number(context.nameVerificationAttempts||0)>0||context.verificationMethod==='browser_test_name_only';
  let disposition=requestedDisposition||session.structuredDisposition||null;
  if(session.transportType==='PSTN'&&!answered){if(/voicemail/i.test(providerEndedReason))disposition='NO_RPC_VOICEMAIL';else if(/did-not-answer|no-answer|busy/i.test(providerEndedReason))disposition='NO_RPC_NO_ANSWER';}
  if(answered&&disposition==='NO_RPC_NO_ANSWER')disposition=context.browserNameVerified?'RPC_NO_RESOLUTION':'NO_RPC_VERIFICATION_FAILURE';
  if(session.sourceProvenance==='browser_account_test'&&!context.browserNameVerified&&String(disposition||'').startsWith('RPC_'))disposition='NO_RPC_VERIFICATION_FAILURE';
  if(!disposition&&answered&&session.sourceProvenance==='browser_account_test')disposition=context.browserNameVerified?'RPC_NO_RESOLUTION':'NO_RPC_VERIFICATION_FAILURE';
  const verification=context.browserNameVerified?'The name check was completed.':answered?'The participant responded, but identity was not confirmed.':'No participant response was captured.';
  const consent=context.recordingConsent===true?' Recording permission was received.':'';
  const notes=sanitizeText(session.dispositionNotes||'');
  const summary=`${session.transportType==='BROWSER_WEBRTC'?'Browser conversation':'Conversation'} ${session.sessionStatus==='failed'?'failed':'ended'}. ${verification}${consent}${notes?' Notes: '+notes:''}`;
  return {summary,disposition};
}

export function providerSummary(report:any):string|null{
  const outputs=report.artifact?.structuredOutputs||{};
  const configured=Object.values(outputs).find((o:any)=>o?.name==='servicing_call_summary') as any;
  const value=configured?.result?.summary||((typeof configured?.result==='string')?configured.result:null)||report.analysis?.summary;
  return typeof value==='string'&&value.trim()?sanitizeText(value.trim()):null;
}

export function providerSentiment(report:any){
 const output=Object.values(report.artifact?.structuredOutputs||{}).find((o:any)=>o?.name==='servicing_call_summary') as any;
 const result=output?.result;
 const label=({positive:'cooperative',negative:'frustrated',mixed:'undetermined'} as Record<string,string>)[result?.sentiment]||result?.sentiment;
 return result&&['cooperative','neutral','frustrated','angry','distressed','confused','undetermined'].includes(label)?{label,reason:sanitizeText(String(result.sentimentReason||'').slice(0,300)),source:'provider_ai'}:null;
}
