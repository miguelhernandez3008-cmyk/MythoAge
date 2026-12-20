import dotenv from 'dotenv';
import { resolve } from 'node:path';

dotenv.config({ path: resolve(import.meta.dirname, '../../../.env') });

export const env = {
  nodeEnv: process.env.NODE_ENV ?? 'development',
  port: Number(process.env.PORT ?? 3000),
  databaseUrl:
    process.env.DATABASE_URL ??
    'postgresql://olympus:olympus_dev_pass@localhost:5432/olympus_reborn',
  redisUrl: process.env.REDIS_URL ?? 'redis://localhost:6379',
  jwtAccessSecret:
    process.env.JWT_ACCESS_SECRET ?? 'dev_change_me_access_secret_32_chars_min',
  jwtRefreshSecret:
    process.env.JWT_REFRESH_SECRET ?? 'dev_change_me_refresh_secret_32_chars_min'
};
