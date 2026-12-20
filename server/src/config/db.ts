import { Pool } from 'pg';
import { createClient } from 'redis';
import { env } from './env.js';

export const pgPool = new Pool({
  connectionString: env.databaseUrl,
  connectionTimeoutMillis: 2000
});

export const redisClient = createClient({
  url: env.redisUrl,
  socket: {
    connectTimeout: 2000,
    reconnectStrategy: false
  }
});

redisClient.on('error', () => {
  // Evita crash no controlado cuando Redis no está levantado localmente
});

export interface InfraHealth {
  postgres: 'up' | 'down';
  redis: 'up' | 'down';
}

export async function checkInfraHealth(): Promise<InfraHealth> {
  let postgres: 'up' | 'down' = 'down';
  let redis: 'up' | 'down' = 'down';

  try {
    await pgPool.query('SELECT 1');
    postgres = 'up';
  } catch {
    postgres = 'down';
  }

  try {
    if (!redisClient.isOpen) {
      await redisClient.connect();
    }
    const pong = await redisClient.ping();
    redis = pong === 'PONG' ? 'up' : 'down';
  } catch {
    redis = 'down';
  }

  return { postgres, redis };
}
