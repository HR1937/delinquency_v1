import {test,expect} from 'bun:test';
import {rankCampaignContacts} from '../../src/jobs/CampaignDialer';
import {queueRank} from '../../src/domain/campaigns/QueueOrder';
test('saved UI queue order wins over risk score, with new members appended',()=>{const ids=['second','first'];const items=[{member:{id:'first'},risk:99},{member:{id:'second'},risk:1},{member:{id:'new'},risk:100}].map(x=>({...x,manualRank:queueRank(ids,x.member.id)}));expect(rankCampaignContacts(items).map(x=>x.member.id)).toEqual(['second','first','new']);});
test('without saved order the existing risk priority remains',()=>{expect(rankCampaignContacts([{member:{id:'low'},risk:1},{member:{id:'high'},risk:40}]).map(x=>x.member.id)).toEqual(['high','low']);});
test('a due callback takes priority over the saved ordinary queue',()=>{expect(rankCampaignContacts([{member:{id:'ordinary'},manualRank:0,risk:99},{member:{id:'requested'},manualRank:10,risk:1,callback:{id:'due'}}]).map(x=>x.member.id)).toEqual(['requested','ordinary']);});
