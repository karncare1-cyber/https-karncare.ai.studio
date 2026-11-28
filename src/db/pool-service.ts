import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres';
import { Pool, type PoolConfig } from 'pg';
import * as schema from './schema.ts';

declare global {
  var _postgresPool: Pool | undefined;
  var _karncareDb: NodePgDatabase<typeof schema> | undefined;
}

export interface PoolMetrics {
  maxConnections: number;
  totalCount: number;
  idleCount: number;
  waitingCount: number;
  initialized: boolean;
}

export type DbTransaction = Parameters<Parameters<NodePgDatabase<typeof schema>['transaction']>[0]>[0];

function buildPoolConfig(): PoolConfig {
  const parsedMax = Number(process.env.SQL_POOL_MAX);
  const max = Number.isFinite(parsedMax) ? Math.min(50, Math.max(5, parsedMax)) : 20;

  return {
    host: process.env.SQL_HOST,
    user: process.env.SQL_USER,
    password: process.env.SQL_PASSWORD,
    database: process.env.SQL_DB_NAME,
    max,
    min: 0,
    idleTimeoutMillis: 10000,
    connectionTimeoutMillis: 20000,
    keepAlive: true,
    keepAliveInitialDelayMillis: 5000,
    maxUses: 7500,
    statement_timeout: 15000,
    query_timeout: 15000,
    allowExitOnIdle: false,
    application_name: 'karncare-api',
  };
}

function isTransientConnectionError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const anyErr = err as { message?: string; code?: string; cause?: unknown };
  const msg = String(anyErr.message || '').toLowerCase();
  const code = String(anyErr.code || '').toUpperCase();

  if (
    code === '57P01' || // admin_shutdown
    code === '57P02' || // crash_shutdown
    code === '57P03' || // cannot_connect_now
    code === '08003' || // connection_does_not_exist
    code === '08006' || // connection_failure
    code === 'ECONNRESET' ||
    code === 'EPIPE' ||
    code === 'ETIMEDOUT' ||
    code === 'ENOTFOUND'
  ) {
    return true;
  }

  if (
    msg.includes('connection terminated unexpectedly') ||
    msg.includes('terminating connection due to administrator command') ||
    msg.includes('econnreset') ||
    msg.includes('epipe') ||
    msg.includes('etimedout') ||
    msg.includes('socket hang up') ||
    msg.includes('connection ended')
  ) {
    return true;
  }

  return anyErr.cause ? isTransientConnectionError(anyErr.cause) : false;
}

function createConfiguredPool(): Pool {
  const pool = new Pool(buildPoolConfig());
  pool.on('error', (err) => {
    // Cloud SQL scale-to-zero / proxy idle sweeps can sever idle backend sockets;
    // pg.Pool automatically evicts the dead client and opens a fresh one on next checkout.
    if (isTransientConnectionError(err)) {
      return;
    }
    const summary = err instanceof Error ? err.message : String(err);
    console.warn(`[SQL Pool] Idle client recycled after error: ${summary}`);
  });
  return pool;
}

class DatabasePoolService {
  private readonly maxConnections: number;
  private isShuttingDown = false;

  constructor() {
    const config = buildPoolConfig();
    this.maxConnections = config.max ?? 20;

    if (!global._postgresPool) {
      global._postgresPool = createConfiguredPool();
    }

    if (!global._karncareDb) {
      global._karncareDb = drizzle(global._postgresPool, { schema });
    }
  }

  get pool(): Pool {
    if (!global._postgresPool) {
      global._postgresPool = createConfiguredPool();
    }
    return global._postgresPool;
  }

  get db(): NodePgDatabase<typeof schema> {
    if (!global._karncareDb) {
      global._karncareDb = drizzle(this.pool, { schema });
    }
    return global._karncareDb;
  }

  async withTransaction<T>(fn: (tx: DbTransaction) => Promise<T>): Promise<T> {
    if (this.isShuttingDown) {
      throw new Error('Database service is shutting down. Please retry shortly.');
    }

    for (let attempt = 0; attempt < 2; attempt += 1) {
      try {
        return await this.db.transaction(async (tx) => fn(tx));
      } catch (error) {
        if (error instanceof Error && error.message.startsWith('APP_ERR:')) {
          throw new Error(error.message.replace('APP_ERR:', ''), { cause: error });
        }
        if (attempt === 0 && isTransientConnectionError(error)) {
          await new Promise((resolve) => setTimeout(resolve, 250));
          continue;
        }
        const detail = error instanceof Error ? error.message : String(error);
        console.error(`Database transaction failed: ${detail}`);
        throw new Error('Transaction failed safely and was rolled back.', { cause: error });
      }
    }

    throw new Error('Transaction failed safely and was rolled back.');
  }

  getMetrics(): PoolMetrics {
    const p = global._postgresPool;
    return {
      maxConnections: this.maxConnections,
      totalCount: p ? p.totalCount : 0,
      idleCount: p ? p.idleCount : 0,
      waitingCount: p ? p.waitingCount : 0,
      initialized: Boolean(p),
    };
  }

  async shutdown(): Promise<void> {
    if (this.isShuttingDown || !global._postgresPool) return;
    this.isShuttingDown = true;
    try {
      await global._postgresPool.end();
      global._postgresPool = undefined;
      global._karncareDb = undefined;
    } catch (err) {
      const detail = err instanceof Error ? err.message : String(err);
      console.warn(`Error draining SQL connection pool: ${detail}`);
    }
  }
}

export const poolService = new DatabasePoolService();
export const db = poolService.db;
export const withTransaction = <T>(fn: (tx: DbTransaction) => Promise<T>) =>
  poolService.withTransaction(fn);
export const getPoolMetrics = () => poolService.getMetrics();
export const shutdownPool = () => poolService.shutdown();
