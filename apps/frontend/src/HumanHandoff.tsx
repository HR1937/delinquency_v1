import {useEffect,useRef,useState} from 'react';
type Row=Record<string,any>;
type AudioMode='browser'|'phone';
export default function HumanHandoff({sessionId,api,onConnected,onActive,onHumanStarting,onHumanEnded}:{sessionId:string;api:(path:string,method?:string,body?:unknown)=>Promise<any>;onConnected:()=>void;onHumanStarting:()=>Promise<void>|void;onHumanEnded:()=>void;onActive:(active:boolean)=>void}){
 const [handoff,setHandoff]=useState<Row|null>(null),[error,setError]=useState(''),[busy,setBusy]=useState(false);
 const [mode,setMode]=useState<AudioMode>('browser'),[loaded,setLoaded]=useState(false),[phoneEnding,setPhoneEnding]=useState('');
 const connected=useRef(false),humanAudio=useRef(false),phoneStarted=useRef(false),savingChoice=useRef(false),choiceVersion=useRef(0),device=useRef<any>(null);
 const [audioReady,setAudioReady]=useState(false),[audioAttempt,setAudioAttempt]=useState(0);
 useEffect(()=>{
  if(!loaded||mode!=='browser')return;
  let live=true;setAudioReady(false);
  const prepare=async()=>{try{
   const {token}=await api(`/handoffs/sessions/${sessionId}/browser-token`);const {Device}=await import('@twilio/voice-sdk');if(!live)return;
   const d=new Device(token);device.current=d;
   d.on('error',(e:any)=>{if(live){setAudioReady(false);setError(`Representative audio: ${e.message}`);}});
   d.on('incoming',async(call:any)=>{
    humanAudio.current=true;
    try{await onHumanStarting();}catch(e:any){humanAudio.current=false;setError(`Could not disconnect assistant audio: ${e.message}`);call.reject();return;}
    call.on('error',(e:any)=>{if(live)setError(e.message);});call.accept();
   });
   await d.register();if(!live){d.destroy();return;}
   await api(`/handoffs/sessions/${sessionId}/browser-ready`,'POST',{});setAudioReady(true);setError('');
  }catch(e:any){if(live)setError(e.message);}};
  void prepare();return()=>{live=false;device.current?.destroy();device.current=null;};
 },[sessionId,audioAttempt,mode,loaded]);
 useEffect(()=>{
  let live=true,timer:ReturnType<typeof setTimeout>;connected.current=false;phoneStarted.current=false;
  const poll=async()=>{try{
   const version=choiceVersion.current;const result=await api(`/handoffs/sessions/${sessionId}`);if(!live)return;
   const row=result.handoff;setHandoff(row);setLoaded(true);setPhoneEnding(result.borrowerPhoneEnding||'');
   if(!savingChoice.current&&version===choiceVersion.current)setMode(result.audioMode==='phone'?'phone':'browser');
   const active=!!row&&['reserved','retry_pending','ringing','accepted','connecting','connected'].includes(row.status);onActive(active);
   if(result.audioMode==='phone'&&row?.status==='accepted'&&!phoneStarted.current){
    phoneStarted.current=true;humanAudio.current=true;
    try{await onHumanStarting();}
    catch(e:any){humanAudio.current=false;setError(`Could not disconnect assistant audio: ${e.message}`);await api(`/handoffs/${row.id}/cancel`,'POST',{});throw e;}
    try{await api(`/handoffs/${row.id}/phone-ready`,'POST',{});}
    catch(e:any){setError(e.message);/* Never repeat an uncertain telephone request automatically. */}
   }
   if(row?.status==='connected'&&!connected.current){connected.current=true;onConnected();}
   if(row&&!active&&humanAudio.current){humanAudio.current=false;onHumanEnded();}
   if((!row&&result.sessionActive!==false)||active)timer=setTimeout(poll,2000);
  }catch{if(live){setError('Could not refresh the human connection. Check the connection before retrying.');timer=setTimeout(poll,5000);}}};
  void poll();return()=>{live=false;clearTimeout(timer);};
 },[sessionId]);
 const choose=async(next:AudioMode)=>{
  choiceVersion.current++;savingChoice.current=true;setBusy(true);setError('');
  try{await api(`/handoffs/sessions/${sessionId}/audio-mode`,'POST',{audioMode:next});setMode(next);}
  catch(e:any){setError(e.message);}finally{savingChoice.current=false;setBusy(false);}
 };
 if(!handoff)return <section className="handoff-status" style={{position:'sticky',top:0,zIndex:20,background:'white'}} aria-label="Human transfer audio">
  <fieldset disabled={busy||!loaded}><legend>When connecting to a human, how should the borrower continue?</legend>
   <label><input type="radio" name={`human-audio-${sessionId}`} checked={mode==='browser'} onChange={()=>void choose('browser')}/> Continue in this browser</label>
   <label><input type="radio" name={`human-audio-${sessionId}`} checked={mode==='phone'} onChange={()=>void choose('phone')}/> Call the borrower’s saved phone{phoneEnding?` ending ${phoneEnding}`:''}</label>
  </fieldset>
  <p>{mode==='phone'?'After the helper accepts, the assistant disconnects and the borrower’s phone rings. Both people speak by phone. Their numbers must differ; telephone charges apply to both legs.':'The borrower stays here using the browser microphone; only the helper’s phone rings. Matching account and helper numbers are allowed.'}</p>
  <button disabled={busy||!loaded} onClick={()=>void choose(mode)}>Confirm transfer audio choice</button><p>Confirm before requesting a representative. This choice alone does not place a call. Audio cannot be changed while a transfer is already dialing.</p>
  <small role="status">{busy?'Saving audio choice…':mode==='phone'?'Phone continuation selected.':audioReady?'Browser audio ready.':error||'Preparing browser audio…'}</small>
  {error&&<p role="alert">{error}</p>}{error&&mode==='browser'&&<button onClick={()=>{setError('');setAudioAttempt(v=>v+1);}}>Retry browser audio</button>}
 </section>;
 const labels:Record<string,string>={retry_pending:'Trying the next representative — please hold',reserved:'Selecting the representative',ringing:'Calling the representative',accepted:'Representative accepted — preparing your connection',connecting:mode==='phone'?'Calling the borrower’s phone':'Connecting browser audio',connected:'You are connected to the representative',completed:'Human conversation ended',declined:'Representative did not accept',unavailable:'Representative unavailable',failed:'The connection did not complete',unconfirmed:'Provider request needs confirmation',cancelled:'Transfer cancelled'};
 return <section className="handoff-status" style={{position:'sticky',top:0,zIndex:20,background:'white'}} role="status"><strong>{labels[handoff.status]||handoff.status}</strong><p>{handoff.staffName||'Servicing representative'}</p>
  {['ringing','accepted','connecting'].includes(handoff.status)&&<small>{mode==='phone'?'The helper receives a short briefing and presses 1. Then the borrower’s saved phone rings.':'Stay in this browser. The helper receives a short briefing and presses 1 before you connect.'}</small>}
  {handoff.status==='connected'&&<p>The automated assistant has left. Speak directly with the representative.</p>}
  {handoff.reason&&<p>{handoff.reason}</p>}{error&&<p role="alert">{error}</p>}
  {['reserved','retry_pending','ringing','accepted','connecting','connected'].includes(handoff.status)&&<button disabled={busy} onClick={async()=>{
   setBusy(true);try{await api(`/handoffs/${handoff.id}/cancel`,'POST');setHandoff({...handoff,status:'cancelled'});onActive(false);if(humanAudio.current){humanAudio.current=false;onHumanEnded();}}
   catch(e:any){setError(e.message);}finally{setBusy(false);}
  }}>{busy?'Ending…':handoff.status==='connected'?'End human conversation':'Cancel connection'}</button>}
 </section>;
}
