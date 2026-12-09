import {test,expect} from 'bun:test';
import {Hono} from 'hono';
import {enforceInternalConsoleBoundary,csrfAndOriginCheck} from '../../src/utils/security';
import {remoteConsoleOrigins} from '../../src/utils/remoteConsole';
import {app as backend} from '../../src/index';
test('public PoC console accepts hosted requests without an access code',async()=>{
 const app=new Hono();app.use('*',csrfAndOriginCheck,enforceInternalConsoleBoundary);app.get('/api/v1/accounts',c=>c.json({ok:true}));app.post('/api/v1/accounts',c=>c.json({ok:true}));
 for(const origin of ['https://deliquency.vercel.app','https://delinquency-frontend.vercel.app'])for(const method of ['GET','POST']){
 const response=await app.request(new Request('https://backend.onrender.com/api/v1/accounts',{method,headers:{host:'backend.onrender.com',origin}}));
 expect(response.status).toBe(200);
 }
});
test('new Vercel deployment can preflight and mutate through the actual backend middleware',async()=>{
 const origin='https://delinquency-frontend.vercel.app';
 const preflight=await backend.request(new Request('https://backend.onrender.com/api/v1/auth/login',{method:'OPTIONS',headers:{origin,'access-control-request-method':'POST','access-control-request-headers':'content-type'}}));
 expect(preflight.status).toBe(204);expect(preflight.headers.get('access-control-allow-origin')).toBe(origin);expect(preflight.headers.get('access-control-allow-methods')).toContain('POST');
 const response=await backend.request(new Request('https://backend.onrender.com/api/v1/auth/login',{method:'POST',headers:{origin,'Content-Type':'application/json'},body:'{}'}));
 expect(response.status).toBe(200);expect(response.headers.get('access-control-allow-origin')).toBe(origin);
 const health=await backend.request(new Request('https://backend.onrender.com/health',{headers:{origin}}));expect(health.status).toBe(200);expect(health.headers.get('access-control-allow-origin')).toBe(origin);
});
test('extra deployment origins normalize and deduplicate while invalid origin entries are rejected',()=>{
 expect(remoteConsoleOrigins('https://other.example/,https://other.example')).toContain('https://other.example');expect(remoteConsoleOrigins('https://other.example/,https://other.example').filter(v=>v==='https://other.example').length).toBe(1);
 expect(()=>remoteConsoleOrigins('*')).toThrow();expect(()=>remoteConsoleOrigins('https://other.example/path')).toThrow();
});
test('provider requests without an Origin still work, and unrelated browser origins do not acquire access',async()=>{
 expect((await backend.request('https://backend.onrender.com/health')).status).toBe(200);
 const response=await backend.request(new Request('https://backend.onrender.com/api/v1/auth/login',{method:'POST',headers:{origin:'https://unrelated.example'}}));
 expect(response.status).toBe(403);expect(response.headers.get('access-control-allow-origin')).toBeNull();
});
