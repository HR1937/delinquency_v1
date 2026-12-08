import twilio from 'twilio';
import {config} from '../../config';
export const browserIdentity=(id:string)=>`servicing_${id.replace(/-/g,'')}`;
export const browserBridgeConfigured=()=>/^SK[a-f0-9]{32}$/i.test(process.env.TWILIO_BROWSER_API_KEY||'')&&!!process.env.TWILIO_BROWSER_API_SECRET;
export function browserVoiceToken(sessionId:string){
 if(!browserBridgeConfigured())throw new Error('Browser-to-phone audio needs Twilio browser API credentials on the backend. No phone-continuation fallback will be used.');
 const token=new twilio.jwt.AccessToken(config.TWILIO_ACCOUNT_SID,process.env.TWILIO_BROWSER_API_KEY!,process.env.TWILIO_BROWSER_API_SECRET!,{identity:browserIdentity(sessionId),ttl:3600});
 token.addGrant(new twilio.jwt.AccessToken.VoiceGrant({incomingAllow:true}));return token.toJwt();
}
