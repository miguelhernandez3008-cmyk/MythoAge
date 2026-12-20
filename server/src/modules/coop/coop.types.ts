import type { HeroId } from '../moiras/moiras.types.js';

export type CoopLobbyStatus = 'waiting' | 'ready' | 'in_combat' | 'completed' | 'closed';

export interface CoopLobbyMember {
  playerId: string;
  displayName: string;
  heroId: HeroId;
  level: number;
  isHost: boolean;
  isReady: boolean;
}

export interface NgoTransportSession {
  protocol: 'udp_ngo';
  relayJoinCode: string | null;
  hostEndpoint: string | null;
  tickRateHz: number;
  maxTargetRttMs: number;
  bossHpMultiplier: number;
}

export interface CoopLobbyState {
  lobbyCode: string;
  act: number;
  isPrivate: boolean;
  status: CoopLobbyStatus;
  members: CoopLobbyMember[];
  ngoSession: NgoTransportSession | null;
  createdAt: string;
  updatedAt: string;
}

export interface MatchmakingTicket {
  playerId: string;
  displayName: string;
  heroId: HeroId;
  level: number;
  act: number;
  enqueuedAt: string;
}
