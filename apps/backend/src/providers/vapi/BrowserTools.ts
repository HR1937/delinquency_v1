import { createHmac, timingSafeEqual } from 'node:crypto';
import { config } from '../../config';
export const browserToolNames: Record<string,string> = {
  get_borrower_context:'get-borrower-context', verify_identity:'verify-identity', send_payment_link:'send-payment-link',
  schedule_callback:'schedule-callback', transfer_to_live_agent:'transfer-to-agent', transfer_to_agent:'transfer-to-agent',
  flag_compliance_event:'flag-compliance-event', log_disposition:'log-disposition',
  prepare_closing:'prepare-closing', save_contact_restriction:'save-contact-restriction',
};
export const signBrowserSession = (id:string) => createHmac('sha256',config.VAPI_WEBHOOK_SECRET).update(`browser:${id}`).digest('hex');
export function validBrowserSignature(id:string,token:string) {
  const expected=signBrowserSession(id);
  return token.length===expected.length && timingSafeEqual(Buffer.from(token),Buffer.from(expected));
}
export function browserTools(url:string) {
  const definitions: Array<[string,string,Record<string,unknown>,string[]]> = [
    ['get_borrower_context','Read current servicing context for this conversation.',{},[]],
    ['verify_identity','Verify identity. In browser name-only tests, ask for spelling when nextAction is ask_spelling, then retry with the spelledFirstName and spelledLastName. Never infer success from a near match.',{method:{type:'string',enum:['name','reference_number','dob_address']},response:{type:'object',properties:{fullName:{type:'string'},spelledFirstName:{type:'string'},spelledLastName:{type:'string'},recordingConsent:{type:'boolean'},referenceNumber:{type:'string'},dob:{type:'string'},addressLine1:{type:'string'}}}},['method','response']],
    ['send_payment_link','Send a payment information link by SMS only after the verified person explicitly requests it. It never collects funds or confirms payment. Settings and recipient authorization must permit sending.',{channel:{type:'string',enum:['sms']},consent:{type:'boolean'},amount:{type:'number'}},['channel','consent']],
    ['prepare_closing','After a saved disposition and a resolved conversation, arm a five-second silence closing. Say one brief final statement, then listen. Never use during an unresolved question or spelling correction.',{},[]],
    ['save_contact_restriction','Persist a temporary no-call interval requested by the person. Not permanent DNC. Clarify exact start/end timestamps OR recurring weekdays and prohibited local hours, plus the borrower IANA timezone. Do not guess a restriction.',{start:{type:'string'},end:{type:'string'},daysOfWeek:{type:'array',items:{type:'integer',minimum:0,maximum:6},description:'Recurring prohibited weekdays, Sunday=0. Omit for every day.'},timeStart:{type:'string',description:'Start of prohibited local hours, HH:mm'},timeEnd:{type:'string',description:'End of prohibited local hours, HH:mm. Use 00:00 to 17:00 for not before 5pm.'},timezone:{type:'string'},note:{type:'string'}},['timezone','note']],
    ['schedule_callback','Save a borrower-requested callback at an exact timestamp and IANA timezone.',{scheduledDatetime:{type:'string',description:'ISO 8601 timestamp with explicit UTC offset'},timezone:{type:'string'},note:{type:'string'},specialist:{type:'boolean',description:'True for a human specialist appointment. Availability must be reserved before confirming.'}},['scheduledDatetime','timezone']],
    ['transfer_to_live_agent','Request an actual warm handoff to an available servicing person. The backend excludes the caller’s own number and rings an approved staff number. Ringing is not connected; acceptance and both conference legs are required. Browser mode also supports human telephone escalation.',{reason:{type:'string'},notes:{type:'string'},phoneBridgeConsent:{type:'boolean',description:'For browser callers: true only after agreement to continue the human conversation on their phone. Staff are called first, then the caller is called and both phone lines are joined.'}},['reason']],
    ['flag_compliance_event','Record a DNC request, dispute, legal trigger, or safety event.',{eventType:{type:'string',enum:['DNC_REQUEST','DISPUTE_ASSERTION','LEGAL_TRIGGER','SAFETY_ESCALATION','SCRA_IDENTIFIED','DECEASED_REPORTED']},notes:{type:'string'},scope:{type:'string',enum:['account','number'],description:'For DNC: use number when asked not to call this number, account for stop calling me. Clarify uncertainty without delaying the stop.'}},['eventType']],
    ['log_disposition','Save the actual borrower outcome for this conversation.',{disposition:{type:'string'},notes:{type:'string'},structuredOutcome:{type:'object',properties:{disposition:{type:'string'},rpc:{type:'boolean'},ptpAmount:{type:'number'},ptpDate:{type:'string'},hardshipType:{type:'string'},borrowerStatedReason:{type:'string'},humanRouteRequired:{type:'boolean'}}}},['disposition']],
  ];
  const acknowledgements:Record<string,string>={send_payment_link:'I’m preparing your link and checking the message delivery. One moment, please.',schedule_callback:'I’m checking that time and the available appointments. One moment, please.',transfer_to_live_agent:'I’m checking which representative is available and trying to connect you. Please hold.'};
  const functions=definitions.map(([name,description,properties,required])=>({type:'function',function:{name,description,parameters:{type:'object',properties,required}},server:{url},messages:[{type:'request-start',blocking:false,content:acknowledgements[name]||''}]}));
  return [...functions,{type:'endCall',function:{name:'endCall',description:'End the conversation when the caller asks to stop, or after a completed closing. Do not end while they are correcting a name or asking a follow-up.'},messages:[{type:'request-start',content:'Thank you for your time. Goodbye.'}]}];
}
