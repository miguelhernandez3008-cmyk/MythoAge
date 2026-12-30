import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { pgPool, redisClient } from '../src/config/db.js';
import { env } from '../src/config/env.js';
import { runMigrations } from '../src/db/migrate.js';
import { PostgresGdprPurgeStore, runGdprPurge } from '../src/modules/auth/gdpr-purge.job.js';
import { signStorePayload } from '../src/modules/billing/billing.validators.js';

const shouldRunIntegration = process.env.RUN_INTEGRATION_TESTS === 'true';

describe.skipIf(!shouldRunIntegration)('Integration — PostgreSQL 16 + Redis 7 Real Infra', () => {
  beforeAll(async () => {
    const first = await runMigrations(pgPool);
    const second = await runMigrations(pgPool);
    // La segunda ejecución debe ser 100% idempotente
    expect(second.applied).toHaveLength(0);
    expect(first.applied.length + first.skipped.length).toBeGreaterThanOrEqual(3);
  });

  afterAll(async () => {
    if (redisClient.isOpen) {
      await redisClient.quit();
    }
    await pgPool.end();
  });

  it('verifica /health real, persistencia auth + billing en PostgreSQL y purga GDPR en cascada', async () => {
    const app = createApp();

    const health = await request(app).get('/health');
    expect(health.status).toBe(200);
    expect(health.body.dependencies).toEqual({ postgres: 'up', redis: 'up' });

    const email = `integration.${Date.now()}@olympus.test`;
    const reg = await request(app).post('/api/v1/auth/register').send({
      email,
      password: 'IntegrationPassword123!',
      displayName: 'IntegrationHero',
      locale: 'es'
    });
    expect(reg.status).toBe(201);
    const token = reg.body.accessToken as string;
    const playerId = reg.body.player.id as string;

    // Verificar compra real contra PostgreSQL
    const orderId = `GPA.INT.${Date.now()}`;
    const storeSku = 'com.mythoage.olympus.dlc.act4_tartarus';
    const purchaseToken = 'gp_integration_token_123456789';
    const signature = signStorePayload(
      env.googlePlayWebhookSecret,
      `google_play:${env.googlePlayPackageName}:${storeSku}:${orderId}:${purchaseToken}:0`
    );

    const buy = await request(app)
      .post('/api/v1/billing/verify')
      .set('Authorization', `Bearer ${token}`)
      .send({
        store: 'google_play',
        productId: 'dlc_act4_tartarus_descent',
        externalTransactionId: orderId,
        receiptPayload: {
          packageName: env.googlePlayPackageName,
          productId: storeSku,
          purchaseToken,
          orderId,
          purchaseState: 0,
          signature
        }
      });
    expect(buy.status).toBe(201);

    // Solicitar eliminación GDPR y ejecutar purga con retención = 0 días
    const gdprReq = await request(app)
      .post('/api/v1/auth/gdpr/delete-request')
      .set('Authorization', `Bearer ${token}`);
    expect(gdprReq.status).toBe(202);

    const purgeRes = await runGdprPurge(
      new PostgresGdprPurgeStore(pgPool),
      0,
      new Date(Date.now() + 5_000)
    );
    expect(purgeRes.purgedPlayerIds).toContain(playerId);

    const checkRow = await pgPool.query('SELECT id FROM players WHERE id = $1', [playerId]);
    expect(checkRow.rowCount).toBe(0);
  });
});
