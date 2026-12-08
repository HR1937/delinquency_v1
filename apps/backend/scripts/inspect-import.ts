import postgres from 'postgres';
import { config } from '../src/config';
const source=postgres(process.env.IMPORT_SOURCE_URL!,{max:1,connect_timeout:10});
const target=postgres(config.DATABASE_URL,{max:1,connect_timeout:10});
try {
  const query="SELECT table_name, column_name, data_type, udt_name, is_nullable, column_default FROM information_schema.columns WHERE table_schema='public' ORDER BY table_name,ordinal_position";
  const a=await source.unsafe(query),b=await target.unsafe(query);
  const missing=a.filter(x=>!b.some(y=>y.table_name===x.table_name&&y.column_name===x.column_name));
  const mismatches=a.flatMap(x=>{const y=b.find(y=>y.table_name===x.table_name&&y.column_name===x.column_name);return y&&y.udt_name!==x.udt_name?[{table:x.table_name,column:x.column_name,sourceType:x.udt_name,targetType:y.udt_name}]:[];});
  const counts:Record<string,unknown>={};
  for(const name of [...new Set(a.map(x=>String(x.table_name)))]) {
    if(!/^[a-z_][a-z0-9_]*$/.test(name))throw new Error('Invalid table name');
    const src=await source.unsafe(`SELECT count(*)::int AS n FROM public."${name}"`);
    const dst=b.some(x=>x.table_name===name)?await target.unsafe(`SELECT count(*)::int AS n FROM public."${name}"`):null;
    counts[name]={source:src[0].n,target:dst?.[0]?.n??null};
  }
  console.log(JSON.stringify({source:new URL(process.env.IMPORT_SOURCE_URL!).pathname,target:new URL(config.DATABASE_URL).host,missingColumns:missing.map(x=>({table:x.table_name,column:x.column_name,type:x.udt_name})),mismatches,counts,targetCampaigns:await target`select id,name,status from campaigns`,sourceCampaigns:await source`select id,name,status from campaigns`},null,2));
}finally{await source.end();await target.end();}
