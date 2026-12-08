import {test,expect} from 'bun:test';
import {disconnectAssistantForHuman,idleVoiceExpired} from '../src/humanConversationState';
test('human handoff awaits a real AI disconnect, not a mute that leaves a billable call open',async()=>{
 const events:string[]=[];const client={stop:async()=>{events.push('stopping');await Promise.resolve();events.push('disconnected');}};
 await disconnectAssistantForHuman(client);events.push('accept-human-audio');expect(events).toEqual(['stopping','disconnected','accept-human-audio']);
});
test('human conversation remains ongoing even though AI audio is no longer active',()=>{
 expect(idleVoiceExpired(1,1000,false,62000)).toBe(true);expect(idleVoiceExpired(1,1000,true,62000)).toBe(false);expect(idleVoiceExpired(0,1000,false,62000)).toBe(false);
});
