import { drizzle } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';
import * as schema from './schema.ts';

declare global {
  var _postgresPool: Pool | undefined;
}

export function isCloudSqlConfigured(): boolean {
  return Boolean(
    process.env.SQL_HOST &&
      process.env.SQL_USER &&
      process.env.SQL_PASSWORD &&
      process.env.SQL_DB_NAME,
  );
}

/**
 * Lazy PostgreSQL connection pool using the Object Method (no connection strings,
 * no eager startup probes, no reconnect loops).
 */
export const createPool = (): Pool => {
  if (!global._postgresPool) {
    const rawPort = process.env.SQL_PORT?.trim() || process.env.PGPORT?.trim();
    const parsedPort = rawPort ? Number(rawPort) : undefined;
    global._postgresPool = new Pool({
      host: process.env.SQL_HOST,
      ...(parsedPort && Number.isInteger(parsedPort) && parsedPort > 0 ? { port: parsedPort } : {}),
      user: process.env.SQL_USER,
      password: process.env.SQL_PASSWORD,
      database: process.env.SQL_DB_NAME,
      max: 10,
      connectionTimeoutMillis: 15000,
    });

    global._postgresPool.on('error', (err) => {
      console.error('Unexpected error on idle SQL pool client:', err);
    });
  }
  return global._postgresPool;
};

const pool = createPool();

export const db = drizzle(pool, { schema });
