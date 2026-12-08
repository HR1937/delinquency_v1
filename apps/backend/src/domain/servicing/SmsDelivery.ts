import twilio from 'twilio';
import {db} from '../../db/client';
import {smsMessages,stateChangeLog} from '../../db/schema';
import {config} from '../../config';
import {eq,sql} from 'drizzle-orm';
export async function reconcileSmsDelivery(id:string,clientOverride?:any){
 const row=await db.query.smsMessages.findFirst({where:(s,{eq})=>eq(s.id,id)});if(!row?.twilioMessageSid)throw new Error('Provider message not found.');
 const client=clientOverride||twilio(config.TWILIO_ACCOUNT_SID,config.TWILIO_AUTH_TOKEN,{timeout:8000});
 const result=await client.messages(row.twilioMessageSid).fetch();
 if(result.sid!==row.twilioMessageSid||result.accountSid!==config.TWILIO_ACCOUNT_SID)throw new Error('Provider receipt does not match this message.');
 if(!['queued','accepted','sending','sent','delivered','undelivered','failed','canceled'].includes(result.status))throw new Error('Provider status is unrecognized.');
 const [saved]=await db.update(smsMessages).set({status:result.status,errorCode:result.errorCode?String(result.errorCode):null,deliveredAt:result.status==='delivered'?row.deliveredAt||new Date():null}).where(eq(smsMessages.id,row.id)).returning();
 await db.execute(sql`UPDATE payment_links SET status=${result.status} WHERE provider_message_sid=${result.sid}`);
 await db.insert(stateChangeLog).values({loanId:row.loanId,fieldName:'sms_delivery_reconciled',previousValue:row.status,newValue:{messageId:row.id,status:result.status,errorCode:result.errorCode||null},changedBy:'provider_receipt'});
 return {id:saved.id,status:saved.status,errorCode:saved.errorCode,message:result.status==='delivered'?'Messaging provider reports delivery. This is not payment confirmation.':`Messaging provider status: ${result.status}.`};
}
