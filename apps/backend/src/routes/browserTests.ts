import { Hono } from 'hono';
import { requireOperatorAuth } from '../utils/security';
import { nextBrowserTestDefaults,setupBrowserTestWorkspace } from '../domain/accounts/BrowserTestWorkspace';
export const browserTestRoutes=new Hono();
browserTestRoutes.use('*',requireOperatorAuth);
browserTestRoutes.post('/defaults',async c=>{try{return c.json(await nextBrowserTestDefaults((await c.req.json().catch(()=>({}))).participantId));}catch(error){return c.json({error:(error as Error).message},400);}});
browserTestRoutes.post('/setup',async c=>{try{return c.json(await setupBrowserTestWorkspace((await c.req.json()).participants||[]));}catch(error){return c.json({error:(error as Error).message},422);}});
