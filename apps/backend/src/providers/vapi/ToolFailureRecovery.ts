import {createHash} from 'node:crypto';
const guarded=new Set(['schedule-callback','send-payment-link','transfer-to-agent','save-contact-restriction','log-disposition']);
export const guardsToolFailure=(tool:string)=>guarded.has(tool);
type Recovery={turn?:string;failures?:Record<string,string[]>};
const canonical=(value:any):any=>Array.isArray(value)?value.map(canonical):value&&typeof value==='object'?Object.fromEntries(Object.keys(value).sort().map(k=>[k,canonical(value[k])])):value;
const fingerprint=(args:any)=>createHash('sha256').update(JSON.stringify(canonical(args))).digest('hex');
export function toolFailureDecision(state:Recovery,tool:string,args:any,turn:string){
 if(!turn||!guarded.has(tool)||state.turn!==turn)return {blocked:false};
 const failures=state.failures?.[tool]||[];
 if(failures.includes(fingerprint(args))||failures.length>=3)return {blocked:true,result:{success:false,error:'AWAIT_NEW_CALLER_INPUT',retryAllowed:false,needsNewCallerInput:true,message:'This action already failed for the current caller reply, or its recovery budget is exhausted. No new action was performed. Do not call it again or guess new values. Explain the actual limitation once and wait for new caller input; do not repeat the same clarification question. A cancellation, DNC or explicit stop must still be honoured.'}};
 return {blocked:false};
}
export function recordToolFailure(state:Recovery,tool:string,args:any,turn:string):Recovery{
 if(!turn||!guarded.has(tool))return state;
 const failures=state.turn===turn?state.failures||{}:{};
 return {turn,failures:{...failures,[tool]:[...new Set([...(failures[tool]||[]),fingerprint(args)])].slice(-3)}};
}
