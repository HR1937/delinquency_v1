import {outcomeLabel} from './conversationState';
import { useEffect, useRef, useState } from 'react';
import { ArrowDown, Mic, MicOff, PhoneOff } from 'lucide-react';
import { isNearTranscriptBottom } from './conversationState';
import type { ConversationEvent, TranscriptLine } from './conversationState';

type Props = {
  phase: string; speaking: boolean; muted: boolean; busy: boolean; canStart: boolean;
  transcript: TranscriptLine[]; partial: Partial<Record<'user' | 'assistant', string>>; events: ConversationEvent[];
  borrower: string; loanNumber?: string; campaign?: string; contact?: string; timezone?: string;
  blockers: string[]; error: string; result?: any; onStart: () => void; onEnd: () => void; onMute: () => void;
};
const labels: Record<string, string> = { idle:'Not started', authorizing:'Checking contact and campaign', requesting_microphone:'Requesting microphone access', connecting:'Connecting', connected:'Connected', ending:'Ending conversation', disconnected:'Disconnected', failed:'Connection failed' };
export default function LiveConversation(p: Props) {
  const viewport = useRef<HTMLDivElement>(null);
  const following = useRef(true);
  const [unread, setUnread] = useState(false);
  const latest = () => { const el = viewport.current; if (el) el.scrollTop = el.scrollHeight; following.current = true; setUnread(false); };
  useEffect(() => {
    if (following.current) latest(); else setUnread(true);
  }, [p.transcript, p.partial]);
  useEffect(() => { if (p.phase === 'authorizing') latest(); }, [p.phase]);
  return <section className="live-workspace" aria-label="Live browser conversation">
    <header className="live-toolbar"><div><span className="eyebrow">BROWSER CONVERSATION</span><h2>{p.borrower}</h2><span className={`voice-status ${p.phase}`} role="status"><i/>{labels[p.phase] || p.phase}{p.phase === 'connected' ? ` · ${p.speaking ? 'Assistant speaking' : p.muted ? 'Microphone muted' : 'Listening'}` : ''}</span></div>
      <div className="actions">{p.phase === 'connected' && <button aria-pressed={p.muted} onClick={p.onMute}>{p.muted ? <MicOff size={17}/> : <Mic size={17}/>} {p.muted ? 'Unmute microphone' : 'Mute microphone'}</button>}{p.busy ? <button className="danger" disabled={p.phase === 'ending'} onClick={p.onEnd}><PhoneOff size={17}/>{p.phase === 'ending' ? 'Ending…' : 'End conversation'}</button> : <button className="primary" disabled={!p.canStart} onClick={p.onStart}><Mic size={17}/>{p.phase === 'failed' || p.phase === 'disconnected' ? 'Start another conversation' : 'Start browser conversation'}</button>}</div>
    </header>
    <div className="live-layout"><div className="live-main">
      {p.error && <div className="voice-error" role="alert">{p.error}</div>}
      <div className="live-transcript" ref={viewport} role="log" aria-label="Conversation transcript" aria-live="polite" aria-relevant="additions text" tabIndex={0} onScroll={() => { const el = viewport.current!; following.current = isNearTranscriptBottom(el.scrollHeight, el.scrollTop, el.clientHeight); if (following.current) setUnread(false); }}>
        {!p.transcript.length && !p.partial.user && !p.partial.assistant && <div className="voice-empty"><Mic size={28}/><h3>{p.phase === 'connected' ? 'Ready to listen' : 'Your conversation appears here'}</h3><p>{p.phase === 'requesting_microphone' ? 'Allow access to your microphone when the browser asks.' : 'Borrower and assistant speech appear as Vapi sends transcript events. Use your microphone and speakers or headphones.'}</p></div>}
        {p.transcript.map((line, index) => <article className={`speech-bubble ${line.role}`} key={index}><header><strong>{line.role === 'user' ? 'Borrower / participant' : 'Assistant'}</strong><time dateTime={line.timestamp}>{new Date(line.timestamp).toLocaleTimeString([], { hour:'2-digit', minute:'2-digit' })}</time></header><p>{line.text}</p></article>)}
        {(['assistant', 'user'] as const).map(role => p.partial[role] ? <article className={`speech-bubble partial ${role}`} key={`partial-${role}`}><header><strong>{role === 'user' ? 'Borrower / participant' : 'Assistant'}</strong><small>Live transcription</small></header><p>{p.partial[role]}</p></article> : null)}
      </div>
      {unread && <button className="latest-message" onClick={latest}><ArrowDown size={15}/>Return to latest message</button>}
      <footer className="live-footnote">Browser audio only · Telephone calling is separate · SMS requires permission and enabled messaging · Interim words may change</footer>
    </div><aside className="live-context"><h3>Conversation context</h3><dl><dt>Account</dt><dd>{p.loanNumber || 'Select an enrolled account'}</dd><dt>Campaign</dt><dd>{p.campaign || 'Not selected'}</dd><dt>Contact</dt><dd>{p.contact || 'Not selected'}</dd><dt>Borrower timezone</dt><dd>{p.timezone || 'Not recorded'}</dd></dl>
      {p.blockers.length > 0 && <div className="voice-blockers"><h3>Before starting</h3>{p.blockers.map((b, i) => <p key={i}>{b}</p>)}</div>}
      <details open={p.events.length > 0}><summary>Connection and tool activity</summary><ol className="voice-events">{p.events.length ? p.events.map((event, i) => <li key={i} className={event.error ? 'danger-text' : ''}><time>{new Date(event.timestamp).toLocaleTimeString([], {hour:'2-digit', minute:'2-digit'})}</time>{event.label}</li>) : <li>No connection events yet.</li>}</ol></details>
    </aside></div>
    {!p.busy && p.result && <section className="voice-result"><h3>Saved conversation</h3><p>{p.result.summary || 'No session summary is available yet.'}</p><p>Outcome: {p.result.structuredDisposition ? outcomeLabel(p.result.structuredDisposition) : 'Not recorded by the provider'}</p><small>{p.result.summarySource==='vapi_structured_output'?'Provider AI summary received and saved.':p.result.summarySource==='local_receipt'?'Immediate session receipt; the provider AI summary will replace it when available.':p.result.endOfCallReport?'Provider report received. No AI summary was generated for this call.':'Session saved. Provider analysis is not available.'}</small></section>}
  </section>;
}
