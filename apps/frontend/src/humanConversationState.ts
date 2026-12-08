export function pauseAssistantForHuman(client:any){
 client.setMuted(true);client.send({type:'control',control:'mute-assistant'});
}
export function resumeAssistantAfterHuman(client:any){
 client.setMuted(false);client.send({type:'control',control:'unmute-assistant'});
 client.send({type:'add-message',message:{role:'system',content:'The representative audio connection has ended. You are speaking with the borrower again. Briefly ask whether they need anything else. Do not claim the human resolved anything or made a payment; you did not hear that conversation. If they have no further questions, save the actual outcome and close politely.'},triggerResponseEnabled:true});
}
export const idleVoiceExpired=(started:number,lastActivity:number,inHumanConversation:boolean,now:number)=>started>0&&!inHumanConversation&&now-lastActivity>60000;
