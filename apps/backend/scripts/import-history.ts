import postgres from 'postgres';
import { config } from '../src/config';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { resolve } from 'node:path';

const importHash='e76e82ca907c2dc42d63105539f28a890f876e5c9a147d5240d85da61bced492';
const folder=resolve('.cache/database-import');
const sqlBytes=readFileSync(resolve(folder,'verified-source.sql'));
if(createHash('sha256').update(sqlBytes).digest('hex')!==importHash)throw new Error('Verified SQL changed.');
if(!new URL(config.DATABASE_URL).hostname.startsWith('ep-tiny-hat-b3ly3e37'))throw new Error('Refusing unexpected target endpoint.');
if(!process.env.IMPORT_SOURCE_URL || new URL(process.env.IMPORT_SOURCE_URL).pathname!=='/delinquency_import_20261125')throw new Error('Use the inspected local staging database.');
const source=postgres(process.env.IMPORT_SOURCE_URL,{max:1,connect_timeout:10});
const target=postgres(config.DATABASE_URL,{max:1,connect_timeout:15});
const order=['campaigns','loans','borrowers','phone_numbers','campaign_members','campaign_membership_audit','eligibility_evaluations','call_attempts','conversation_sessions','ptp_commitments','callbacks','v1_restrictions','dnc_records','compliance_events','human_escalations','sms_messages','provider_webhook_events','state_change_log','scheduled_jobs','call_override_audits','servicing_outbox','qa_scenario_batches','qa_simulation_runs','operator_sessions','operational_settings','qa_escalation_recipients','verified_call_destinations','integration_health'];
const oldEmptyTemplates=['22046de7-484e-4593-9569-5b61542fa2f9','63c1be33-5d8e-439a-ba76-3017ca360c21','485dc025-079e-4f21-a549-e3809edb26c0'];
function canonical(x:any):string {
  if(x instanceof Date)return JSON.stringify(x.toISOString());
  if(Array.isArray(x))return `[${x.map(canonical).join(',')}]`;
  if(x&&typeof x==='object')return `{${Object.keys(x).sort().map(k=>`${JSON.stringify(k)}:${canonical(x[k])}`).join(',')}}`;
  return JSON.stringify(x);
}
try {
  mkdirSync(folder,{recursive:true});
  const metadata=await source`SELECT table_name,column_name,data_type FROM information_schema.columns WHERE table_schema='public' ORDER BY ordinal_position`;
  const rows:Record<string,any[]>={}, backup:Record<string,any[]>={};
  for(const table of order){rows[table]=await source.unsafe(`SELECT * FROM public."${table}"`);}
  if(Object.values(rows).reduce((n,a)=>n+a.length,0)!==581)throw new Error('Staging source count changed.');
  const targetTables=await target`SELECT tablename FROM pg_tables WHERE schemaname='public'`;
  for(const t of targetTables){const table=String(t.tablename);if(!/^[a-z_][a-z0-9_]*$/.test(table))throw new Error('Invalid table');backup[table]=await target.unsafe(`SELECT * FROM public."${table}"`);}
  const backupPath=resolve(folder,`neon-before-import-${Date.now()}.json`);
  writeFileSync(backupPath,JSON.stringify({observedAt:new Date().toISOString(),tables:backup},null,2));
  if(!process.argv.includes('--apply')){console.log(JSON.stringify({mode:'inspection',sourceRows:581,sourceTables:order.length,targetCounts:Object.fromEntries(Object.entries(backup).map(([k,v])=>[k,v.length])),backupPath},null,2));process.exitCode=0;}
  else {
    const report=await target.begin(async tx=>{
      await tx`SELECT pg_advisory_xact_lock(73492119)`;
      await tx.unsafe('CREATE SCHEMA IF NOT EXISTS import_archive');
      await tx.unsafe('CREATE TABLE IF NOT EXISTS import_archive.source_conflicts (import_hash text NOT NULL, table_name text NOT NULL, record_id text NOT NULL, source_row jsonb NOT NULL, target_row jsonb NOT NULL, recorded_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY (import_hash,table_name,record_id))');
      if(!targetTables.some(t=>t.tablename==='integration_health')){
        const ddl=sqlBytes.toString('utf8').match(/CREATE TABLE public\.integration_health \([\s\S]*?\n\);/);
        if(!ddl)throw new Error('Expected integration_health DDL missing');
        await tx.unsafe(ddl[0]);
      }
      const result:any={sourceHash:importHash,inserted:{},preservedConflicts:[],archivedEmptyTemplates:[],verifiedSourceRows:0,backupPath};
      for(const table of order){
        const columns=metadata.filter(m=>m.table_name===table).map(m=>String(m.column_name));
        const jsonColumns=new Set(metadata.filter(m=>m.table_name===table&&['json','jsonb'].includes(String(m.data_type))).map(m=>String(m.column_name)));
        const old=await tx.unsafe(`SELECT * FROM public."${table}"`);
        const add=[];
        for(const row of rows[table]){
          const existing=old.find(e=>e.id===row.id);
          if(existing){
            if(columns.some(c=>canonical(existing[c])!==canonical(row[c]))){
              // Never overwrite live state. Keep the entire source row, including historical OFF settings.
              await tx`INSERT INTO import_archive.source_conflicts (import_hash,table_name,record_id,source_row,target_row) VALUES (${importHash},${table},${String(row.id)},${tx.json(row)},${tx.json(existing)}) ON CONFLICT DO NOTHING`;
              result.preservedConflicts.push({table,id:row.id});
            }
          }else add.push(Object.fromEntries(columns.map(c=>[c,row[c]!==null&&jsonColumns.has(c)?tx.json(row[c]):row[c]])));
        }
        if(add.length)await tx`INSERT INTO public.${tx(table)} ${tx(add,columns)}`;
        result.inserted[table]=add.length;
        const after=await tx.unsafe(`SELECT * FROM public."${table}"`);
        for(const row of rows[table]){
          const saved=after.find(e=>e.id===row.id);
          if(!saved)throw new Error(`Missing source record in ${table}`);
          if(result.preservedConflicts.some((x:any)=>x.table===table&&x.id===row.id)){result.verifiedSourceRows++;continue;}
          for(const column of columns)if(canonical(saved[column])!==canonical(row[column]))throw new Error(`Source value changed: ${table}.${column}`);
          result.verifiedSourceRows++;
        }
      }
      for(const template of oldEmptyTemplates){
        const [used]=await tx`SELECT (SELECT count(*) FROM campaign_members WHERE campaign_id=${template})+(SELECT count(*) FROM loans WHERE campaign_id=${template})+(SELECT count(*) FROM scheduled_jobs WHERE campaign_id=${template})+(SELECT count(*) FROM conversation_sessions WHERE campaign_id=${template}) AS n`;
        if(Number(used.n)!==0)throw new Error('An empty template now has user work; refusing automatic archival.');
        const [archived]=await tx`UPDATE campaigns SET status='archived',updated_at=now() WHERE id=${template} AND status='draft' RETURNING id,name`;
        if(archived){await tx`INSERT INTO state_change_log (field_name,previous_value,new_value,reason,changed_by) VALUES ('empty_campaign_template_archived',${tx.json({campaignId:template,status:'draft'})},${tx.json({campaignId:template,status:'archived'})},'Preserved the imported historical campaign and archived the empty template created during setup.','history_import')`;result.archivedEmptyTemplates.push(archived);}
      }
      await tx`INSERT INTO state_change_log (field_name,new_value,reason,changed_by) VALUES ('historical_database_imported',${tx.json({sourceHash:importHash,verifiedSourceRows:result.verifiedSourceRows,preservedConflicts:result.preservedConflicts})},'Verified SQL restored into staging, then source records merged without deleting target records.','history_import')`;
      return result;
    });
    writeFileSync(resolve(folder,'import-result.json'),JSON.stringify(report,null,2));
    console.log(JSON.stringify(report,null,2));
  }
}finally{await source.end();await target.end();}
