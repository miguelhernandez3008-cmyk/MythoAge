import type { Server as SocketIOServer, Socket } from 'socket.io';
import { env } from '../../config/env.js';
import { verifyJwt } from '../auth/auth.crypto.js';
import type { IPlayerRepository } from '../auth/auth.repository.js';
import type { FactionWarService } from '../factions/factions.service.js';
import type { HeroId } from '../moiras/moiras.types.js';
import { CoopError, type CoopService } from './coop.service.js';

export interface SocketAuthContext {
  playerId: string;
  email: string;
  displayName: string;
}

export interface OlympusSocketHubDeps {
  coopService: CoopService;
  factionService: FactionWarService;
  playerRepository: IPlayerRepository;
}

export function attachOlympusSocketHub(io: SocketIOServer, deps: OlympusSocketHubDeps): void {
  const { coopService, factionService, playerRepository } = deps;

  // Propagar actualizaciones de salas co-op y sesión NGO a la sala y a los canales individuales
  // (garantiza recepción incluso si el jugador se unió vía endpoint HTTP REST)
  coopService.onLobbyUpdated((lobby) => {
    const targetRooms = [
      `lobby:${lobby.lobbyCode}`,
      ...lobby.members.map((m) => `player:${m.playerId}`)
    ];
    io.to(targetRooms).emit('coop:lobby:updated', { lobby });
    if (lobby.status === 'in_combat' && lobby.ngoSession) {
      io.to(targetRooms).emit('coop:ngo:session_ready', {
        lobbyCode: lobby.lobbyCode,
        ngoSession: lobby.ngoSession
      });
    }
  });

  // Notificar emparejamiento automático 2P a ambos jugadores en su canal personal
  coopService.onMatchFound((lobby, playerIds) => {
    for (const pid of playerIds) {
      io.to(`player:${pid}`).emit('coop:matchmaking:found', { lobby });
    }
  });

  // Propagar tabla global de la guerra de facciones en tiempo real
  factionService.onStandingsUpdated((snapshot) => {
    io.to('factions:global').emit('factions:standings_updated', snapshot);
  });

  // Middleware de autenticación JWT en handshake Socket.io
  io.use(async (socket, next) => {
    const rawAuthToken =
      (typeof socket.handshake.auth?.token === 'string' ? socket.handshake.auth.token : null) ??
      (typeof socket.handshake.headers.authorization === 'string' &&
      socket.handshake.headers.authorization.startsWith('Bearer ')
        ? socket.handshake.headers.authorization.slice(7)
        : null);

    if (!rawAuthToken) {
      next(new Error('AUTH_REQUIRED'));
      return;
    }

    const payload = verifyJwt(rawAuthToken, env.jwtAccessSecret);
    if (!payload || payload.type !== 'access') {
      next(new Error('INVALID_TOKEN'));
      return;
    }

    const player = await playerRepository.findById(payload.sub);
    if (player?.deletionRequestedAt) {
      next(new Error('ACCOUNT_DELETION_PENDING'));
      return;
    }
    socket.data.auth = {
      playerId: payload.sub,
      email: payload.email,
      displayName: player?.displayName ?? payload.email.split('@')[0] ?? 'Héroe'
    } satisfies SocketAuthContext;

    next();
  });

  io.on('connection', (socket: Socket) => {
    const auth = socket.data.auth as SocketAuthContext;
    socket.join(`player:${auth.playerId}`);
    socket.join('factions:global');

    socket.emit('olympus:connected', {
      socketId: socket.id,
      playerId: auth.playerId,
      serverTime: new Date().toISOString()
    });

    socket.on(
      'coop:lobby:create',
      (
        payload: { heroId: HeroId; level: number; act: number; isPrivate?: boolean },
        ack?: (res: unknown) => void
      ) => {
        try {
          const lobby = coopService.createLobby({
            playerId: auth.playerId,
            displayName: auth.displayName,
            heroId: payload.heroId,
            level: payload.level,
            act: payload.act,
            isPrivate: payload.isPrivate
          });
          socket.join(`lobby:${lobby.lobbyCode}`);
          ack?.({ ok: true, lobby });
        } catch (err) {
          ack?.({ ok: false, error: (err as Error).message });
        }
      }
    );

    socket.on(
      'coop:lobby:join',
      (
        payload: { lobbyCode: string; heroId: HeroId; level: number },
        ack?: (res: unknown) => void
      ) => {
        try {
          const lobby = coopService.joinLobby(payload.lobbyCode, {
            playerId: auth.playerId,
            displayName: auth.displayName,
            heroId: payload.heroId,
            level: payload.level
          });
          socket.join(`lobby:${lobby.lobbyCode}`);
          ack?.({ ok: true, lobby });
        } catch (err) {
          const code = err instanceof CoopError ? err.statusCode : 500;
          ack?.({ ok: false, statusCode: code, error: (err as Error).message });
        }
      }
    );

    socket.on(
      'coop:lobby:ready',
      (
        payload: { lobbyCode: string; isReady: boolean; heroId?: HeroId },
        ack?: (res: unknown) => void
      ) => {
        try {
          const lobby = coopService.setReadyState(payload.lobbyCode, auth.playerId, {
            isReady: payload.isReady,
            heroId: payload.heroId
          });
          ack?.({ ok: true, lobby });
        } catch (err) {
          ack?.({ ok: false, error: (err as Error).message });
        }
      }
    );

    socket.on(
      'coop:lobby:ngo_host',
      (
        payload: { lobbyCode: string; relayJoinCode?: string; hostEndpoint?: string },
        ack?: (res: unknown) => void
      ) => {
        try {
          const lobby = coopService.publishNgoHostEndpoint(payload.lobbyCode, auth.playerId, {
            relayJoinCode: payload.relayJoinCode,
            hostEndpoint: payload.hostEndpoint
          });
          ack?.({ ok: true, lobby });
        } catch (err) {
          ack?.({ ok: false, error: (err as Error).message });
        }
      }
    );

    socket.on(
      'coop:matchmaking:enqueue',
      (
        payload: { heroId: HeroId; level: number; act: number },
        ack?: (res: unknown) => void
      ) => {
        const result = coopService.enqueueMatchmaking({
          playerId: auth.playerId,
          displayName: auth.displayName,
          heroId: payload.heroId,
          level: payload.level,
          act: payload.act
        });
        if (result.matched) {
          socket.join(`lobby:${result.lobby.lobbyCode}`);
        }
        ack?.({ ok: true, ...result });
      }
    );

    socket.on(
      'coop:lobby:subscribe',
      (payload: { lobbyCode: string }, ack?: (res: unknown) => void) => {
        try {
          const lobby = coopService.getLobby(payload.lobbyCode);
          if (!lobby.members.some((m) => m.playerId === auth.playerId)) {
            ack?.({ ok: false, statusCode: 403, error: 'No perteneces a esta sala co-op.' });
            return;
          }
          socket.join(`lobby:${lobby.lobbyCode}`);
          ack?.({ ok: true, lobby });
        } catch (err) {
          const code = err instanceof CoopError ? err.statusCode : 500;
          ack?.({ ok: false, statusCode: code, error: (err as Error).message });
        }
      }
    );

    socket.on('coop:matchmaking:cancel', (ack?: (res: unknown) => void) => {
      const cancelled = coopService.cancelMatchmaking(auth.playerId);
      ack?.({ ok: true, cancelled });
    });

    socket.on('disconnect', () => {
      coopService.cancelMatchmaking(auth.playerId);
      const activeLobby = coopService.getPlayerActiveLobby(auth.playerId);
      if (activeLobby && activeLobby.status !== 'completed' && activeLobby.status !== 'closed') {
        try {
          coopService.leaveLobby(activeLobby.lobbyCode, auth.playerId);
        } catch {
          // Ignorar si ya fue cerrada concurrentemente
        }
      }
    });
  });
}
