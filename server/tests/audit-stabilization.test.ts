import { createHmac } from 'node:crypto';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { Server as SocketIOServer } from 'socket.io';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApp, type OlympusRuntimeServices } from '../src/app.js';
import {
  DEV_DEFAULT_ACCESS_SECRET,
  parseCorsOrigins,
  validateEnvConfig
} from '../src/config/env.js';
import { verifyJwt } from '../src/modules/auth/auth.crypto.js';
import { InMemoryPlayerRepository } from '../src/modules/auth/auth.repository.js';
import { InMemoryCoopSessionRepository } from '../src/modules/coop/coop.repository.js';
import { CoopService } from '../src/modules/coop/coop.service.js';
import { attachOlympusSocketHub } from '../src/modules/coop/coop.socket.js';
import { InMemoryFactionWarRepository } from '../src/modules/factions/factions.repository.js';
import {
  InMemorySaveSyncRepository,
  type ISaveSyncRepository
} from '../src/modules/sync/sync.repository.js';

describe('Phase 3.1 — Audit Stabilization & Security Hardening', () => {
  it('valida fail-fast de secretos JWT en producción y parsea CORS_ORIGINS', () => {
    expect(parseCorsOrigins('*')).toBe('*');
    expect(parseCorsOrigins('https://olympus.gg, https://app.olympus.gg')).toEqual([
      'https://olympus.gg',
      'https://app.olympus.gg'
    ]);

    expect(() =>
      validateEnvConfig({
        nodeEnv: 'production',
        jwtAccessSecret: DEV_DEFAULT_ACCESS_SECRET,
        jwtRefreshSecret: 'unique_prod_refresh_secret_32_characters_long!'
      })
    ).toThrow(/JWT_ACCESS_SECRET/);

    expect(() =>
      validateEnvConfig({
        nodeEnv: 'production',
        jwtAccessSecret: 'identical_secret_with_more_than_32_chars_12345',
        jwtRefreshSecret: 'identical_secret_with_more_than_32_chars_12345'
      })
    ).toThrow(/distintos/);

    expect(() =>
      validateEnvConfig({
        nodeEnv: 'production',
        jwtAccessSecret: 'prod_access_secret_with_at_least_32_characters_A',
        jwtRefreshSecret: 'prod_refresh_secret_with_at_least_32_characters_B'
      })
    ).not.toThrow();
  });

  it('rechaza JWT con cabecera alg manipulada aunque la firma HMAC sea válida', () => {
    const secret = 'unit_test_secret_32_chars_minimum_ok';
    const badHeader = Buffer.from(JSON.stringify({ alg: 'HS512', typ: 'JWT' })).toString('base64url');
    const payload = Buffer.from(
      JSON.stringify({
        sub: 'player-1',
        email: 'a@b.com',
        type: 'access',
        iat: Math.floor(Date.now() / 1000),
        exp: Math.floor(Date.now() / 1000) + 600
      })
    ).toString('base64url');
    const forgedSig = createHmac('sha256', secret).update(`${badHeader}.${payload}`).digest('base64url');

    expect(verifyJwt(`${badHeader}.${payload}.${forgedSig}`, secret)).toBeNull();
  });

  it('bloquea login y refresh tras solicitud GDPR (403) y aplica rate limiting (429)', async () => {
    const app = createApp({
      healthChecker: async () => ({ postgres: 'up', redis: 'up' }),
      playerRepository: new InMemoryPlayerRepository(),
      saveSyncRepository: new InMemorySaveSyncRepository(),
      factionWarRepository: new InMemoryFactionWarRepository(),
      authRateLimit: { windowMs: 60_000, maxRequests: 3 }
    });

    const reg = await request(app).post('/api/v1/auth/register').send({
      email: 'gdpr_user@olympus.gg',
      password: 'PasswordSeguro123',
      displayName: 'Daphne'
    });
    expect(reg.status).toBe(201);

    await request(app)
      .delete('/api/v1/auth/me')
      .set('Authorization', `Bearer ${reg.body.accessToken}`)
      .expect(202);

    // Login y Refresh quedan bloqueados con 403 tras solicitar baja GDPR
    const blockedLogin = await request(app).post('/api/v1/auth/login').send({
      email: 'gdpr_user@olympus.gg',
      password: 'PasswordSeguro123'
    });
    expect(blockedLogin.status).toBe(403);

    const blockedRefresh = await request(app)
      .post('/api/v1/auth/refresh')
      .send({ refreshToken: reg.body.refreshToken });
    expect(blockedRefresh.status).toBe(403);

    // Al superar maxRequests (3) en /login devuelve 429 + Retry-After
    await request(app).post('/api/v1/auth/login').send({ email: 'x@y.com', password: 'bad' });
    await request(app).post('/api/v1/auth/login').send({ email: 'x@y.com', password: 'bad' });
    const throttled = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: 'x@y.com', password: 'bad' });
    expect(throttled.status).toBe(429);
    expect(throttled.headers['retry-after']).toBeTruthy();
  });

  it('devuelve JSON estructurado ante errores asíncronos (500) o JSON malformado (400)', async () => {
    const failingSyncRepo: ISaveSyncRepository = {
      async getSave() {
        throw new Error('DB connection dropped');
      },
      async listSaves() {
        throw new Error('DB connection dropped');
      },
      async upsertSave() {
        throw new Error('DB connection dropped');
      },
      async getEntitlements() {
        throw new Error('DB connection dropped');
      },
      async upsertEntitlements() {
        throw new Error('DB connection dropped');
      }
    };

    const app = createApp({
      healthChecker: async () => ({ postgres: 'up', redis: 'up' }),
      playerRepository: new InMemoryPlayerRepository(),
      saveSyncRepository: failingSyncRepo,
      factionWarRepository: new InMemoryFactionWarRepository()
    });

    const malformed = await request(app)
      .post('/api/v1/auth/login')
      .set('Content-Type', 'application/json')
      .send('{"email": "broken_json"');
    expect(malformed.status).toBe(400);
    expect(malformed.body.error).toContain('JSON malformado');

    const reg = await request(app).post('/api/v1/auth/register').send({
      email: 'err_test@olympus.gg',
      password: 'PasswordSeguro123',
      displayName: 'Orfeo'
    });

    const dbErr = await request(app)
      .get('/api/v1/sync/saves')
      .set('Authorization', `Bearer ${reg.body.accessToken}`);
    expect(dbErr.status).toBe(500);
    expect(dbErr.body).toEqual({ error: 'Error interno del servidor.' });
  });

  it('purga salas cerradas por TTL, persiste coop_sessions y notifica por WS a miembros unidos vía REST', async () => {
    const sessionRepo = new InMemoryCoopSessionRepository();
    const coopService = new CoopService({
      sessionRepository: sessionRepo,
      closedLobbyTtlMs: 10
    });

    const playerRepository = new InMemoryPlayerRepository();
    const app = createApp({
      healthChecker: async () => ({ postgres: 'up', redis: 'up' }),
      playerRepository,
      saveSyncRepository: new InMemorySaveSyncRepository(),
      factionWarRepository: new InMemoryFactionWarRepository(),
      coopService
    });

    const services = app.locals.services as OlympusRuntimeServices;
    const hostReg = await request(app).post('/api/v1/auth/register').send({
      email: 'ttl_host@olympus.gg',
      password: 'PasswordSeguro123',
      displayName: 'TeseoHost'
    });
    const guestReg = await request(app).post('/api/v1/auth/register').send({
      email: 'ttl_guest@olympus.gg',
      password: 'PasswordSeguro123',
      displayName: 'PerseoGuest'
    });

    // Verificar notificación WS a Guest que se une vía HTTP REST (canal player:<id>)
    const httpServer = createServer(app);
    const io = new SocketIOServer(httpServer);
    attachOlympusSocketHub(io, {
      coopService: services.coopService,
      factionService: services.factionService,
      playerRepository: services.playerRepository
    });

    await new Promise<void>((resolve) => httpServer.listen(0, '127.0.0.1', resolve));
    const port = (httpServer.address() as AddressInfo).port;

    try {
      const created = await request(app)
        .post('/api/v1/coop/lobbies')
        .set('Authorization', `Bearer ${hostReg.body.accessToken}`)
        .send({ heroId: 'teseo', level: 10, act: 1 });
      const code = created.body.lobby.lobbyCode as string;

      // Guest abre WebSocket (queda suscrito a player:<guestId>) pero se une a la sala por HTTP REST
      const wsUpdatePromise = new Promise<string>((resolve, reject) => {
        const ws = new WebSocket(`ws://127.0.0.1:${port}/socket.io/?EIO=4&transport=websocket`);
        ws.onerror = () => reject(new Error('WS failed'));
        ws.onmessage = (ev) => {
          const text = String(ev.data);
          if (text.startsWith('0')) {
            ws.send(`40${JSON.stringify({ token: guestReg.body.accessToken })}`);
          } else if (text.startsWith('42') && text.includes('olympus:connected')) {
            request(app)
              .post(`/api/v1/coop/lobbies/${code}/join`)
              .set('Authorization', `Bearer ${guestReg.body.accessToken}`)
              .send({ heroId: 'perseo', level: 11 })
              .then(() => undefined, reject);
          } else if (text.startsWith('42') && text.includes('coop:lobby:updated')) {
            ws.close();
            resolve(text);
          }
        };
      });

      const wsPayload = await wsUpdatePromise;
      expect(wsPayload).toContain(code);
      expect(sessionRepo.snapshots.get(code)?.members).toHaveLength(2);

      // Al cerrar el WebSocket de Guest, el hook disconnect lo retira automáticamente;
      // al salir Host, la sala pasa a 'closed' y queda lista para purga por TTL
      await new Promise((r) => setTimeout(r, 25));
      const closedRes = await request(app)
        .post(`/api/v1/coop/lobbies/${code}/leave`)
        .set('Authorization', `Bearer ${hostReg.body.accessToken}`)
        .expect(200);
      expect(closedRes.body.lobby.status).toBe('closed');

      expect(coopService.getTrackedLobbyCount()).toBe(1);
      const pruned = coopService.pruneExpiredClosedLobbies(Date.now() + 50);
      expect(pruned).toBe(1);
      expect(coopService.getTrackedLobbyCount()).toBe(0);
    } finally {
      await new Promise<void>((resolve) => io.close(() => resolve()));
    }
  });
});
