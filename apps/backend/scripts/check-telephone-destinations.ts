import {db} from '../src/db/client';
import {TelephoneDestinationPolicy} from '../src/providers/twilio/TelephoneDestinationPolicy';
import {config} from '../src/config';
const ids=new Set(config.BROWSER_TEST_PARTICIPANT_IDS.split(','));
const people=(await db.query.qaEscalationRecipients.findMany()).filter(p=>ids.has(p.id));
for(const person of people)console.log(JSON.stringify({participant:person.phoneMasked,...await TelephoneDestinationPolicy.check(person.phoneE164)}));
process.exit(0);
