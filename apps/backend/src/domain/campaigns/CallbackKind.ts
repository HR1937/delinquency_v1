export function isAutomaticBorrowerCallback(c:any){
 return !!c&&!c.assignedContactId&&c.sourceType!=='SPECIALIST_CALLBACK'&&c.sourceType!=='QA_SCENARIO';
}
