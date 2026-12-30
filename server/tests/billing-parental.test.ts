import { createHmac } from 'node:crypto';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { env } from '../src/config/env.js';
import { InMemoryPlayerRepository } from '../src/modules/auth/auth.repository.js';
import { InMemoryBillingRepository } from '../src/modules/billing/billing.repository.js';
import { signStorePayload } from '../src/modules/billing/billing.validators.js';
import { InMemorySaveSyncRepository } from '../src/modules/sync/sync.repository.js';

function createTestApp() {
  const playerRepository = new InMemoryPlayerRepository();
  const saveSyncRepository = new InMemorySaveSyncRepository();
  const billingRepository = new InMemoryBillingRepository();
  const app = createApp({
    playerRepository,
    saveSyncRepository,
    billingRepository,
    authRateLimit: { windowMs: 60_000, maxRequests: 100 }
  });
  return { app, billingRepository, saveSyncRepository };
}

async function registerPlayer(
  app: ReturnType<typeof createApp>,
  email: string,
  displayName: string
): Promise<{ accessToken: string; playerId: string }> {
  const res = await request(app).post('/api/v1/auth/register').send({
    email,
    password: 'StrongPassword123!',
    displayName,
    locale: 'es'
  });
  expect(res.status).toBe(201);
  return { accessToken: res.body.accessToken, playerId: res.body.player.id };
}

function buildGooglePlayReceipt(orderId: string, storeSku: string, purchaseToken: string) {
  const packageName = env.googlePlayPackageName;
  const purchaseState = 0;
  const signature = signStorePayload(
    env.googlePlayWebhookSecret,
    `google_play:${packageName}:${storeSku}:${orderId}:${purchaseToken}:${purchaseState}`
  );
  return {
    packageName,
    productId: storeSku,
    purchaseToken,
    orderId,
    purchaseState,
    acknowledged: true,
    signature
  };
}

function buildAppleStoreKit2Jws(transactionId: string, storeSku: string, revoked = false) {
  const header = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url');
  const payloadObj: Record<string, unknown> = {
    bundleId: env.appleBundleId,
    transactionId,
    originalTransactionId: transactionId,
    productId: storeSku,
    environment: 'Sandbox'
  };
  if (revoked) payloadObj.revocationDate = Date.now();
  const payload = Buffer.from(JSON.stringify(payloadObj)).toString('base64url');
  const sig = createHmac('sha256', env.appleStoreKitSecret)
    .update(`${header}.${payload}`)
    .digest('base64url');
  return { signedTransactionInfo: `${header}.${payload}.${sig}` };
}

function buildSteamReceipt(orderId: string, itemSku: string, steamId = '76561198012345678') {
  const appId = env.steamAppId;
  const status = 'Succeeded';
  const signature = signStorePayload(
    env.steamWebApiKey,
    `steam:${appId}:${steamId}:${orderId}:${itemSku}:${status}`
  );
  return {
    appId,
    steamId,
    orderId,
    itemSku,
    status,
    sandbox: true,
    signature
  };
}

describe('Phase 4 — Unified Monetization (IAP) & Parental Controls', () => {
  it('sirve catálogo IAP, valida recibo Google Play Billing v6 y acredita automáticamente en player_entitlements', async () => {
    const { app } = createTestApp();
    const player = await registerPlayer(app, 'heracles.iap@olympus.test', 'Heracles');

    const catalogRes = await request(app).get('/api/v1/billing/products');
    expect(catalogRes.status).toBe(200);
    expect(catalogRes.body.products.length).toBeGreaterThanOrEqual(4);

    const storeCatalogRes = await request(app).get('/api/v1/catalog/store');
    expect(storeCatalogRes.status).toBe(200);
    expect(storeCatalogRes.body.catalogVersion).toBe(catalogRes.body.catalogVersion);

    const orderId = 'GPA.3341-9981-2210-10001';
    const verifyRes = await request(app)
      .post('/api/v1/billing/verify')
      .set('Authorization', `Bearer ${player.accessToken}`)
      .send({
        store: 'google_play',
        productId: 'dlc_act4_tartarus_descent',
        externalTransactionId: orderId,
        receiptPayload: buildGooglePlayReceipt(
          orderId,
          'com.mythoage.olympus.dlc.act4_tartarus',
          'gp_tok_abcdef1234567890'
        )
      });

    expect(verifyRes.status).toBe(201);
    expect(verifyRes.body.idempotentReplay).toBe(false);
    expect(verifyRes.body.transaction.status).toBe('verified');
    expect(verifyRes.body.transaction.amountCents).toBe(999);
    expect(verifyRes.body.entitlements.unlockedDlcs).toContain('dlc_act4_tartarus');
    expect(verifyRes.body.entitlements.achievements).toContain('ach_founder_tartarus');

    // Comprobar que el entitlement ya es visible vía Offline-First Sync
    const pullRes = await request(app)
      .get('/api/v1/sync/saves')
      .set('Authorization', `Bearer ${player.accessToken}`);
    expect(pullRes.status).toBe(200);
    expect(pullRes.body.entitlements.unlockedDlcs).toContain('dlc_act4_tartarus');
    expect(pullRes.body.entitlements.achievements).toContain('ach_founder_tartarus');
  });

  it('valida Apple StoreKit 2 JWS con idempotencia para el mismo jugador y bloquea robo de recibo (409)', async () => {
    const { app } = createTestApp();
    const playerA = await registerPlayer(app, 'aquiles.ios@olympus.test', 'Aquiles');
    const playerB = await registerPlayer(app, 'odiseo.ios@olympus.test', 'Odiseo');

    const txId = '2000000512345678';
    const receipt = buildAppleStoreKit2Jws(txId, 'com.mythoage.olympus.pass.season01');

    const first = await request(app)
      .post('/api/v1/billing/verify')
      .set('Authorization', `Bearer ${playerA.accessToken}`)
      .send({
        store: 'apple_storekit',
        productId: 'pass_season_01_wrath',
        externalTransactionId: txId,
        receiptPayload: receipt
      });
    expect(first.status).toBe(201);
    expect(first.body.entitlements.unlockedDlcs).toContain('season_01_premium_track');

    // Replay idempotente del mismo jugador devuelve 200 sin duplicar gasto ni entitlements
    const replay = await request(app)
      .post('/api/v1/billing/verify')
      .set('Authorization', `Bearer ${playerA.accessToken}`)
      .send({
        store: 'apple_storekit',
        productId: 'pass_season_01_wrath',
        externalTransactionId: txId,
        receiptPayload: receipt
      });
    expect(replay.status).toBe(200);
    expect(replay.body.idempotentReplay).toBe(true);
    expect(replay.body.parentalStatus.currentMonthSpendCents).toBe(799);

    // Otro jugador intentando reclamar el mismo recibo es rechazado con 409
    const stolen = await request(app)
      .post('/api/v1/billing/verify')
      .set('Authorization', `Bearer ${playerB.accessToken}`)
      .send({
        store: 'apple_storekit',
        productId: 'pass_season_01_wrath',
        externalTransactionId: txId,
        receiptPayload: receipt
      });
    expect(stolen.status).toBe(409);
    expect(stolen.body.code).toBe('RECEIPT_ALREADY_CLAIMED');
  });

  it('valida recibo Steam y registra auditoría cuando una firma de tienda es rechazada (422)', async () => {
    const { app } = createTestApp();
    const player = await registerPlayer(app, 'perseo.steam@olympus.test', 'Perseo');

    const validOrderId = 'STEAM-ORD-90001';
    const okRes = await request(app)
      .post('/api/v1/billing/verify')
      .set('Authorization', `Bearer ${player.accessToken}`)
      .send({
        store: 'steam',
        productId: 'dlc_heroes_olympian_pack',
        externalTransactionId: validOrderId,
        receiptPayload: buildSteamReceipt(validOrderId, 'steam_dlc_301002')
      });
    expect(okRes.status).toBe(201);
    expect(okRes.body.entitlements.unlockedDlcs).toContain('dlc_cosmetics_olympian_armor');

    // Recibo con firma manipulada debe fallar con 422 y quedar en historial como rejected
    const badOrderId = 'STEAM-ORD-90002-FAKE';
    const badReceipt = {
      ...buildSteamReceipt(badOrderId, 'steam_cur_303001'),
      signature: '0000000000000000000000000000000000000000000000000000000000000000'
    };
    const failRes = await request(app)
      .post('/api/v1/billing/verify')
      .set('Authorization', `Bearer ${player.accessToken}`)
      .send({
        store: 'steam',
        productId: 'drachma_pouch_small',
        externalTransactionId: badOrderId,
        receiptPayload: badReceipt
      });
    expect(failRes.status).toBe(422);
    expect(failRes.body.code).toBe('RECEIPT_VERIFICATION_FAILED');

    const historyRes = await request(app)
      .get('/api/v1/billing/transactions')
      .set('Authorization', `Bearer ${player.accessToken}`);
    expect(historyRes.status).toBe(200);
    expect(historyRes.body.transactions).toHaveLength(2);
    expect(historyRes.body.transactions.some((t: { status: string }) => t.status === 'rejected')).toBe(true);
  });

  it('aplica Control Parental: exige PIN válido, respeta límite mensual de gasto y protege cambios de configuración', async () => {
    const { app } = createTestApp();
    const player = await registerPlayer(app, 'teseo.parental@olympus.test', 'Teseo');

    // 1. Configurar PIN parental "4829" y límite mensual de $6.00 (600 centavos)
    const configRes = await request(app)
      .put('/api/v1/billing/parental')
      .set('Authorization', `Bearer ${player.accessToken}`)
      .send({
        newPin: '4829',
        monthlySpendLimitCents: 600
      });
    expect(configRes.status).toBe(200);
    expect(configRes.body.hasParentalPin).toBe(true);
    expect(configRes.body.monthlySpendLimitCents).toBe(600);
    expect(configRes.body.remainingMonthCents).toBe(600);

    // 2. Verificación pre-flight de PIN
    const pinBad = await request(app)
      .post('/api/v1/billing/parental/verify-pin')
      .set('Authorization', `Bearer ${player.accessToken}`)
      .send({ pin: '0000' });
    expect(pinBad.status).toBe(403);
    expect(pinBad.body.valid).toBe(false);

    const pinOk = await request(app)
      .post('/api/v1/billing/parental/verify-pin')
      .set('Authorization', `Bearer ${player.accessToken}`)
      .send({ pin: '4829' });
    expect(pinOk.status).toBe(200);
    expect(pinOk.body.valid).toBe(true);

    // 3. Intentar comprar sin PIN -> 403 PARENTAL_PIN_REQUIRED
    const order1 = 'GPA.PARENTAL-001';
    const noPinRes = await request(app)
      .post('/api/v1/billing/verify')
      .set('Authorization', `Bearer ${player.accessToken}`)
      .send({
        store: 'google_play',
        productId: 'dlc_heroes_olympian_pack',
        externalTransactionId: order1,
        receiptPayload: buildGooglePlayReceipt(
          order1,
          'com.mythoage.olympus.pack.olympian_armor',
          'gp_tok_parental_0001'
        )
      });
    expect(noPinRes.status).toBe(403);
    expect(noPinRes.body.code).toBe('PARENTAL_PIN_REQUIRED');

    // 4. Comprar pack de $4.99 (499 centavos) con PIN correcto -> 201, quedan 101 centavos
    const okBuyRes = await request(app)
      .post('/api/v1/billing/verify')
      .set('Authorization', `Bearer ${player.accessToken}`)
      .send({
        store: 'google_play',
        productId: 'dlc_heroes_olympian_pack',
        externalTransactionId: order1,
        parentalPin: '4829',
        receiptPayload: buildGooglePlayReceipt(
          order1,
          'com.mythoage.olympus.pack.olympian_armor',
          'gp_tok_parental_0001'
        )
      });
    expect(okBuyRes.status).toBe(201);
    expect(okBuyRes.body.parentalStatus.currentMonthSpendCents).toBe(499);
    expect(okBuyRes.body.parentalStatus.remainingMonthCents).toBe(101);

    // 5. Intentar comprar bolsa de $1.99 (199 centavos) -> supera límite mensual (499 + 199 > 600) -> 403
    const order2 = 'GPA.PARENTAL-002';
    const overLimitRes = await request(app)
      .post('/api/v1/billing/verify')
      .set('Authorization', `Bearer ${player.accessToken}`)
      .send({
        store: 'google_play',
        productId: 'drachma_pouch_small',
        externalTransactionId: order2,
        parentalPin: '4829',
        receiptPayload: buildGooglePlayReceipt(
          order2,
          'com.mythoage.olympus.drachma.500',
          'gp_tok_parental_0002'
        )
      });
    expect(overLimitRes.status).toBe(403);
    expect(overLimitRes.body.code).toBe('MONTHLY_SPEND_LIMIT_EXCEEDED');
    expect(overLimitRes.body.details.remainingMonthCents).toBe(101);

    // 6. Intentar quitar límite sin currentPin -> 403; con currentPin -> 200
    const tamperRes = await request(app)
      .put('/api/v1/billing/parental')
      .set('Authorization', `Bearer ${player.accessToken}`)
      .send({ monthlySpendLimitCents: null });
    expect(tamperRes.status).toBe(403);

    const raiseRes = await request(app)
      .put('/api/v1/billing/parental')
      .set('Authorization', `Bearer ${player.accessToken}`)
      .send({ currentPin: '4829', monthlySpendLimitCents: 2000 });
    expect(raiseRes.status).toBe(200);
    expect(raiseRes.body.monthlySpendLimitCents).toBe(2000);
    expect(raiseRes.body.remainingMonthCents).toBe(1501);
  });
});
