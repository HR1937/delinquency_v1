import {browserSummaryDefinition} from './BrowserCallPolicy';
import { TelephoneDestinationPolicy } from '../twilio/TelephoneDestinationPolicy';
import { config } from '../../config';
import { OperationalSettingsService } from '../../domain/settings/OperationalSettingsService';
import { db } from '../../db/client';
import { DestinationRegistryService } from '../../domain/settings/DestinationRegistryService';
import { evaluateContact } from '../../domain/eligibility/EvaluationService';

export class VapiClient {
  private static baseUrl = 'https://api.vapi.ai';

  private static getHeaders() {
    return {
      'Authorization': `Bearer ${config.VAPI_PRIVATE_API_KEY}`,
      'Content-Type': 'application/json'
    };
  }

  static async generateCallSummary(id:string){
    try{const response=await fetch(`${this.baseUrl}/structured-output/run`,{method:'POST',headers:this.getHeaders(),body:JSON.stringify({callIds:[id],previewEnabled:true,structuredOutput:browserSummaryDefinition}),signal:AbortSignal.timeout(12000)});if(!response.ok)return {ok:false,status:response.status,error:'Provider summary generation was unavailable.'};const outputs=await response.json();const output=Object.values(outputs).find((v:any)=>v?.name==='servicing_call_summary') as any;const summary=typeof output?.result==='string'?output.result:output?.result?.summary;return typeof summary==='string'&&summary.trim()?{ok:true,summary,sentiment:output?.result?.sentiment,sentimentReason:output?.result?.sentimentReason}:{ok:false,error:'Provider analysis is pending.'};}catch{return {ok:false,error:'Provider summary generation timed out; the local receipt is retained.'};}
  }
  static async getCall(id:string){
    if(!config.VAPI_PRIVATE_API_KEY)return {ok:false,error:'Vapi credentials are missing.'};
    try{const response=await fetch(`${this.baseUrl}/call/${id}`,{headers:this.getHeaders(),signal:AbortSignal.timeout(6000)});if(!response.ok)return {ok:false,status:response.status,error:'Provider call could not be retrieved.'};return {ok:true,data:await response.json()};}catch{return {ok:false,error:'Provider call retrieval timed out or failed.'};}
  }
  static async getAssistant(assistantId?: string) {
    const id = assistantId || config.VAPI_ASSISTANT_ID;
    if (!id || !config.VAPI_PRIVATE_API_KEY) {
      return { ok: false, error: 'VAPI_ASSISTANT_ID or VAPI_PRIVATE_API_KEY not configured' };
    }

    try {
      const res = await fetch(`${this.baseUrl}/assistant/${id}`, {
        headers: this.getHeaders(), signal: AbortSignal.timeout(10000)
      });
      if (!res.ok) {
        return { ok: false, status: res.status, error: await res.text() };
      }
      const data = await res.json();
      return { ok: true, data };
    } catch (err: any) {
      return { ok: false, error: err.message };
    }
  }

  static async initiateOutboundCall(params: {
    toNumber: string;
    customerName?: string;
    contextVariables?: Record<string, any>;
  }) {
    const settings = await OperationalSettingsService.getSettings();
    if (!settings.effective.outboundCalls) throw new Error('OUTBOUND_DISABLED: Outbound telephone calls are disabled in operational settings.');
    // Phase 5 Safety Lock: Real outbound telephony dispatch is prohibited during Phase 5 integration readiness
    if (!config.PRODUCTION_CALLS_ENABLED) {
      throw new Error('PHASE5_SAFETY_LOCK: Real outbound telephony dispatch is prohibited during Phase 5 integration readiness. Use isolated QA Simulator or dry-run preview.');
    }

    const attemptId = params.contextVariables?.callAttemptId || params.contextVariables?.call_attempt_id;
    if (!attemptId || !/^[0-9a-f-]{36}$/i.test(attemptId)) throw new Error('CALL_CONTEXT_REQUIRED: A persisted telephone attempt is required.');
    const attempt = await db.query.callAttempts.findFirst({where:(a,{eq})=>eq(a.id,attemptId)});
    if (!attempt || !attempt.phoneNumberId || attempt.callMode !== 'NORMAL_DIAL') throw new Error('CALL_CONTEXT_INVALID: No eligible normal telephone attempt was reserved.');
    const member = await db.query.campaignMembers.findFirst({where:(m,{and,eq})=>and(eq(m.loanId,attempt.loanId),eq(m.campaignId,attempt.campaignId),eq(m.status,'active'))});
    const ctx = await evaluateContact(attempt.loanId,attempt.campaignId,attempt.phoneNumberId,'telephone',new Date(),attempt.id);
    if (!member || !ctx.campaign || !['ready','active','running'].includes(ctx.campaign.status) || ctx.phone.phoneE164 !== params.toNumber || !ctx.evaluation.eligible) throw new Error(`CONTACT_BLOCKED: ${ctx.evaluation.reason || 'Active campaign membership and the correct contact are required.'}`);
    if (!(await DestinationRegistryService.isDestinationVerified(params.toNumber))) throw new Error('DESTINATION_NOT_APPROVED: Owner authorization is required separately from team verification.');

    // Safety check against allowed destinations
    const allowed = config.ALLOWED_TEST_DESTINATIONS.split(',').map(s => s.trim());
    if (!allowed.includes(params.toNumber)) {
      throw new Error(`SAFETY_INTERLOCK: Destination ${params.toNumber} is not in ALLOWED_TEST_DESTINATIONS`);
    }

    const jobId=params.contextVariables?.scheduled_job_id;
    if(jobId){const job=await db.query.scheduledJobs.findFirst({where:(j,{eq})=>eq(j.id,jobId)});if(!job||job.status!=='running')throw new Error('SCHEDULE_CANCELLED: The scheduled work is no longer running.');}

    const providerDestination=await TelephoneDestinationPolicy.check(params.toNumber);
    if(!providerDestination.permitted)throw new Error(`${providerDestination.code}: ${providerDestination.message}`);

    const payload: any = {
      assistantId: config.VAPI_ASSISTANT_ID,
      customer: {
        number: params.toNumber,
        name: params.customerName || 'Borrower'
      },
      assistantOverrides: {
        variableValues: params.contextVariables || {}
      }
    };

    if (config.TWILIO_VOICE_NUMBER) {
      payload.phoneNumber = {
        twilioPhoneNumber: config.TWILIO_VOICE_NUMBER,
        twilioAccountSid: config.TWILIO_ACCOUNT_SID,
        twilioAuthToken: config.TWILIO_AUTH_TOKEN
      };
    }

    try {
      const res = await fetch(`${this.baseUrl}/call`, {
        method: 'POST',
        headers: this.getHeaders(),
        body: JSON.stringify(payload)
      });
      if (!res.ok) {
        const errorText = await res.text();
        return { success: false, error: errorText };
      }
      const data = await res.json();
      return { success: true, callId: data.id, providerData: data };
    } catch (err: any) {
      return { success: false, error: err.message };
    }
  }
}
