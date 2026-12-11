import {db} from '../../db/client';
export async function campaignQueueOrder(id:string){const row=await db.query.stateChangeLog.findFirst({where:(s,{eq})=>eq(s.fieldName,`campaign_queue_order:${id}`),orderBy:(s,{desc})=>[desc(s.changedAt),desc(s.id)]});return Array.isArray((row?.newValue as any)?.memberIds)?(row!.newValue as any).memberIds as string[]:[];}
export function queueRank(ids:string[],id:string){const i=ids.indexOf(id);return i<0?Number.MAX_SAFE_INTEGER:i;}
