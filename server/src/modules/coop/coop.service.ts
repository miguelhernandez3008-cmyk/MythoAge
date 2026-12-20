import { randomBytes } from 'node:crypto';
import type { HeroId } from '../moiras/moiras.types.js';
import type { ICoopSessionRepository } from './coop.repository.js';
import type {
  CoopLobbyMember,
  CoopLobbyState,
  MatchmakingTicket,
  NgoTransportSession
} from './coop.types.js';

export const MAX_COOP_PLAYERS = 2;
export const MATCHMAKING_LEVEL_TOLERANCE = 8;
export const COOP_BOSS_HP_MULTIPLIER = 1.65;
export const NGO_TICK_RATE_HZ = 60;
export const NGO_MAX_RTT_MS = 150;
export const DEFAULT_CLOSED_LOBBY_TTL_MS = 15 * 60 * 1000; // 15 minutos

const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

export class CoopError extends Error {
  constructor(
    message: string,
    public readonly statusCode: number
  ) {
    super(message);
  }
}

export interface CoopServiceOptions {
  sessionRepository?: ICoopSessionRepository;
  closedLobbyTtlMs?: number;
}

export class CoopService {
  private readonly lobbies = new Map<string, CoopLobbyState>();
  private readonly closedAtTimestamps = new Map<string, number>();
  private readonly playerLobbyIndex = new Map<string, string>();
  private readonly matchmakingQueue = new Map<string, MatchmakingTicket>();
  private readonly sessionRepo?: ICoopSessionRepository;
  private readonly closedLobbyTtlMs: number;

  private lobbyListeners: Array<(lobby: CoopLobbyState) => void> = [];
  private matchListeners: Array<(lobby: CoopLobbyState, playerIds: [string, string]) => void> = [];

  constructor(options: CoopServiceOptions = {}) {
    this.sessionRepo = options.sessionRepository;
    this.closedLobbyTtlMs = options.closedLobbyTtlMs ?? DEFAULT_CLOSED_LOBBY_TTL_MS;
  }

  onLobbyUpdated(listener: (lobby: CoopLobbyState) => void): void {
    this.lobbyListeners.push(listener);
  }

  onMatchFound(listener: (lobby: CoopLobbyState, playerIds: [string, string]) => void): void {
    this.matchListeners.push(listener);
  }

  public pruneExpiredClosedLobbies(nowMs = Date.now()): number {
    let pruned = 0;
    for (const [code, closedAt] of this.closedAtTimestamps.entries()) {
      if (nowMs - closedAt >= this.closedLobbyTtlMs) {
        this.closedAtTimestamps.delete(code);
        this.lobbies.delete(code);
        pruned += 1;
      }
    }
    return pruned;
  }

  public getTrackedLobbyCount(): number {
    return this.lobbies.size;
  }

  private emitLobbyUpdate(lobby: CoopLobbyState): void {
    if (lobby.status === 'completed' || lobby.status === 'closed') {
      this.closedAtTimestamps.set(lobby.lobbyCode, Date.now());
    }
    this.pruneExpiredClosedLobbies();

    const snapshot = this.cloneLobby(lobby);
    if (this.sessionRepo) {
      void this.sessionRepo.saveSessionSnapshot(snapshot).catch(() => {
        // Evita interrumpir flujo en memoria si la auditoría SQL falla transitoriamente
      });
    }
    for (const listener of this.lobbyListeners) {
      listener(snapshot);
    }
  }

  private cloneLobby(lobby: CoopLobbyState): CoopLobbyState {
    return {
      ...lobby,
      members: lobby.members.map((m) => ({ ...m })),
      ngoSession: lobby.ngoSession ? { ...lobby.ngoSession } : null
    };
  }

  private generateLobbyCode(): string {
    for (let attempt = 0; attempt < 20; attempt++) {
      const bytes = randomBytes(4);
      let suffix = '';
      for (let i = 0; i < 4; i++) {
        suffix += CODE_ALPHABET[bytes[i]! % CODE_ALPHABET.length];
      }
      const code = `OLY-${suffix}`;
      if (!this.lobbies.has(code)) return code;
    }
    throw new Error('No se pudo generar código único de sala co-op.');
  }

  getLobby(lobbyCode: string): CoopLobbyState {
    this.pruneExpiredClosedLobbies();
    const normalized = lobbyCode.trim().toUpperCase();
    const lobby = this.lobbies.get(normalized);
    if (!lobby) {
      throw new CoopError(`Sala co-op "${normalized}" no encontrada.`, 404);
    }
    return this.cloneLobby(lobby);
  }

  getPlayerActiveLobby(playerId: string): CoopLobbyState | null {
    const code = this.playerLobbyIndex.get(playerId);
    if (!code) return null;
    const lobby = this.lobbies.get(code);
    return lobby ? this.cloneLobby(lobby) : null;
  }

  createLobby(input: {
    playerId: string;
    displayName: string;
    heroId: HeroId;
    level: number;
    act: number;
    isPrivate?: boolean;
  }): CoopLobbyState {
    this.cancelMatchmaking(input.playerId);
    const existingCode = this.playerLobbyIndex.get(input.playerId);
    if (existingCode) {
      this.leaveLobby(existingCode, input.playerId);
    }

    const now = new Date().toISOString();
    const lobbyCode = this.generateLobbyCode();
    const hostMember: CoopLobbyMember = {
      playerId: input.playerId,
      displayName: input.displayName,
      heroId: input.heroId,
      level: Math.max(1, Math.min(50, Math.floor(input.level))),
      isHost: true,
      isReady: false
    };

    const lobby: CoopLobbyState = {
      lobbyCode,
      act: Math.max(1, Math.min(5, Math.floor(input.act))),
      isPrivate: input.isPrivate ?? true,
      status: 'waiting',
      members: [hostMember],
      ngoSession: null,
      createdAt: now,
      updatedAt: now
    };

    this.lobbies.set(lobbyCode, lobby);
    this.playerLobbyIndex.set(input.playerId, lobbyCode);
    this.emitLobbyUpdate(lobby);
    return this.cloneLobby(lobby);
  }

  joinLobby(
    lobbyCode: string,
    guest: {
      playerId: string;
      displayName: string;
      heroId: HeroId;
      level: number;
    }
  ): CoopLobbyState {
    const normalized = lobbyCode.trim().toUpperCase();
    const lobby = this.lobbies.get(normalized);
    if (!lobby) {
      throw new CoopError(`Sala co-op "${normalized}" no encontrada.`, 404);
    }

    if (lobby.status === 'in_combat' || lobby.status === 'completed' || lobby.status === 'closed') {
      throw new CoopError(`La sala "${normalized}" ya no admite jugadores (${lobby.status}).`, 409);
    }

    if (lobby.members.some((m) => m.playerId === guest.playerId)) {
      return this.cloneLobby(lobby);
    }

    if (lobby.members.length >= MAX_COOP_PLAYERS) {
      throw new CoopError('La sala co-op ya alcanzó el máximo de 2 jugadores.', 409);
    }

    this.cancelMatchmaking(guest.playerId);
    const prevCode = this.playerLobbyIndex.get(guest.playerId);
    if (prevCode && prevCode !== normalized) {
      this.leaveLobby(prevCode, guest.playerId);
    }

    lobby.members.push({
      playerId: guest.playerId,
      displayName: guest.displayName,
      heroId: guest.heroId,
      level: Math.max(1, Math.min(50, Math.floor(guest.level))),
      isHost: false,
      isReady: false
    });
    lobby.status = 'waiting';
    lobby.updatedAt = new Date().toISOString();

    this.playerLobbyIndex.set(guest.playerId, normalized);
    this.emitLobbyUpdate(lobby);
    return this.cloneLobby(lobby);
  }

  setReadyState(
    lobbyCode: string,
    playerId: string,
    input: { isReady: boolean; heroId?: HeroId }
  ): CoopLobbyState {
    const normalized = lobbyCode.trim().toUpperCase();
    const lobby = this.lobbies.get(normalized);
    if (!lobby) {
      throw new CoopError(`Sala co-op "${normalized}" no encontrada.`, 404);
    }

    if (lobby.status === 'in_combat' || lobby.status === 'completed' || lobby.status === 'closed') {
      throw new CoopError('No se puede cambiar estado ready durante o después del combate.', 409);
    }

    const member = lobby.members.find((m) => m.playerId === playerId);
    if (!member) {
      throw new CoopError('No perteneces a esta sala co-op.', 403);
    }

    if (input.heroId) {
      member.heroId = input.heroId;
    }
    member.isReady = input.isReady;

    const bothPresentAndReady =
      lobby.members.length === MAX_COOP_PLAYERS && lobby.members.every((m) => m.isReady);

    lobby.status = bothPresentAndReady ? 'ready' : 'waiting';
    lobby.updatedAt = new Date().toISOString();

    this.emitLobbyUpdate(lobby);
    return this.cloneLobby(lobby);
  }

  publishNgoHostEndpoint(
    lobbyCode: string,
    playerId: string,
    endpointInfo: { relayJoinCode?: string; hostEndpoint?: string }
  ): CoopLobbyState {
    const normalized = lobbyCode.trim().toUpperCase();
    const lobby = this.lobbies.get(normalized);
    if (!lobby) {
      throw new CoopError(`Sala co-op "${normalized}" no encontrada.`, 404);
    }

    const host = lobby.members.find((m) => m.playerId === playerId);
    if (!host || !host.isHost) {
      throw new CoopError('Solo el anfitrión de la sala puede publicar el endpoint Unity Netcode.', 403);
    }

    if (!endpointInfo.relayJoinCode && !endpointInfo.hostEndpoint) {
      throw new CoopError('Se requiere relayJoinCode o hostEndpoint UDP para iniciar Netcode NGO.', 400);
    }

    if (lobby.status !== 'ready' && lobby.status !== 'in_combat') {
      throw new CoopError('Ambos jugadores deben estar listos (ready) antes de iniciar combate NGO.', 409);
    }

    const ngoSession: NgoTransportSession = {
      protocol: 'udp_ngo',
      relayJoinCode: endpointInfo.relayJoinCode ?? null,
      hostEndpoint: endpointInfo.hostEndpoint ?? null,
      tickRateHz: NGO_TICK_RATE_HZ,
      maxTargetRttMs: NGO_MAX_RTT_MS,
      bossHpMultiplier: COOP_BOSS_HP_MULTIPLIER
    };

    lobby.ngoSession = ngoSession;
    lobby.status = 'in_combat';
    lobby.updatedAt = new Date().toISOString();

    this.emitLobbyUpdate(lobby);
    return this.cloneLobby(lobby);
  }

  completeSession(lobbyCode: string, playerId: string): CoopLobbyState {
    const normalized = lobbyCode.trim().toUpperCase();
    const lobby = this.lobbies.get(normalized);
    if (!lobby) {
      throw new CoopError(`Sala co-op "${normalized}" no encontrada.`, 404);
    }

    if (!lobby.members.some((m) => m.playerId === playerId)) {
      throw new CoopError('No perteneces a esta sala co-op.', 403);
    }

    if (lobby.status !== 'in_combat') {
      throw new CoopError('La sesión co-op no se encuentra en combate activo.', 409);
    }

    lobby.status = 'completed';
    lobby.updatedAt = new Date().toISOString();
    for (const m of lobby.members) {
      this.playerLobbyIndex.delete(m.playerId);
    }

    this.emitLobbyUpdate(lobby);
    return this.cloneLobby(lobby);
  }

  leaveLobby(lobbyCode: string, playerId: string): CoopLobbyState {
    const normalized = lobbyCode.trim().toUpperCase();
    const lobby = this.lobbies.get(normalized);
    if (!lobby) {
      throw new CoopError(`Sala co-op "${normalized}" no encontrada.`, 404);
    }

    const idx = lobby.members.findIndex((m) => m.playerId === playerId);
    if (idx === -1) {
      throw new CoopError('No perteneces a esta sala co-op.', 403);
    }

    lobby.members.splice(idx, 1);
    this.playerLobbyIndex.delete(playerId);

    if (lobby.members.length === 0 || lobby.status === 'in_combat') {
      lobby.status = 'closed';
      for (const remaining of lobby.members) {
        this.playerLobbyIndex.delete(remaining.playerId);
      }
    } else {
      // Promover al jugador restante a Host y reiniciar ready check
      lobby.members[0]!.isHost = true;
      lobby.members[0]!.isReady = false;
      lobby.status = 'waiting';
    }

    lobby.updatedAt = new Date().toISOString();
    this.emitLobbyUpdate(lobby);
    return this.cloneLobby(lobby);
  }

  enqueueMatchmaking(input: {
    playerId: string;
    displayName: string;
    heroId: HeroId;
    level: number;
    act: number;
  }):
    | { matched: true; lobby: CoopLobbyState }
    | { matched: false; ticket: MatchmakingTicket } {
    const existingLobbyCode = this.playerLobbyIndex.get(input.playerId);
    if (existingLobbyCode) {
      this.leaveLobby(existingLobbyCode, input.playerId);
    }

    const normalizedLevel = Math.max(1, Math.min(50, Math.floor(input.level)));
    const normalizedAct = Math.max(1, Math.min(5, Math.floor(input.act)));

    // Buscar compañero compatible en el mismo Acto y rango de nivel [±8]
    for (const [candidateId, candidate] of this.matchmakingQueue.entries()) {
      if (candidateId === input.playerId) continue;
      if (candidate.act !== normalizedAct) continue;
      if (Math.abs(candidate.level - normalizedLevel) > MATCHMAKING_LEVEL_TOLERANCE) continue;

      this.matchmakingQueue.delete(candidateId);
      this.matchmakingQueue.delete(input.playerId);

      const lobby = this.createLobby({
        playerId: candidate.playerId,
        displayName: candidate.displayName,
        heroId: candidate.heroId,
        level: candidate.level,
        act: normalizedAct,
        isPrivate: false
      });

      const pairedLobby = this.joinLobby(lobby.lobbyCode, {
        playerId: input.playerId,
        displayName: input.displayName,
        heroId: input.heroId,
        level: normalizedLevel
      });

      for (const listener of this.matchListeners) {
        listener(pairedLobby, [candidate.playerId, input.playerId]);
      }

      return { matched: true, lobby: pairedLobby };
    }

    const ticket: MatchmakingTicket = {
      playerId: input.playerId,
      displayName: input.displayName,
      heroId: input.heroId,
      level: normalizedLevel,
      act: normalizedAct,
      enqueuedAt: new Date().toISOString()
    };

    this.matchmakingQueue.set(input.playerId, ticket);
    return { matched: false, ticket };
  }

  cancelMatchmaking(playerId: string): boolean {
    return this.matchmakingQueue.delete(playerId);
  }
}
