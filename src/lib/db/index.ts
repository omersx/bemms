import { Pool } from 'pg';
import { drizzle } from 'drizzle-orm/node-postgres';
import * as schema from './schema';
import { getLogger } from '@/lib/logger';

const log = getLogger('db');

const globalForDb = globalThis as unknown as {
  bemmsPgPool?: Pool;
};

const pool =
  globalForDb.bemmsPgPool ??
  new Pool({
    connectionString: process.env.DATABASE_URL,
    max: parseInt(process.env.DB_POOL_MAX || '20', 10),
    idleTimeoutMillis: 30000,
    connectionTimeoutMillis: parseInt(process.env.DB_CONNECTION_TIMEOUT_MS || '15000', 10),
    ...(process.env.NODE_ENV === 'production' && process.env.DB_SSL !== 'false'
      ? { ssl: { rejectUnauthorized: false } }
      : {}),
  });

if (process.env.NODE_ENV !== 'production') {
  globalForDb.bemmsPgPool = pool;
}

// Handle unexpected pool errors to prevent crashes
if (!pool.listenerCount('error')) {
  pool.on('error', (err) => {
    log.error('Unexpected database pool error', err);
  });
}

export const db = drizzle(pool, { schema });
