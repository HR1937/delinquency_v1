import { db } from '../src/db/client';
import { config } from '../src/config';
import { sql } from 'drizzle-orm';
const tableRows = await db.execute(sql`select tablename from pg_tables where schemaname = 'public' order by tablename`);
const counts: Record<string,number> = {};
for (const row of tableRows) {
  const name = String(row.tablename);
  if (!/^[a-z_]+$/.test(name)) continue;
  const result = await db.execute(sql.raw(`select count(*)::int as count from "${name}"`));
  counts[name] = Number(result[0].count);
}
const host = new URL(config.DATABASE_URL).host;
const contacts = await db.query.phoneNumbers.findMany();
const campaigns = await db.query.campaigns.findMany();
console.log(JSON.stringify({ observedAt:new Date().toISOString(), host, counts,
  teamVerified:contacts.filter(p=>p.isVerified===true&&p.isActive).length,
  hygieneVerified:contacts.filter(p=>p.isHygieneVerified===true).length,
  campaigns:campaigns.map(c=>({id:c.id,name:c.name,status:c.status})),
},null,2));
process.exit(0);
