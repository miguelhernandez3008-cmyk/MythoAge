import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { InMemoryPlayerRepository } from '../src/modules/auth/auth.repository.js';
import { createDefaultGodReputation } from '../src/modules/moiras/moiras.engine.js';
import { InMemorySaveSyncRepository } from '../src/modules/sync/sync.repository.js';

function buildSavePayload(overrides: Record<string, unknown> = {}) {
  return {
    schemaVersion: '1.0.0',
    baseRevision: 0,
    deviceId: 'pixel-6-android',
    platform: 'android',
    hero: {
      heroId: 'aquiles',
      level: 5,
      xp: 1200,
      act: 1,
      stats: { ATK: 22, DEF: 15, AGI: 20, INT: 10, DIV: 12 },
      unlockedSkills: ['lanza_mirmidona_1']
    },
    moirasState: {
      currentNodeId: 'node_athena_blessing',
      flags: ['swore_wisdom_oath'],
      lockedRoutes: ['route_blood_of_ares'],
      deadAllies: [],
      godReputation: { ...createDefaultGodReputation(), atenea: 65, ares: 40 },
      decisionHistory: [{ nodeId: 'node_altar_arrival', optionId: 'opt_oath_athena', sequence: 1 }]
    },
    inventory: {
      maxSlots: 60,
      items: [{ itemId: 'spear_bronze', rarity: 'raro', quantity: 1, equipped: true }]
    },
    entitlements: {
      unlockedDlcs: ['dlc_troy_skin'],
      discoveredEndings: [],
      achievements: ['first_oath']
    },
    ...overrides
  };
}

describe('Auth (JWT + GDPR) & Offline-First Sync', () => {
  function setup() {
    return createApp({
      healthChecker: async () => ({ postgres: 'up', redis: 'up' }),
      playerRepository: new InMemoryPlayerRepository(),
      saveSyncRepository: new InMemorySaveSyncRepository()
    });
  }

  it('registra, autentica, renueva JWT, consulta perfil y procesa solicitud GDPR', async () => {
    const app = setup();

    const reg = await request(app).post('/api/v1/auth/register').send({
      email: 'carlos@olympus.gg',
      password: 'PasswordSeguro123',
      displayName: 'Carlos',
      locale: 'es'
    });
    expect(reg.status).toBe(201);
    expect(reg.body.accessToken).toBeTruthy();
    expect(reg.body.refreshToken).toBeTruthy();

    // Correo duplicado rechazado con 409
    const dup = await request(app).post('/api/v1/auth/register').send({
      email: 'carlos@olympus.gg',
      password: 'PasswordSeguro123',
      displayName: 'Carlos2'
    });
    expect(dup.status).toBe(409);

    // Login con contraseña incorrecta -> 401
    const badLogin = await request(app).post('/api/v1/auth/login').send({
      email: 'carlos@olympus.gg',
      password: 'wrong'
    });
    expect(badLogin.status).toBe(401);

    // Refresh token -> nuevo accessToken
    const refreshed = await request(app)
      .post('/api/v1/auth/refresh')
      .send({ refreshToken: reg.body.refreshToken });
    expect(refreshed.status).toBe(200);
    expect(refreshed.body.accessToken).toBeTruthy();

    // Ruta protegida /me
    const me = await request(app)
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${refreshed.body.accessToken}`);
    expect(me.status).toBe(200);
    expect(me.body.player.email).toBe('carlos@olympus.gg');

    // Solicitud GDPR (< 72h)
    const del = await request(app)
      .delete('/api/v1/auth/me')
      .set('Authorization', `Bearer ${refreshed.body.accessToken}`);
    expect(del.status).toBe(202);
    expect(del.body.slaHours).toBe(72);
    expect(del.body.deletionRequestedAt).toBeTruthy();
  });

  it('sincroniza offline->online con versionado lógico, detecta 409 Conflict y hace merge aditivo de entitlements', async () => {
    const app = setup();
    const reg = await request(app).post('/api/v1/auth/register').send({
      email: 'sofia@olympus.gg',
      password: 'PasswordSeguro123',
      displayName: 'Sofia'
    });
    const token = reg.body.accessToken as string;

    // 1. Primer push desde Android (baseRevision 0 -> revision 1)
    const push1 = await request(app)
      .post('/api/v1/sync/saves/slot-1/push')
      .set('Authorization', `Bearer ${token}`)
      .send(buildSavePayload({ baseRevision: 0 }));
    expect(push1.status).toBe(200);
    expect(push1.body.save.revision).toBe(1);
    expect(push1.body.save.serverUpdatedAt).toBeTruthy();

    // 2. Cross-save desde PC (baseRevision 1 -> revision 2)
    const push2 = await request(app)
      .post('/api/v1/sync/saves/slot-1/push')
      .set('Authorization', `Bearer ${token}`)
      .send(
        buildSavePayload({
          baseRevision: 1,
          deviceId: 'pc-steam',
          platform: 'pc',
          entitlements: {
            unlockedDlcs: ['dlc_hades_cloak'],
            discoveredEndings: ['ending_athena'],
            achievements: ['act1_clear']
          }
        })
      );
    expect(push2.status).toBe(200);
    expect(push2.body.save.revision).toBe(2);
    expect(push2.body.entitlements.unlockedDlcs).toEqual(
      expect.arrayContaining(['dlc_troy_skin', 'dlc_hades_cloak'])
    );

    // 3. Dispositivo offline desactualizado intenta hacer push con baseRevision 1 -> 409 Conflict
    //    pero sus entitlements nuevos (dlc_zeus_pack) se preservan vía merge aditivo
    const conflictPush = await request(app)
      .post('/api/v1/sync/saves/slot-1/push')
      .set('Authorization', `Bearer ${token}`)
      .send(
        buildSavePayload({
          baseRevision: 1,
          deviceId: 'iphone-offline',
          platform: 'ios',
          entitlements: {
            unlockedDlcs: ['dlc_zeus_pack'],
            discoveredEndings: ['ending_ares'],
            achievements: ['offline_boss_kill']
          }
        })
      );
    expect(conflictPush.status).toBe(409);
    expect(conflictPush.body.conflict).toBe(true);
    expect(conflictPush.body.serverSave.revision).toBe(2);
    expect(conflictPush.body.mergedEntitlements.unlockedDlcs).toEqual(
      expect.arrayContaining(['dlc_troy_skin', 'dlc_hades_cloak', 'dlc_zeus_pack'])
    );
    expect(conflictPush.body.mergedEntitlements.discoveredEndings).toEqual(
      expect.arrayContaining(['ending_athena', 'ending_ares'])
    );

    // 4. Resolución explícita keep_client -> sube a revisión 3 conservando todos los entitlements
    const resolved = await request(app)
      .post('/api/v1/sync/saves/slot-1/push')
      .set('Authorization', `Bearer ${token}`)
      .send(
        buildSavePayload({
          baseRevision: 1,
          deviceId: 'iphone-offline',
          platform: 'ios',
          resolution: 'keep_client',
          entitlements: {
            unlockedDlcs: [],
            discoveredEndings: [],
            achievements: []
          }
        })
      );
    expect(resolved.status).toBe(200);
    expect(resolved.body.save.revision).toBe(3);
    expect(resolved.body.entitlements.unlockedDlcs).toHaveLength(3);
  });
});
