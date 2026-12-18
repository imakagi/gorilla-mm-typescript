import mysql from 'mysql2/promise';
import type { Pool, PoolConnection, ResultSetHeader } from 'mysql2/promise';
import { env, requiredEnv } from './env';

export type Row = Record<string, any>;
export type Db = Pool | PoolConnection;

let _pool: Pool | null = null;

// Lazy: no connection (and no env validation) until first query.
export function getPool(): Pool {
  if (_pool) return _pool;
  const hostPort = env('GORILLA_DB_HOST', 'localhost');
  const portMatch = hostPort.match(/^(.+):(\d+)$/);
  _pool = mysql.createPool({
    host: portMatch ? portMatch[1] : hostPort,
    port: portMatch ? Number(portMatch[2]) : 3306,
    database: env('GORILLA_DB_NAME', 'gorilla_mm'),
    user: env('GORILLA_DB_USER', 'root'),
    password: requiredEnv('GORILLA_DB_PASS'),
    charset: 'utf8mb4',
    timezone: 'Z',
    // DATETIME stays 'YYYY-MM-DD HH:MM:SS' exactly like PDO — canonicalTerms depends on it.
    dateStrings: true,
    waitForConnections: true,
    connectionLimit: 10,
    queueLimit: 0,
  });
  return _pool;
}

export const pool = new Proxy({} as Pool, {
  get(_t, prop) {
    const p = getPool() as any;
    const v = p[prop];
    return typeof v === 'function' ? v.bind(p) : v;
  },
});

function clean(params: unknown[]): unknown[] {
  return params.map((p) => (p === undefined ? null : p));
}

export async function query<T = Row>(sql: string, params: unknown[] = [], conn?: Db): Promise<T[]> {
  const [rows] = await (conn ?? getPool()).query(sql, clean(params) as any);
  return rows as T[];
}

export async function queryOne<T = Row>(sql: string, params: unknown[] = [], conn?: Db): Promise<T | null> {
  const rows = await query<T>(sql, params, conn);
  return rows[0] ?? null;
}

export async function execute(sql: string, params: unknown[] = [], conn?: Db): Promise<ResultSetHeader> {
  const [res] = await (conn ?? getPool()).query(sql, clean(params) as any);
  return res as ResultSetHeader;
}

export async function withTransaction<T>(fn: (conn: PoolConnection) => Promise<T>): Promise<T> {
  const conn = await getPool().getConnection();
  try {
    await conn.beginTransaction();
    const out = await fn(conn);
    await conn.commit();
    return out;
  } catch (e) {
    try { await conn.rollback(); } catch { /* already rolled back */ }
    throw e;
  } finally {
    conn.release();
  }
}

export async function closePool(): Promise<void> {
  if (_pool) {
    const p = _pool;
    _pool = null;
    await p.end();
  }
}
