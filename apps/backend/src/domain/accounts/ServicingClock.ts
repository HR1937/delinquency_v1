/** Calendar days belong to an explicitly recorded account timezone, never the operator or host. */
export function localDate(now: Date, timezone: string): string {
  if (!timezone) throw new Error('Account servicing timezone is missing');
  const parts = new Intl.DateTimeFormat('en-US', {timeZone:timezone,year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(now);
  return ['year','month','day'].map(key=>parts.find(p=>p.type===key)!.value).join('-');
}
export function calendarDays(from:string,to:string):number {
  const parse=(s:string)=>{if(!/^\d{4}-\d{2}-\d{2}$/.test(s)||!Number.isFinite(Date.parse(`${s}T00:00:00Z`)))throw new Error('Invalid calendar date');const parsed=Date.parse(`${s}T00:00:00Z`);if(new Date(parsed).toISOString().slice(0,10)!==s)throw new Error('Invalid calendar date');return parsed;};
  return Math.round((parse(to)-parse(from))/86400000);
}
export function currentDpd(loan:{dpd:number;dpdBaseline?:number|null;dpdAsOfDate?:string|null;servicingTimezone?:string|null;recordPurpose?:string;isSeeded?:boolean;batchId?:string|null;scenarioType?:string|null},now=new Date()) {
  if(loan.recordPurpose!=='browser_test'&&(loan.recordPurpose==='reference'||loan.isSeeded||loan.batchId||loan.scenarioType)||loan.dpdBaseline==null||!loan.dpdAsOfDate||!loan.servicingTimezone)return loan.dpd;
  // A snapshot of a current loan (zero DPD) does not establish an unpaid due date.
  if(loan.dpdBaseline===0)return 0;
  return Math.max(0,loan.dpdBaseline+Math.max(0,calendarDays(loan.dpdAsOfDate,localDate(now,loan.servicingTimezone))));
}
export const delinquencyBucket=(dpd:number)=>dpd===0?'current':dpd<=30?'1-30':dpd<=59?'31-59':'60+';
