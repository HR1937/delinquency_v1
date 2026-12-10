import {readFileSync,writeFileSync,mkdirSync} from 'node:fs';
import {isDeepStrictEqual} from 'node:util';
import {config} from '../apps/backend/src/config';
import {browserPracticePolicy} from '../apps/backend/src/providers/vapi/BrowserCallPolicy';
import {browserTools} from '../apps/backend/src/providers/vapi/BrowserTools';

// Read-only by default. Sources are private local backups, never committed here.
const sourceArg=process.argv.find(a=>a.startsWith('--source='));
if(!sourceArg)throw new Error('Supply --source=PATH to a saved assistant JSON; add --apply to update the configured assistant.');
const source=JSON.parse(readFileSync(sourceArg.slice(9),'utf8'));
const fields=['name','voice','model','voicemailMessage','endCallMessage','transcriber','metadata','analysisPlan','artifactPlan','compliancePlan','keypadInputPlan','firstMessageInterruptionsEnabled','stopSpeakingPlan','silenceTimeoutSeconds','maxDurationSeconds','backgroundSound','backgroundDenoisingEnabled','endCallPhrases','voicemailDetection','clientMessages','serverMessages','monitorPlan','credentialIds'];
const known=new Set([...fields,'id','orgId','createdAt','updatedAt','firstMessage','firstMessageMode','startSpeakingPlan','server','latestVersion','isServerUrlSecretSet']);
const unknown=Object.keys(source).filter(k=>!known.has(k));
if(unknown.length)throw new Error(`Review unmapped assistant fields before migration: ${unknown.join(', ')}`);
function rejectAccountReferences(value:any){
 if(!value||typeof value!=='object')return;
 for(const [key,v] of Object.entries(value)){
  if(['toolIds','toolRefs','credentialId','credentialIds','structuredOutputIds','fileIds','knowledgeBaseId'].includes(key)&&v!=null&&(!Array.isArray(v)||v.length))throw new Error(`Account-specific ${key} requires explicit recreation, not copying.`);
  rejectAccountReferences(v);
 }
}
const prompt=readFileSync('docs/VAPI_SYSTEM_PROMPT.md','utf8');
if(!prompt.includes('EARLY-STAGE DELINQUENCY VOICE AGENT'))throw new Error('Canonical prompt is missing.');
const policy=browserPracticePolicy({...source.model,messages:[{role:'system',content:prompt}]});
const payload:any={};for(const key of fields)if(source[key]!==undefined)payload[key]=source[key];
rejectAccountReferences(payload);
payload.model={...source.model,messages:policy.modelMessages};
payload.firstMessage=policy.firstMessage;payload.firstMessageMode=policy.firstMessageMode;
payload.startSpeakingPlan={...source.startSpeakingPlan,...policy.startSpeakingPlan,customEndpointingRules:[...policy.startSpeakingPlan.customEndpointingRules,...(source.startSpeakingPlan?.customEndpointingRules||[]).filter((r:any)=>!policy.startSpeakingPlan.customEndpointingRules.some(n=>n.type===r.type&&n.regex===r.regex))]};
payload.artifactPlan={...source.artifactPlan,...policy.artifactPlan};
const publicBase=new URL(config.PUBLIC_BASE_URL);
if(publicBase.protocol!=='https:')throw new Error('Use a reachable HTTPS PUBLIC_BASE_URL before migration.');
payload.server={timeoutSeconds:source.server?.timeoutSeconds??20,url:new URL('/api/v1/webhooks/vapi',publicBase).href,headers:{'x-vapi-secret':config.VAPI_WEBHOOK_SECRET}};
if(!config.VAPI_WEBHOOK_SECRET)throw new Error('Backend webhook authentication is missing.');
const headers={Authorization:`Bearer ${config.VAPI_PRIVATE_API_KEY}`,'Content-Type':'application/json'};
async function assistant(){const r=await fetch(`https://api.vapi.ai/assistant/${config.VAPI_ASSISTANT_ID}`,{headers,signal:AbortSignal.timeout(15000)});if(!r.ok)throw new Error(`Target assistant lookup failed (${r.status})`);return await r.json() as any;}
const before=await assistant();
if(before.orgId===source.orgId)throw new Error('Source and destination are the same organization; this is not an account migration.');
const tools=browserTools(new URL('/api/v1/webhooks/browser/SESSION/SIGNED_TOKEN',publicBase).href);
console.log(JSON.stringify({mode:process.argv.includes('--apply')?'apply':'dry-run',sourceSnapshotReadable:true,differentOrganizations:true,fields:Object.keys(payload),model:payload.model.model,voice:payload.voice,transcriber:payload.transcriber,toolCount:tools.length,toolNames:tools.map(t=>t.function.name),toolBinding:'Backend attaches session-signed function tools for each call; no account-scoped MCP server or tool IDs are required.',callsPlaced:0}));
if(!process.argv.includes('--apply'))process.exit(0);
mkdirSync('.cache',{recursive:true});
const stamp=new Date().toISOString().replace(/[:.]/g,'-');
writeFileSync(`.cache/migration-new-assistant-before-apply-${stamp}.json`,JSON.stringify(before),{flag:'wx'});
const r=await fetch(`https://api.vapi.ai/assistant/${config.VAPI_ASSISTANT_ID}`,{method:'PATCH',headers,body:JSON.stringify(payload),signal:AbortSignal.timeout(25000)});
if(!r.ok){const failure=await r.json().catch(()=>({}));writeFileSync('.cache/migration-api-error.json',JSON.stringify(failure));throw new Error(`Vapi rejected migration (${r.status}); private diagnostics saved locally.`);}
const after=await assistant();
writeFileSync('.cache/migration-new-assistant-after.json',JSON.stringify(after));
const mismatch=Object.keys(payload).filter(key=>!isDeepStrictEqual(payload[key],after[key]));
if(mismatch.length)throw new Error(`Saved configuration differs for: ${mismatch.join(', ')}. Inspect private snapshot before claiming success.`);
writeFileSync('docs/VAPI_SYSTEM_PROMPT.md',policy.modelMessages.filter((m:any)=>m.role==='system').map((m:any)=>m.content).join('\n\n')+'\n');
console.log(JSON.stringify({savedFieldsVerified:Object.keys(payload),canonicalPromptSaved:true,defaultFillersSuppressed:tools.filter(t=>t.type==='function').every(t=>t.messages.some(m=>m.type==='request-start')),callsPlaced:0,smsSent:0}));
process.exit(0);
