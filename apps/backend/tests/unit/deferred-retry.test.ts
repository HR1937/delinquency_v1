import {test,expect} from 'bun:test';
import {retryCandidates} from '../../src/domain/retry/DeferredBorrowerRetry';
test('an unspecified Tuesday 14:00 deferral moves to another weekday and hour',()=>{
 const at=new Date('2026-12-08T08:30:00Z'),c=retryCandidates(at,'Asia/Kolkata',1);
 expect(c.length).toBeGreaterThan(0);
 const f=new Intl.DateTimeFormat('en',{timeZone:'Asia/Kolkata',weekday:'short',hour:'numeric',hourCycle:'h23'});
 for(const d of c){expect(f.format(d)).not.toContain('Tue');expect(f.format(d)).not.toContain('Sat');expect(f.format(d)).not.toContain('Sun');expect(Number(new Intl.DateTimeFormat('en',{timeZone:'Asia/Kolkata',hour:'numeric',hourCycle:'h23'}).format(d))).not.toBe(14);}
});
test('after two unsuccessful contacts only weekend candidates are proposed',()=>{
 const c=retryCandidates(new Date('2026-12-09T03:30:00Z'),'Asia/Kolkata',2);
 expect(c.length).toBeGreaterThan(0);for(const d of c)expect(['Sat','Sun']).toContain(new Intl.DateTimeFormat('en',{timeZone:'Asia/Kolkata',weekday:'short'}).format(d));
});

test('quarter-hour timezone offsets still produce local whole-hour candidates',()=>{const c=retryCandidates(new Date('2026-12-08T08:15:00Z'),'Asia/Kathmandu',1);expect(c.length).toBeGreaterThan(0);expect(new Intl.DateTimeFormat('en',{timeZone:'Asia/Kathmandu',minute:'2-digit'}).format(c[0])).toBe('0');});
