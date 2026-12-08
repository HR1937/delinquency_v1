import { db } from './client';
import { sql } from 'drizzle-orm';
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

// Existing databases must have the baseline schema. This runner never seeds or reconciles business data.
async function migrate() {
  const folder = fileURLToPath(new URL('./migrations/', import.meta.url));
  await db.transaction(async tx => {
    await tx.execute(sql`SELECT pg_advisory_xact_lock(73492118)`);
    await tx.execute(sql`CREATE TABLE IF NOT EXISTS operations_schema_migrations (name text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())`);
    for (const name of readdirSync(folder).filter(f => f.endsWith('.sql')).sort()) {
      const existing = await tx.execute(sql`SELECT name FROM operations_schema_migrations WHERE name = ${name}`);
      if (existing.length) continue;
      await tx.execute(sql.raw(readFileSync(new URL(`./migrations/${name}`, import.meta.url), 'utf8')));
      await tx.execute(sql`INSERT INTO operations_schema_migrations (name) VALUES (${name})`);
      console.log(`Applied ${name}`);
    }
  });
}
migrate().then(() => process.exit(0)).catch(error => { console.error(error.message); process.exit(1); });
