import twilio from 'twilio';
import { config } from '../../config';

export type TelephoneDestinationReadiness = { permitted:boolean; verificationRequired:boolean|null; accountType:string|null; code:string; message:string; checkedAt:string };
/** Read-only provider check. This never verifies a number, changes consent, or places a call. */
export class TelephoneDestinationPolicy {
  static async check(number:string, clientOverride?:any):Promise<TelephoneDestinationReadiness> {
    const result=(permitted:boolean,verificationRequired:boolean|null,accountType:string|null,code:string,message:string)=>({permitted,verificationRequired,accountType,code,message,checkedAt:new Date().toISOString()});
    if(!/^\+[1-9]\d{7,14}$/.test(number))return result(false,null,null,'INVALID_DESTINATION','An E.164 telephone destination is required.');
    if(!clientOverride&&(!config.TWILIO_ACCOUNT_SID||!config.TWILIO_AUTH_TOKEN))return result(false,null,null,'TWILIO_NOT_CONFIGURED','Twilio credentials are missing; telephone destination approval could not be checked.');
    try {
      const client=clientOverride||twilio(config.TWILIO_ACCOUNT_SID,config.TWILIO_AUTH_TOKEN,{timeout:8000});
      const account=await client.api.accounts(config.TWILIO_ACCOUNT_SID).fetch();
      if(account.status!=='active')return result(false,null,account.type,'TWILIO_ACCOUNT_INACTIVE','The Twilio account is not active.');
      let type=account.type;
      // Trial limitations can be inherited by a subaccount from its parent.
      if(account.ownerAccountSid&&account.ownerAccountSid!==account.sid){
        const owner=await client.api.accounts(account.ownerAccountSid).fetch();
        if(owner.status!=='active')return result(false,null,owner.type,'TWILIO_ACCOUNT_INACTIVE','The owning Twilio account is not active.');
        if(owner.type==='Trial')type='Trial';
      }
      if(type==='Full')return result(true,false,type,'TWILIO_DESTINATION_RULE_PASSED','This upgraded account does not require trial-recipient verification. All business, consent and deployment checks still apply.');
      if(type!=='Trial')return result(false,null,type||null,'TWILIO_ACCOUNT_TYPE_UNKNOWN','The account type could not be established; telephone dispatch remains blocked.');
      const verified=await client.outgoingCallerIds.list({phoneNumber:number,limit:1});
      if(!verified.some((entry:any)=>entry.phoneNumber===number))return result(false,true,type,'TWILIO_DESTINATION_NOT_VERIFIED','The selected destination is not a verified recipient on this Twilio trial account. Browser conversations are unaffected.');
      return result(true,true,type,'TWILIO_DESTINATION_RULE_PASSED','The selected destination passes Twilio trial-recipient verification. All other dispatch checks still apply.');
    } catch {
      return result(false,null,null,'TWILIO_DESTINATION_CHECK_FAILED','Twilio destination approval could not be verified. No telephone call was placed.');
    }
  }
}
