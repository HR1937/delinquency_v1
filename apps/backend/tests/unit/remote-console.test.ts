import {test,expect} from 'bun:test';
import {Hono} from 'hono';
import {enforceInternalConsoleBoundary,csrfAndOriginCheck} from '../../src/utils/security';
test('public PoC console accepts hosted requests without an access code',async()=>{
 const app=new Hono();app.use('*',csrfAndOriginCheck,enforceInternalConsoleBoundary);app.get('/api/v1/accounts',c=>c.json({ok:true}));app.post('/api/v1/accounts',c=>c.json({ok:true}));
 for(const method of ['GET','POST']){
 const response=await app.request(new Request('https://tunnel.example/api/v1/accounts',{method,headers:{host:'tunnel.example',origin:'https://deliquency.vercel.app'}}));
 expect(response.status).toBe(200);
 }
});
