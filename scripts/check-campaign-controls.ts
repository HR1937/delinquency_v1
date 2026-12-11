import {chromium} from 'playwright';
const browser=await chromium.launch({headless:true});
const camp:any={id:'11111111-1111-4111-8111-111111111111',name:'Campaign smoke fixture',status:'ready',activeMembers:1,completedCallsCount:0,dpdMin:1,dpdMax:59,recordPurpose:'browser_test'};
let telephone=true;const actions:any[]=[];const page=await browser.newPage();const errors:string[]=[];page.on('pageerror',e=>errors.push(e.message));
// Run after building the frontend and starting its preview on port 5177.
// All API traffic is fulfilled locally; other external writes are blocked.
await page.route('**/*',route=>['GET','HEAD','OPTIONS'].includes(route.request().method())?route.fallback():route.abort());
await page.route('**/api/v1/**',async route=>{
 const req=route.request(),p=new URL(req.url()).pathname.replace('/api/v1','');let body:any=[];
 if(p==='/settings')body={voiceMode:telephone?'OUTBOUND_CALLS':'BROWSER_TESTING',effective:{outboundCalls:telephone,browserTesting:!telephone,campaignAutodispatch:false,sms:false},ceilings:{campaignAutodispatchEnabled:true,authorizedTelephoneTesting:true},lockReasons:{}};
 else if(p==='/campaigns')body=[camp];
 else if(p==='/auth/session')body={authenticated:true};
 else if(p==='/browser/config')body={ready:true,internalParticipants:[],blockers:[]};
 else if(p==='/operations/summary')body={};
 else if(p==='/operations/readiness')body={services:{}};
 else if(p==='/operations/dialer')body={heartbeat:{lastResult:'disabled',blockedContacts:[]},maxConcurrentCalls:1,minIntervalSeconds:15};
 else if(p.endsWith('/workspace'))body={campaignId:camp.id,members:[],queue:[]};
 else if(p===`/operations/campaigns/${camp.id}/start`){actions.push(p);camp.status='running';body={success:true,campaign:camp};}
 else if(p===`/campaigns/${camp.id}/status`){actions.push(p);camp.status=JSON.parse(req.postData()||'{}').status;body={success:true,campaign:camp};}
 await route.fulfill({status:200,contentType:'application/json',headers:{'Access-Control-Allow-Origin':'*'},body:JSON.stringify(body)});
});
try{
 await page.goto('http://127.0.0.1:5177/',{waitUntil:'networkidle'});
 await page.getByRole('button',{name:'Campaigns',exact:true}).click();
 await page.getByRole('button',{name:/Campaign smoke fixture/}).click();
 const start=page.getByRole('button',{name:/^(Start automatic calls|Resume automatic calls)$/});
 if(!await start.isEnabled())throw new Error('Telephone start was unexpectedly disabled');
 await start.click();await page.getByRole('button',{name:'Pause campaign',exact:true}).waitFor();
 if(await start.count())throw new Error('Running campaign still shows start');
 await page.getByRole('button',{name:'Pause campaign',exact:true}).click();await start.waitFor();
 if(camp.status!=='paused')throw new Error('Pause did not persist');
 telephone=false;await page.reload({waitUntil:'networkidle'});
 await page.getByRole('button',{name:'Campaigns',exact:true}).click();await page.getByRole('button',{name:/Campaign smoke fixture/}).click();
 if(!await start.isDisabled())throw new Error('Browser mode must not permit automatic telephone start');
 if(!await page.getByText('Select Telephone calls in the left sidebar to enable automatic calling. Changing the voice channel does not start this campaign.',{exact:true}).isVisible())throw new Error('Disabled Start needs a visible explanation');
 if(errors.length)throw new Error('Page error');
 console.log(JSON.stringify({startMapsToAutomaticEndpoint:true,pausePersists:true,browserModeCannotStartTelephone:true,pageErrors:errors.length,mockedActions:actions.length,paidProviderRequests:0}));
}finally{await browser.close();}
