import {db} from '../../db/client';
import {conversationSessions} from '../../db/schema';
import {eq,sql} from 'drizzle-orm';
import {config} from '../../config';
import {VapiClient} from './VapiClient';
const timers=new Map<string,ReturnType<typeof setTimeout>>();
export async function closingProviderEvent(session:any,message:any){
 const user=message.type==='user-interrupted'||message.type==='speech-update'&&message.role==='user'&&message.status==='started'||message.type==='transcript'&&message.role==='user';
 if(user){clearTimeout(timers.get(session.id));timers.delete(session.id);await db.update(conversationSessions).set({participantContext:sql`coalesce(${conversationSessions.participantContext},'{}'::jsonb) - 'closingArmedAt'`}).where(eq(conversationSessions.id,session.id));return;}
 if(message.type!=='speech-update'||message.role!=='assistant')return;
 clearTimeout(timers.get(session.id));timers.delete(session.id);
 if(message.status!=='stopped'||!(session.participantContext as any)?.closingArmedAt||!session.vapiCallId)return;
 const armedAt=(session.participantContext as any).closingArmedAt;
 timers.set(session.id,setTimeout(async()=>{timers.delete(session.id);try{
  const fresh=await db.query.conversationSessions.findFirst({where:(s,{eq})=>eq(s.id,session.id)});
  if(!fresh||fresh.endedAt||(fresh.participantContext as any)?.closingArmedAt!==armedAt)return;
  const result=await VapiClient.getCall(fresh.vapiCallId!);if(!result.ok||result.data.status==='ended')return;
  const url=new URL(result.data.monitor?.controlUrl);if(url.protocol!=='https:'||!(url.hostname==='vapi.ai'||url.hostname.endsWith('.vapi.ai')))return;
  await fetch(url,{method:'POST',headers:{'Content-Type':'application/json','Authorization':`Bearer ${config.VAPI_PUBLIC_KEY}`},body:JSON.stringify({type:'end-call'}),signal:AbortSignal.timeout(5000)});
 }catch(error){console.error('[ClosingControl] Closing request could not be confirmed');}},5000));
}
