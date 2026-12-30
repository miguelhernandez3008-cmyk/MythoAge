import { Pool } from 'pg';
import { createClient } from 'redis';
import { env } from './env.js';

function isLocalUrl(url: string): boolean {
  return url.includes('localhost') || url.includes('127.0.0.1');
}

const usePgSsl =
  env.databaseUrl.includes('sslmode=require') ||
  env.databaseUrl.includes('sslmode=verify-full') ||
  (env.nodeEnv === 'production' && !isLocalUrl(env.databaseUrl));

export const pgPool = new Pool({
  connectionString: env.databaseUrl,
  connectionTimeoutMillis: isLocalUrl(env.databaseUrl) ? 2000 : 10_000,
  ...(usePgSsl ? { ssl: { rejectUnauthorized: false } } : {})
});

const useRedisTls = env.redisUrl.startsWith('rediss://');
const isRedisConfigured = Boolean(process.env.REDIS_URL) || env.nodeEnv !== 'production';

export const redisClient = createClient({
  url: env.redisUrl,
  socket: {
    connectTimeout: isLocalUrl(env.redisUrl) ? 1500 : 4000,
    ...(useRedisTls ? { tls: true } : {}),
    reconnectStrategy:
      env.nodeEnv === 'production' && isRedisConfigured
        ? (retries: number) => (retries >= 2 ? false : Math.min((retries + 1) * 200, 1000))
        : false
  }
});

redisClient.on('error', () => {
  // Evita crash no controlado cuando Redis no está levantado localmente o reconecta
});

export interface InfraHealth {
  postgres: 'up' | 'down';
  redis: 'up' | 'down' | 'not_configured';
}

export async function checkInfraHealth(): Promise<InfraHealth> {
  let postgres: 'up' | 'down' = 'down';
  let redis: 'up' | 'down' | 'not_configured' = isRedisConfigured ? 'down' : 'not_configured';

  try {
    await pgPool.query('SELECT 1');
    postgres = 'up';
  } catch {
    postgres = 'down';
  }

  if (isRedisConfigured) {
    try {
      if (!redisClient.isOpen) {
        await redisClient.connect();
      }
      const pong = await redisClient.ping();
      redis = pong === 'PONG' ? 'up' : 'down';
    } catch {
      redis = 'down';
    }
  }

  return { postgres, redis };
}
