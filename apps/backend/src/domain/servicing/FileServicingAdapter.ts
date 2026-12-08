import {mkdir,writeFile,readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import path from 'node:path';
import {sanitizePayload} from '../../utils/sanitizer';
import {db} from '../../db/client';
import {servicingOutbox,stateChangeLog} from '../../db/schema';
import {eq,sql} from 'drizzle-orm';
export const servicingLedgerRoot=fileURLToPath(new URL(process.env.NODE_ENV==='test'?'../../../../../.cache/test-servicing-ledger/':'../../../../../.cache/servicing-ledger/',import.meta.url));
export async function writeServicingReceipt(record:any,root=servicingLedgerRoot){
  if(record.validationStatus!=='valid'||record.commitStatus!=='committed')throw new Error('Only valid, committed outcomes can be delivered.');
  const purpose=record.adapterTarget==='BROWSER_TEST_ONLY'?'browser-test':'servicing';
  const content=JSON.stringify({schemaVersion:'1.0.0',deliveryId:record.id,purpose,referenceNumber:record.referenceNumber,payload:sanitizePayload(record.payload)},null,2)+'\n';
  const hash=createHash('sha256').update(content).digest('hex');
  const name=`${record.id}-${hash.slice(0,16)}.json`;
  const directory=path.join(root,purpose),target=path.join(directory,name);
  await mkdir(directory,{recursive:true});
  try{await writeFile(target,content,{flag:'wx'});}catch(error:any){if(error.code!=='EEXIST')throw error;if(await readFile(target,'utf8')!==content)throw new Error('Receipt integrity check failed.');}
  return {reference:`file:${purpose}/${name}`,sha256:hash,purpose};
}
export async function deliverServicingFile(id:string){
  return db.transaction(async tx=>{
    await tx.execute(sql`SELECT id FROM servicing_outbox WHERE id=${id} FOR UPDATE`);
    const record=await tx.query.servicingOutbox.findFirst({where:(o,{eq})=>eq(o.id,id)});
    if(!record)throw new Error('Outbox record not found');
    if(record.deliveryStatus==='synced_external')throw new Error('This outcome was already acknowledged externally.');
    const receipt=await writeServicingReceipt(record);
    const duplicate=record.deliveryStatus==='delivered_file'&&record.externalReference===receipt.reference;
    const [saved]=await tx.update(servicingOutbox).set({deliveryStatus:'delivered_file',externalReference:receipt.reference,lastAttemptAt:new Date(),lastError:null,retryCount:duplicate?record.retryCount:record.retryCount+1,nextRetryAt:null,updatedAt:new Date()}).where(eq(servicingOutbox.id,id)).returning();
    if(!duplicate)await tx.insert(stateChangeLog).values({loanId:record.loanId,fieldName:'servicing_file_delivered',newValue:{outboxId:id,reference:receipt.reference,sha256:receipt.sha256,purpose:receipt.purpose},changedBy:'operator'});
    return {success:true,duplicate,receipt,record:saved,message:'Delivered to the local file receiver. No external servicing platform was contacted.'};
  });
}
export async function readServicingReceipt(reference:string){
  if(!/^file:(browser-test|servicing)\/[0-9a-f-]{36}-[0-9a-f]{16}\.json$/.test(reference))throw new Error('No valid file receipt exists.');
  return readFile(path.join(servicingLedgerRoot,reference.slice(5)),'utf8');
}
