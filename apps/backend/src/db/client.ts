import postgres from 'postgres';
import { drizzle } from 'drizzle-orm/postgres-js';
import * as schema from './schema';
import { config } from '../config';

// One configuration source prevents cwd-dependent fallback to another database.
const queryClient = postgres(config.DATABASE_URL, { max: 10, connect_timeout: 30, idle_timeout: 60 });
export const db = drizzle(queryClient, { schema });