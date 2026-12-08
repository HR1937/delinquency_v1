import {config} from '../../config';
import {db} from '../../db/client';
import {internalBrowserParticipants} from './InternalBrowserParticipants';
export function authorizedTelephoneEnabled(){return !!config.AUTHORIZED_TELEPHONE_PARTICIPANT_IDS.trim();}
export async function authorizedTelephoneContact(loan:any,phone:any){
 const id=loan?.scenarioType?.startsWith('browser_team:')?loan.scenarioType.slice('browser_team:'.length):'';
 if(loan?.recordPurpose!=='browser_test'||!config.AUTHORIZED_TELEPHONE_PARTICIPANT_IDS.split(',').map(s=>s.trim()).includes(id))return null;
 if(!(await internalBrowserParticipants()).some(p=>p.id===id))return null;
 const recipient=await db.query.qaEscalationRecipients.findFirst({where:(r,{eq})=>eq(r.id,id)});
 return recipient?.phoneE164===phone?.phoneE164&&phone.loanId===loan.id?recipient:null;
}
