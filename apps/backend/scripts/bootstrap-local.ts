// Creates only explicitly named, empty local databases. Never seeds business data.
import postgres from 'postgres';
const adminUrl = process.env.POSTGRES_ADMIN_URL;
if (!adminUrl) throw new Error('Set POSTGRES_ADMIN_URL to your local PostgreSQL administration URL.');
const sql = postgres(adminUrl, { max: 1 });
try {
  for (const name of ['delinquency_local', 'delinquency_disposable_test']) {
    const existing = await sql`select datname from pg_database where datname = ${name}`;
    if (!existing.length) {
      await sql.unsafe(`CREATE DATABASE "${name}"`);
      console.log(`Created empty database ${name}`);
    } else console.log(`Preserved existing database ${name}`);
  }
} finally { await sql.end(); }
