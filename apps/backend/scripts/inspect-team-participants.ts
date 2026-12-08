import {db} from '../src/db/client';
import {config} from '../src/config';
const recipients=await db.query.qaEscalationRecipients.findMany();
const sources=[...recipients.map(r=>({source:'stored_team_recipient',label:r.displayName,phone:r.phoneE164})),...[config.VERIFIED_PHONE_NUMBER,...config.ALLOWED_TEST_DESTINATIONS.split(','),...config.VERIFIED_CALL_DESTINATIONS_E164].filter(Boolean).map(phone=>({source:'local_configuration',label:'',phone}))];
console.log(JSON.stringify(sources.map(r=>({source:r.source,label:r.label,lastFour:r.phone.slice(-4)})),null,2));process.exit(0);
