/** Existing origin markers are preserved; verification never changes provenance. */
export type RecordOrigin={isSeeded?:boolean;batchId?:string|null;scenarioType?:string|null;recordPurpose?:string};
export const isBrowserTestAccount=(loan:RecordOrigin)=>loan.recordPurpose==='browser_test';
export function isReferenceAccount(loan: RecordOrigin) {
  return isBrowserTestAccount(loan)||loan.isSeeded === true || !!loan.batchId || !!loan.scenarioType;
}
export const matchesAccountScope=(loan:RecordOrigin,scope?:string)=>scope==='all'||(scope==='browser_test'?isBrowserTestAccount(loan):scope==='reference'?isReferenceAccount(loan)&&!isBrowserTestAccount(loan):!isReferenceAccount(loan));

export function accountOrigin(loan: Parameters<typeof isReferenceAccount>[0]) {
  return isBrowserTestAccount(loan)?'browser_test':loan.isSeeded ? 'seeded_reference' : loan.batchId || loan.scenarioType ? 'generated_scenario' : 'operator_entered';
}
