import {test,expect} from 'bun:test';
import {ClosingWindow} from '../src/closingWindow';
const wait=()=>new Promise(r=>setTimeout(r,30));
test('normal speech, including a thank you, never arms an automatic hangup',async()=>{let ended=0;const c=new ClosingWindow(()=>ended++,10);c.assistantStarts();c.assistantEnds();await wait();expect(ended).toBe(0);});
test('explicit closing waits after the assistant finishes and ends exactly once',async()=>{let ended=0;const c=new ClosingWindow(()=>ended++,10);c.arm();c.assistantStarts();await wait();expect(ended).toBe(0);c.assistantEnds();await wait();expect(ended).toBe(1);c.assistantEnds();await wait();expect(ended).toBe(1);});
test('new speech cancels a closing until the assistant explicitly prepares it again',async()=>{let ended=0;const c=new ClosingWindow(()=>ended++,10);c.arm();c.assistantEnds();c.userActivity();await wait();expect(ended).toBe(0);c.assistantEnds();await wait();expect(ended).toBe(0);c.arm();c.assistantEnds();await wait();expect(ended).toBe(1);});
test('a continuing assistant statement restarts the grace period after speech ends',async()=>{let ended=0;const c=new ClosingWindow(()=>ended++,10);c.arm();c.assistantEnds();c.assistantStarts();await wait();expect(ended).toBe(0);c.assistantEnds();await wait();expect(ended).toBe(1);});
