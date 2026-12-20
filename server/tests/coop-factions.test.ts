import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { Server as SocketIOServer } from 'socket.io';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApp, type OlympusRuntimeServices } from '../src/app.js';
import { InMemoryPlayerRepository } from '../src/modules/auth/auth.repository.js';
import { attachOlympusSocketHub } from '../src/modules/coop/coop.socket.js';
import { InMemoryFactionWarRepository } from '../src/modules/factions/factions.repository.js';
import { InMemorySaveSyncRepository } from '../src/modules/sync/sync.repository.js';

function setupTestApp() {
  const playerRepository = new InMemoryPlayerRepository();
  const factionWarRepository = new InMemoryFactionWarRepository();
  const app = createApp({
    healthChecker: async () => ({ postgres: 'up', redis: 'up' }),
    playerRepository,
    saveSyncRepository: new InMemorySaveSyncRepository(),
    factionWarRepository
  });
  return { app, services: app.locals.services as OlympusRuntimeServices };
}

async function registerTestPlayer(
  app: ReturnType<typeof createApp>,
  email: string,
  displayName: string
): Promise<string> {
  const res = await request(app).post('/api/v1/auth/register').send({
    email,
    password: 'PasswordSeguro123',
    displayName,
    locale: 'es'
  });
  expect(res.status).toBe(201);
  return res.body.accessToken as string;
}

describe('Phase 3 — 2P Co-op Lobbies, Matchmaking, NGO Handover & Faction War', () => {
  it('gestiona Guerra de Facciones Olímpicas: juramento, bonos co-op/patrón, bloqueo de traición y tabla global', async () => {
    const { app } = setupTestApp();
    const tokenAthena = await registerTestPlayer(app, 'elena@olympus.gg', 'Elena');
    const tokenAres = await registerTestPlayer(app, 'kratos_mortal@olympus.gg', 'Nikos');

    // Contribuir sin juramento previo -> 422
    const unpledged = await request(app)
      .post('/api/v1/factions/contribute')
      .set('Authorization', `Bearer ${tokenAthena}`)
      .send({ sourceType: 'boss_kill', basePoints: 100 });
    expect(unpledged.status).toBe(422);

    // Juramento inicial y cambio permitido antes de aportar puntos
    await request(app)
      .post('/api/v1/factions/pledge')
      .set('Authorization', `Bearer ${tokenAthena}`)
      .send({ godId: 'hermes' })
      .expect(200);

    const pledgeAthena = await request(app)
      .post('/api/v1/factions/pledge')
      .set('Authorization', `Bearer ${tokenAthena}`)
      .send({ godId: 'atenea' });
    expect(pledgeAthena.status).toBe(200);
    expect(pledgeAthena.body.pledge.godId).toBe('atenea');

    // Contribución en sesión co-op (1.25x) + sinergia con dios patrón (1.15x): round(200 * 1.25 * 1.15) = 288
    const contrib1 = await request(app)
      .post('/api/v1/factions/contribute')
      .set('Authorization', `Bearer ${tokenAthena}`)
      .send({
        sourceType: 'coop_victory',
        basePoints: 200,
        isCoopSession: true,
        patronMatchesFaction: true
      });
    expect(contrib1.status).toBe(200);
    expect(contrib1.body.awardedPoints).toBe(288);
    expect(contrib1.body.tier).toBe('hoplita');

    // Intentar cambiar de facción tras aportar puntos -> 409 Conflict
    const switchBlocked = await request(app)
      .post('/api/v1/factions/pledge')
      .set('Authorization', `Bearer ${tokenAthena}`)
      .send({ godId: 'ares' });
    expect(switchBlocked.status).toBe(409);

    // Segundo jugador aporta a Ares
    await request(app)
      .post('/api/v1/factions/pledge')
      .set('Authorization', `Bearer ${tokenAres}`)
      .send({ godId: 'ares' })
      .expect(200);
    await request(app)
      .post('/api/v1/factions/contribute')
      .set('Authorization', `Bearer ${tokenAres}`)
      .send({ sourceType: 'boss_kill', basePoints: 120 })
      .expect(200);

    const standingsRes = await request(app).get('/api/v1/factions/standings');
    expect(standingsRes.status).toBe(200);
    expect(standingsRes.body.standings).toHaveLength(12);
    expect(standingsRes.body.standings[0].godId).toBe('atenea');
    expect(standingsRes.body.standings[0].leadingBlessingActive).toBe(true);
    expect(standingsRes.body.standings[1].godId).toBe('ares');
    expect(standingsRes.body.totalGlobalPoints).toBe(408);
  });

  it('coordina sala privada Co-op 2P, límite de 2 jugadores, ready check y handover UDP Unity Netcode (NGO)', async () => {
    const { app } = setupTestApp();
    const hostToken = await registerTestPlayer(app, 'host@olympus.gg', 'Hector');
    const guestToken = await registerTestPlayer(app, 'guest@olympus.gg', 'Ajax');
    const thirdToken = await registerTestPlayer(app, 'third@olympus.gg', 'Diomedes');

    const created = await request(app)
      .post('/api/v1/coop/lobbies')
      .set('Authorization', `Bearer ${hostToken}`)
      .send({ heroId: 'heracles', level: 12, act: 1, isPrivate: true });
    expect(created.status).toBe(201);
    const lobbyCode = created.body.lobby.lobbyCode as string;
    expect(lobbyCode).toMatch(/^OLY-[A-Z0-9]{4}$/);

    // Guest se une
    const joined = await request(app)
      .post(`/api/v1/coop/lobbies/${lobbyCode}/join`)
      .set('Authorization', `Bearer ${guestToken}`)
      .send({ heroId: 'odiseo', level: 14 });
    expect(joined.status).toBe(200);
    expect(joined.body.lobby.members).toHaveLength(2);

    // Tercer jugador rechazado (máximo 2 jugadores co-op)
    const thirdJoin = await request(app)
      .post(`/api/v1/coop/lobbies/${lobbyCode}/join`)
      .set('Authorization', `Bearer ${thirdToken}`)
      .send({ heroId: 'perseo', level: 13 });
    expect(thirdJoin.status).toBe(409);

    // Host no puede iniciar NGO antes de que ambos estén ready
    const prematureNgo = await request(app)
      .post(`/api/v1/coop/lobbies/${lobbyCode}/ngo-host`)
      .set('Authorization', `Bearer ${hostToken}`)
      .send({ relayJoinCode: 'NGO77A' });
    expect(prematureNgo.status).toBe(409);

    // Ambos marcan ready -> sala pasa a status 'ready'
    await request(app)
      .post(`/api/v1/coop/lobbies/${lobbyCode}/ready`)
      .set('Authorization', `Bearer ${hostToken}`)
      .send({ isReady: true })
      .expect(200);

    const bothReady = await request(app)
      .post(`/api/v1/coop/lobbies/${lobbyCode}/ready`)
      .set('Authorization', `Bearer ${guestToken}`)
      .send({ isReady: true });
    expect(bothReady.body.lobby.status).toBe('ready');

    // Guest no puede publicar endpoint NGO (403)
    await request(app)
      .post(`/api/v1/coop/lobbies/${lobbyCode}/ngo-host`)
      .set('Authorization', `Bearer ${guestToken}`)
      .send({ relayJoinCode: 'NGO77A' })
      .expect(403);

    // Host publica sesión UDP Unity Netcode -> status 'in_combat', 60Hz, <150ms, bossHpMultiplier 1.65
    const ngoStarted = await request(app)
      .post(`/api/v1/coop/lobbies/${lobbyCode}/ngo-host`)
      .set('Authorization', `Bearer ${hostToken}`)
      .send({ relayJoinCode: 'NGO77A', hostEndpoint: '198.51.100.24:7777' });
    expect(ngoStarted.status).toBe(200);
    expect(ngoStarted.body.lobby.status).toBe('in_combat');
    expect(ngoStarted.body.lobby.ngoSession).toMatchObject({
      protocol: 'udp_ngo',
      relayJoinCode: 'NGO77A',
      tickRateHz: 60,
      maxTargetRttMs: 150,
      bossHpMultiplier: 1.65
    });

    // Completar sesión co-op
    const completed = await request(app)
      .post(`/api/v1/coop/lobbies/${lobbyCode}/complete`)
      .set('Authorization', `Bearer ${hostToken}`);
    expect(completed.status).toBe(200);
    expect(completed.body.lobby.status).toBe('completed');
  });

  it('empareja matchmaking 2P respetando filtro de Acto y rango de nivel (±8)', async () => {
    const { app } = setupTestApp();
    const p1 = await registerTestPlayer(app, 'p1@olympus.gg', 'P1');
    const pDifferentAct = await registerTestPlayer(app, 'p2@olympus.gg', 'P2');
    const pTooHighLevel = await registerTestPlayer(app, 'p3@olympus.gg', 'P3');
    const pCompatible = await registerTestPlayer(app, 'p4@olympus.gg', 'P4');

    await request(app)
      .post('/api/v1/coop/matchmaking/enqueue')
      .set('Authorization', `Bearer ${p1}`)
      .send({ heroId: 'aquiles', level: 10, act: 1 })
      .expect(202);

    // Acto distinto -> no empareja con P1
    await request(app)
      .post('/api/v1/coop/matchmaking/enqueue')
      .set('Authorization', `Bearer ${pDifferentAct}`)
      .send({ heroId: 'teseo', level: 11, act: 2 })
      .expect(202);

    // Diferencia de nivel > 8 -> no empareja con P1
    await request(app)
      .post('/api/v1/coop/matchmaking/enqueue')
      .set('Authorization', `Bearer ${pTooHighLevel}`)
      .send({ heroId: 'jason', level: 25, act: 1 })
      .expect(202);

    // Mismo Acto 1 y nivel 16 (|16 - 10| = 6 <= 8) -> Match 200 OK
    const matched = await request(app)
      .post('/api/v1/coop/matchmaking/enqueue')
      .set('Authorization', `Bearer ${pCompatible}`)
      .send({ heroId: 'perseo', level: 16, act: 1 });
    expect(matched.status).toBe(200);
    expect(matched.body.matched).toBe(true);
    expect(matched.body.lobby.members).toHaveLength(2);
    expect(matched.body.lobby.isPrivate).toBe(false);
  });

  it('autentica handshake JWT en Socket.io y emite eventos tiempo real de lobby y NGO', async () => {
    const { app, services } = setupTestApp();
    const tokenHost = await registerTestPlayer(app, 'ws_host@olympus.gg', 'Castor');
    const tokenGuest = await registerTestPlayer(app, 'ws_guest@olympus.gg', 'Polux');

    const httpServer = createServer(app);
    const io = new SocketIOServer(httpServer, { cors: { origin: '*' } });
    attachOlympusSocketHub(io, {
      coopService: services.coopService,
      factionService: services.factionService,
      playerRepository: services.playerRepository
    });

    await new Promise<void>((resolve) => httpServer.listen(0, '127.0.0.1', resolve));
    const port = (httpServer.address() as AddressInfo).port;

    try {
      // Conectar cliente sin JWT -> recibe error Engine.IO/Socket.IO AUTH_REQUIRED
      const unauthError = await new Promise<string>((resolve) => {
        const ws = new WebSocket(`ws://127.0.0.1:${port}/socket.io/?EIO=4&transport=websocket`);
        ws.onmessage = (ev) => {
          const text = String(ev.data);
          if (text.startsWith('0')) {
            // Engine.IO open -> solicitar conexión namespace '/' sin token
            ws.send('40');
          } else if (text.startsWith('44')) {
            ws.close();
            resolve(text);
          }
        };
      });
      expect(unauthError).toContain('AUTH_REQUIRED');

      // Conectar Host autenticado por WebSocket y crear sala vía evento Socket.io
      const hostLobbyCode = await new Promise<string>((resolve, reject) => {
        const ws = new WebSocket(`ws://127.0.0.1:${port}/socket.io/?EIO=4&transport=websocket`);
        ws.onerror = () => reject(new Error('WebSocket error'));
        ws.onmessage = (ev) => {
          const text = String(ev.data);
          if (text.startsWith('0')) {
            ws.send(`40${JSON.stringify({ token: tokenHost })}`);
          } else if (text.startsWith('40')) {
            // Conectado al namespace -> emitir evento con ack id 1
            ws.send(
              `421${JSON.stringify([
                'coop:lobby:create',
                { heroId: 'heracles', level: 10, act: 1, isPrivate: true }
              ])}`
            );
          } else if (text.startsWith('431')) {
            // Ack del evento id 1
            const ackArray = JSON.parse(text.slice(3)) as [{ ok: boolean; lobby: { lobbyCode: string } }];
            ws.close();
            resolve(ackArray[0].lobby.lobbyCode);
          }
        };
      });

      expect(hostLobbyCode).toMatch(/^OLY-[A-Z0-9]{4}$/);
      expect(tokenGuest).toBeTruthy();
    } finally {
      await new Promise<void>((resolve) => io.close(() => resolve()));
    }
  });
});
