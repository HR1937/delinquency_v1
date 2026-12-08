/** End the AI transport before human audio is accepted: muting is not a billing pause. */
export async function disconnectAssistantForHuman(client:any){await client.stop();}
export const idleVoiceExpired=(started:number,lastActivity:number,inHumanConversation:boolean,now:number)=>started>0&&!inHumanConversation&&now-lastActivity>60000;
