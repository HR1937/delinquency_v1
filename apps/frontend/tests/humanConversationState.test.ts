import {test,expect} from 'bun:test';
import {pauseAssistantForHuman,resumeAssistantAfterHuman,idleVoiceExpired} from '../src/humanConversationState';
test('human audio pauses the original assistant and resumes it without stopping or inventing a resolution',()=>{
 const messages:any[]=[];const client={setMuted:(value:boolean)=>messages.push(value),send:(value:any)=>messages.push(value)};
 pauseAssistantForHuman(client);expect(messages).toEqual([true,{type:'control',control:'mute-assistant'}]);
 resumeAssistantAfterHuman(client);expect(messages[2]).toBe(false);expect(messages[3].control).toBe('unmute-assistant');expect(messages[4].message.content).toContain('Do not claim the human resolved anything');
});
test('ordinary idle calls close, but an active human conversation is not mistaken for abandoned silence',()=>{
 expect(idleVoiceExpired(1,1000,false,62000)).toBe(true);expect(idleVoiceExpired(1,1000,true,62000)).toBe(false);expect(idleVoiceExpired(0,1000,false,62000)).toBe(false);
});
