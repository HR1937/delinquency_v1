import {db} from '../src/db/client';
import {sql} from 'drizzle-orm';
const rows=await db.execute(sql`SELECT is_seeded,batch_id IS NOT NULL AS has_batch,scenario_type,count(*)::int AS records FROM loans GROUP BY is_seeded,batch_id IS NOT NULL,scenario_type ORDER BY is_seeded,scenario_type`);
const batches=await db.execute(sql`SELECT scenario_types,count(*)::int AS batches FROM qa_scenario_batches GROUP BY scenario_types`);
console.log(JSON.stringify({loans:Array.from(rows),batches:Array.from(batches)},null,2));process.exit(0);
