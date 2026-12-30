import dotenv from 'dotenv';
import { resolve } from 'node:path';

// Cargar .env.local (p. ej. Neon CLI) antes que .env sin sobrescribir variables del sistema
dotenv.config({ path: resolve(import.meta.dirname, '../../../.env.local') });
dotenv.config({ path: resolve(import.meta.dirname, '../../../.env') });

export const DEV_DEFAULT_ACCESS_SECRET = 'dev_change_me_access_secret_32_chars_min';
export const DEV_DEFAULT_REFRESH_SECRET = 'dev_change_me_refresh_secret_32_chars_min';

export function parseCorsOrigins(raw: string | undefined): '*' | string[] {
  const trimmed = (raw ?? '*').trim();
  if (!trimmed || trimmed === '*') return '*';
  return trimmed
    .split(',')
    .map((o) => o.trim())
    .filter((o) => o.length > 0);
}

export interface EnvConfig {
  nodeEnv: string;
  port: number;
  databaseUrl: string;
  redisUrl: string;
  jwtAccessSecret: string;
  jwtRefreshSecret: string;
  corsOrigins: '*' | string[];
  authRateLimitWindowMs: number;
  authRateLimitMax: number;
  googlePlayPackageName: string;
  googlePlayWebhookSecret: string;
  appleBundleId: string;
  appleStoreKitSecret: string;
  steamAppId: number;
  steamWebApiKey: string;
}

export function validateEnvConfig(config: Pick<EnvConfig, 'nodeEnv' | 'jwtAccessSecret' | 'jwtRefreshSecret'>): void {
  if (config.nodeEnv !== 'production') return;

  if (
    !config.jwtAccessSecret ||
    config.jwtAccessSecret === DEV_DEFAULT_ACCESS_SECRET ||
    config.jwtAccessSecret.length < 32
  ) {
    throw new Error(
      'FATAL [Security]: JWT_ACCESS_SECRET debe definirse con al menos 32 caracteres únicos en producción.'
    );
  }

  if (
    !config.jwtRefreshSecret ||
    config.jwtRefreshSecret === DEV_DEFAULT_REFRESH_SECRET ||
    config.jwtRefreshSecret.length < 32
  ) {
    throw new Error(
      'FATAL [Security]: JWT_REFRESH_SECRET debe definirse con al menos 32 caracteres únicos en producción.'
    );
  }

  if (config.jwtAccessSecret === config.jwtRefreshSecret) {
    throw new Error(
      'FATAL [Security]: JWT_ACCESS_SECRET y JWT_REFRESH_SECRET deben ser distintos en producción.'
    );
  }
}

export const env: EnvConfig = {
  nodeEnv: process.env.NODE_ENV ?? 'development',
  port: Number(process.env.PORT ?? 3000),
  databaseUrl:
    process.env.DATABASE_URL ??
    'postgresql://olympus:olympus_dev_pass@localhost:5432/olympus_reborn',
  redisUrl: process.env.REDIS_URL ?? 'redis://localhost:6379',
  jwtAccessSecret: process.env.JWT_ACCESS_SECRET ?? DEV_DEFAULT_ACCESS_SECRET,
  jwtRefreshSecret: process.env.JWT_REFRESH_SECRET ?? DEV_DEFAULT_REFRESH_SECRET,
  corsOrigins: parseCorsOrigins(process.env.CORS_ORIGINS),
  authRateLimitWindowMs: Number(process.env.AUTH_RATE_LIMIT_WINDOW_MS ?? 60_000),
  authRateLimitMax: Number(process.env.AUTH_RATE_LIMIT_MAX ?? 20),
  googlePlayPackageName: process.env.GOOGLE_PLAY_PACKAGE_NAME ?? 'com.mythoage.olympusreborn',
  googlePlayWebhookSecret:
    process.env.GOOGLE_PLAY_WEBHOOK_SECRET ?? 'dev_google_play_receipt_secret_32_chars',
  appleBundleId: process.env.APPLE_BUNDLE_ID ?? 'com.mythoage.olympusreborn',
  appleStoreKitSecret:
    process.env.APPLE_STOREKIT_SECRET ?? 'dev_apple_storekit2_jws_secret_32_chars',
  steamAppId: Number(process.env.STEAM_APP_ID ?? 2890450),
  steamWebApiKey: process.env.STEAM_WEB_API_KEY ?? 'dev_steam_web_api_key_secret_32_chars'
};

validateEnvConfig(env);
