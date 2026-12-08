import { describe, expect, test } from 'bun:test';
import { renderToStaticMarkup } from 'react-dom/server';
import LiveConversation from '../src/LiveConversation';
import { isNearTranscriptBottom, transcriptEvent, voiceError } from '../src/conversationState';
import { resolveVapiConstructor } from '../src/vapiConstructor';

describe('browser conversation presentation (no provider or audio is simulated as live)', () => {
  test('SDK construction handles ESM and bundled CommonJS default shapes', () => {
    class TestSDK {}
    expect(resolveVapiConstructor(TestSDK)).toBe(TestSDK);
    expect(resolveVapiConstructor({default:TestSDK})).toBe(TestSDK);
    expect(()=>resolveVapiConstructor({default:{}})).toThrow('constructor');
  });
  test('only actual transcript events yield transcript text', () => {
    expect(transcriptEvent({ type:'tool-calls', transcript:'Not speech', role:'assistant' })).toBeNull();
    expect(transcriptEvent({ type:'transcript', role:'system', transcript:'Internal' })).toBeNull();
    expect(transcriptEvent({ type:'transcript', role:'assistant', transcript:'' })).toBeNull();
    expect(transcriptEvent({ type:'transcript', role:'user', transcriptType:'partial', transcript:'Interim' }, '2026-11-26T10:00:00Z')).toMatchObject({ final:false, line:{role:'user', text:'Interim'} });
    expect(transcriptEvent({ type:'transcript', role:'assistant', transcriptType:'final', transcript:'Final' })).toMatchObject({ final:true, line:{role:'assistant',text:'Final'} });
  });
  test('follow latest stays enabled near the bottom and pauses while reading older messages', () => {
    expect(isNearTranscriptBottom(2000, 1500, 500)).toBe(true);
    expect(isNearTranscriptBottom(2000, 1450, 500)).toBe(true);
    expect(isNearTranscriptBottom(2000, 700, 500)).toBe(false);
  });
  test('microphone and nested SDK errors give actionable recovery information', () => {
    expect(voiceError({error:{message:'Bad Request',error:{message:['assistantOverrides.model.model is required'],error:'Bad Request',statusCode:400}}})).toBe('assistantOverrides.model.model is required');
    expect(voiceError({name:'NotAllowedError',message:'Permission denied'})).toContain('site settings');
    expect(voiceError({error:{name:'NotFoundError',message:'Requested device not found'}})).toContain('No microphone');
    expect(voiceError({name:'NotReadableError',message:'Could not start audio source'})).toContain('unavailable');
    expect(voiceError({error:{message:'Provider connection dropped'}})).toBe('Provider connection dropped');
  });
  const props = { phase:'idle', speaking:false, muted:false, busy:false, canStart:false, transcript:[], partial:{}, events:[], borrower:'Select a borrower to begin', blockers:['Browser Testing is off.'], error:'', onStart:()=>{}, onEnd:()=>{}, onMute:()=>{} };
  test('empty state never invents a connected assistant or borrower transcript', () => {
    const html=renderToStaticMarkup(<LiveConversation {...props}/>);
    expect(html).toContain('Not started');expect(html).toContain('Your conversation appears here');expect(html).toContain('Browser Testing is off.');
    expect(html).not.toContain('speech-bubble');expect(html).toContain('disabled=""');
  });
  test('long conversations render distinct escaped speech and explicit interim text', () => {
    const html=renderToStaticMarkup(<LiveConversation {...props} phase="connected" busy canStart transcript={Array.from({length:100},(_,i)=>({role:i%2?'assistant':'user',text:`Test turn ${i} <script>`,timestamp:'2026-11-26T10:00:00Z'}))} partial={{user:'Interim test turn'}}/>);
    expect(html).toContain('role="log"');expect(html).toContain('Borrower / participant');expect(html).toContain('Assistant');expect(html).toContain('Test turn 99');expect(html).toContain('&lt;script&gt;');expect(html).toContain('Live transcription');expect(html).toContain('Mute microphone');
  });
  test('ended screen shows only received outcomes, not a successful payment default', () => {
    const html=renderToStaticMarkup(<LiveConversation {...props} phase="disconnected" result={{summary:null,structuredDisposition:null}}/>);
    expect(html).toContain('No session summary is available');expect(html).toContain('Not recorded by the provider');expect(html).not.toContain('Payment made');
  });
});
