import {test,expect} from 'bun:test';
import {toolFailureDecision,recordToolFailure} from '../../src/providers/vapi/ToolFailureRecovery';
test('same failed arguments are blocked even when a new tool ID or JSON property order is used',()=>{
 const state=recordToolFailure({},'schedule-callback',{datetime:'bad',timezone:'Asia/Kolkata'},'turn-1');
 expect(toolFailureDecision(state,'schedule-callback',{timezone:'Asia/Kolkata',datetime:'bad'},'turn-1').result?.needsNewCallerInput).toBe(true);
 expect(toolFailureDecision(state,'schedule-callback',{datetime:'corrected'},'turn-1').blocked).toBe(false);
 expect(toolFailureDecision(state,'schedule-callback',{datetime:'bad',timezone:'Asia/Kolkata'},'turn-2').blocked).toBe(false);
});
test('changing bad arguments repeatedly cannot evade the per-turn failure budget',()=>{
 let state={};for(const datetime of ['bad-1','bad-2','bad-3'])state=recordToolFailure(state,'schedule-callback',{datetime},'turn-1');
 expect(toolFailureDecision(state,'schedule-callback',{datetime:'bad-4'},'turn-1').blocked).toBe(true);
 expect(toolFailureDecision(state,'transfer-to-agent',{reason:'HUMAN_REQUESTED'},'turn-1').blocked).toBe(false);
});
test('stop, cancellation, compliance and identity recovery are not locked out by failed payment work',()=>{
 const state=recordToolFailure({},'send-payment-link',{amount:10},'turn-1');
 for(const path of ['cancel-callback','cancel-handoff','flag-compliance-event','verify-identity'])expect(toolFailureDecision(state,path,{},'turn-1').blocked).toBe(false);
 expect(recordToolFailure(state,'verify-identity',{},'turn-1')).toBe(state);
});
