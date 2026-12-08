import {localDate} from './ServicingClock';
import { db } from '../../db/client';
import { borrowers, campaigns, campaignMembers, loans, phoneNumbers, qaEscalationRecipients, scheduledJobs, stateChangeLog, dncRecords, v1Restrictions, callbacks } from '../../db/schema';
import { eq, sql } from 'drizzle-orm';
import { internalBrowserParticipants } from './InternalBrowserParticipants';

export async function nextBrowserTestDefaults(participantId?:string) {
  const result=await db.execute(sql`SELECT nextval('browser_test_account_number_seq')::int AS number`);
  const number=Number(result[0].number),index=(number-1)%10;
  const defaults:any={recordPurpose:'browser_test',generatedTestTemplate:true,loanNumber:`BTEST-${String(number).padStart(6,'0')}`,
    firstName:'Browser Test',lastName:`Example ${String(index+1).padStart(2,'0')}`,dpd:5+index*3,pastDueAmount:String(250+index*75),totalToCure:String(300+index*75),upb:String(120000+index*5000),
    phoneE164:`+120255501${String(10+index).padStart(2,'0')}`,timezoneIana:'Asia/Kolkata',lineType:'mobile',tcpaConsent:false,consentEvidence:'No telephone consent recorded; browser test only.',templateNumber:index+1};
  if(participantId){
    if(!(await internalBrowserParticipants()).some(p=>p.id===participantId))throw new Error('Choose a confirmed team contact.');
    const contact=await db.query.qaEscalationRecipients.findFirst({where:(r,{eq})=>eq(r.id,participantId)});
    if(!contact)throw new Error('Team contact not found.');
    const [firstName,...last]=contact.displayName.trim().split(/\s+/);
    Object.assign(defaults,{participantId,firstName,lastName:last.join(' '),phoneE164:contact.phoneE164});
  }
  return defaults;
}

/** Idempotent, browser-only examples requested by the owner; imported source rows are never rewritten. */
export async function setupBrowserTestWorkspace(names:Array<{id:string;firstName:string;lastName:string}>) {
  const allowed=new Set((await internalBrowserParticipants()).map(p=>p.id));
  if(names.length!==2||names.some(p=>!allowed.has(p.id)||!p.firstName?.trim()||!p.lastName?.trim()))throw new Error('Provide the two owner-confirmed team identities.');
  const reserved=await Promise.all(names.map(n=>nextBrowserTestDefaults(n.id)));
  return db.transaction(async tx=>{
    await tx.execute(sql`SELECT pg_advisory_xact_lock(73492119)`);
    const allCamps=await tx.query.campaigns.findMany();
    let gen=allCamps.find(c=>c.name.replace(/[\s-]/g,'').toLowerCase()==='genz');
    if(gen){
      const existingMembers=await tx.query.campaignMembers.findMany({where:(m,{eq})=>eq(m.campaignId,gen!.id)});
      for(const member of existingMembers){const loan=await tx.query.loans.findFirst({where:(l,{eq})=>eq(l.id,member.loanId)});if(loan&&loan.recordPurpose!=='browser_test')throw new Error('Gen Z already contains servicing/reference records; review those memberships before converting it.');}
      [gen]=await tx.update(campaigns).set({recordPurpose:'browser_test',requireVerifiedContact:true,status:'ready',description:'Accounts with internally verified contacts.',updatedAt:new Date()}).where(eq(campaigns.id,gen.id)).returning();
    }else [gen]=await tx.insert(campaigns).values({name:'Gen Z',dpdMin:1,dpdMax:59,status:'ready',recordPurpose:'browser_test',requireVerifiedContact:true,description:'Accounts with internally verified contacts.'}).returning();
    let created=0;
    for(let i=0;i<names.length;i++){
      const name=names[i],marker=`browser_team:${name.id}`;
      await tx.update(qaEscalationRecipients).set({displayName:`${name.firstName.trim()} ${name.lastName.trim()}`,updatedAt:new Date()}).where(eq(qaEscalationRecipients.id,name.id));
      let loan=await tx.query.loans.findFirst({where:(l,{eq})=>eq(l.scenarioType,marker)});
      if(!loan){
        const defaults=reserved[i];
        [loan]=await tx.insert(loans).values({loanNumber:defaults.loanNumber,recordPurpose:'browser_test',scenarioType:marker,servicingTimezone:'Asia/Kolkata',dpdAsOfDate:localDate(new Date(),'Asia/Kolkata'),dpdBaseline:15+i*8,dpd:15+i*8,delinquencyBucket:'1-30',pastDueAmount:'1250.00',totalToCure:'1350.00',upb:'180000.00',campaignId:gen.id}).returning();
        const [person]=await tx.insert(borrowers).values({loanId:loan.id,firstName:name.firstName.trim(),lastName:name.lastName.trim(),isPrimary:true}).returning();
        const contact=await tx.query.qaEscalationRecipients.findFirst({where:(r,{eq})=>eq(r.id,name.id)});
        const [phone]=await tx.insert(phoneNumbers).values({loanId:loan.id,borrowerId:person.id,phoneE164:contact!.phoneE164,lineType:'mobile',timezoneIana:'Asia/Kolkata',isPrimary:true,isActive:true,isVerified:true,verifiedBy:'project_owner',verifiedAt:new Date(),verificationNotes:'Owner supplied the team identity and confirmed participation for browser testing. No mortgage identity or telephone consent is implied.',tcpaConsent:false,consentState:'MISSING',isHygieneVerified:false}).returning();
        await tx.insert(campaignMembers).values({campaignId:gen.id,loanId:loan.id,selectedPhoneNumberId:phone.id,status:'active',addedReason:'owner_requested_browser_test'});
        created++;
      }
    }
    const cohorts=[];
    for(const range of [[1,30],[31,59]]){
      let camp=allCamps.find(c=>c.status!=='archived'&&c.dpdMin===range[0]&&c.dpdMax===range[1]&&/early.stage delinquency/i.test(c.name));
      if(camp)[camp]=await tx.update(campaigns).set({recordPurpose:'browser_test',status:'ready',description:'Servicing scenarios covering eligible and restricted accounts.',updatedAt:new Date()}).where(eq(campaigns.id,camp.id)).returning();
      else [camp]=await tx.insert(campaigns).values({name:`Early-Stage Delinquency — ${range[0]}–${range[1]} DPD`,dpdMin:range[0],dpdMax:range[1],recordPurpose:'browser_test',status:'ready',description:'Servicing scenarios covering eligible and restricted accounts.'}).returning();
      cohorts.push(camp);
    }
    const sourceLoans=(await tx.query.loans.findMany()).filter(l=>l.isSeeded&&/^LN-1000\d{2}$/.test(l.loanNumber)&&l.recordPurpose!=='browser_test');
    for(const source of sourceLoans){
      const marker=`browser_demo:${source.loanNumber}`;
      if(await tx.query.loans.findFirst({where:(l,{eq})=>eq(l.scenarioType,marker)}))continue;
      const index=Number(source.loanNumber.slice(-3));
      const allocation=await tx.execute(sql`SELECT nextval('browser_test_account_number_seq')::int AS number`);
      const camp=cohorts.find(c=>c.dpdMin===(source.dpd>30?31:1))!;
      const {id:unused,createdAt:createdAt,updatedAt:updatedAt,...fields}=source;
      const [loan]=await tx.insert(loans).values({...fields,loanNumber:`BTEST-${String(allocation[0].number).padStart(6,'0')}`,recordPurpose:'browser_test',isSeeded:false,servicingTimezone:'Asia/Kolkata',dpdAsOfDate:localDate(new Date(),'Asia/Kolkata'),dpdBaseline:source.dpd,scenarioType:marker,batchId:null,campaignId:camp.id}).returning();
      const people=await tx.query.borrowers.findMany({where:(b,{eq})=>eq(b.loanId,source.id)});
      const peopleIds=new Map<string,string>();
      for(const old of people){const {id,loanId,createdAt,...data}=old;const [person]=await tx.insert(borrowers).values({...data,loanId:loan.id,isSeeded:false}).returning();peopleIds.set(id,person.id);}
      const phones=await tx.query.phoneNumbers.findMany({where:(p,{eq})=>eq(p.loanId,source.id)});
      const phoneIds=new Map<string,string>();let selectedPhoneId:string|undefined;
      for(const old of phones){const {id,loanId,borrowerId,createdAt,updatedAt,...data}=old;const [phone]=await tx.insert(phoneNumbers).values({...data,loanId:loan.id,borrowerId:peopleIds.get(borrowerId)!,timezoneIana:old.timezoneIana?'Asia/Kolkata':null,isVerified:false,verifiedBy:null,verifiedAt:null,verificationNotes:null,isSeeded:false,consentSource:'browser_test_example'}).returning();phoneIds.set(id,phone.id);if(old.isPrimary)selectedPhoneId=phone.id;}
      await tx.insert(campaignMembers).values({campaignId:camp.id,loanId:loan.id,selectedPhoneNumberId:selectedPhoneId||phoneIds.values().next().value,status:'active',addedReason:'browser_test_scenario_example'});
      for(const old of await tx.query.dncRecords.findMany({where:(d,{eq})=>eq(d.loanId,source.id)})){const {id,loanId,phoneNumberId,sourceCallAttemptId,...data}=old;await tx.insert(dncRecords).values({...data,loanId:loan.id,phoneNumberId:phoneNumberId?phoneIds.get(phoneNumberId):null,sourceCallAttemptId:null,source:'browser_test_scenario'});}
      for(const old of await tx.query.v1Restrictions.findMany({where:(r,{eq})=>eq(r.loanId,source.id)})){const {id,loanId,phoneNumberId,sourceCallAttemptId,createdAt,...data}=old;await tx.insert(v1Restrictions).values({...data,loanId:loan.id,phoneNumberId:phoneNumberId?phoneIds.get(phoneNumberId):null,sourceCallAttemptId:null,restrictionStart:new Date(Date.now()-3600000),restrictionEnd:new Date(Date.now()+86400000)});}
      if(index===18)await tx.insert(callbacks).values({loanId:loan.id,phoneNumberId:selectedPhoneId,sourceType:'QA_SCENARIO',callbackRequestedAt:new Date(),callbackScheduledDatetime:new Date(Date.now()+86400000),callbackTimezoneIana:'Asia/Kolkata',humanReadableNote:'Browser-test example: borrower callback scheduled for tomorrow.'});
      created++;
    }
    const ids=[gen.id,...cohorts.map(c=>c.id)];
    for(const id of ids){const members=await tx.query.campaignMembers.findMany({where:(m,{and,eq})=>and(eq(m.campaignId,id),eq(m.status,'active'))});for(const member of members){const loan=await tx.query.loans.findFirst({where:(l,{eq})=>eq(l.id,member.loanId)});if(loan?.recordPurpose!=='browser_test')continue;const job=await tx.query.scheduledJobs.findFirst({where:(j,{and,eq})=>and(eq(j.campaignId,id),eq(j.loanId,member.loanId))});if(!job)await tx.insert(scheduledJobs).values({campaignId:id,loanId:member.loanId,phoneNumberId:member.selectedPhoneNumberId,jobType:'BROWSER_TEST',dueAtUtc:new Date(),originalTimezoneIana:'Asia/Kolkata',scheduledBy:'owner_requested_browser_test',notes:'Browser-only practice. No telephone dispatch permitted.'});}}
    await tx.insert(stateChangeLog).values({fieldName:'browser_test_workspace_prepared',newValue:{campaignIds:ids,createdAccounts:created,purpose:'browser_test'},reason:'Owner requested Gen Z prerequisites and populated DPD scenario campaigns.',changedBy:'project_owner'});
    return {campaignId:gen.id,cohortIds:cohorts.map(c=>c.id),createdAccounts:created};
  });
}
