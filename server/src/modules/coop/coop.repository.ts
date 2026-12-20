import type { Pool } from 'pg';
import type { CoopLobbyState } from './coop.types.js';

export interface ICoopSessionRepository {
  saveSessionSnapshot(lobby: CoopLobbyState): Promise<void>;
}

export class InMemoryCoopSessionRepository implements ICoopSessionRepository {
  public readonly snapshots = new Map<string, CoopLobbyState>();

  async saveSessionSnapshot(lobby: CoopLobbyState): Promise<void> {
    this.snapshots.set(lobby.lobbyCode, structuredClone(lobby));
  }
}

export class PostgresCoopSessionRepository implements ICoopSessionRepository {
  constructor(private readonly pool: Pool) {}

  async saveSessionSnapshot(lobby: CoopLobbyState): Promise<void> {
    const host = lobby.members.find((m) => m.isHost) ?? lobby.members[0];
    const guest = lobby.members.find((m) => !m.isHost) ?? null;
    if (!host) return;

    const startedAt = lobby.status === 'in_combat' ? lobby.updatedAt : null;
    const completedAt =
      lobby.status === 'completed' || lobby.status === 'closed' ? lobby.updatedAt : null;

    await this.pool.query(
      `INSERT INTO coop_sessions (
         lobby_code, act, host_player_id, guest_player_id, host_hero_id, guest_hero_id,
         status, ngo_relay_join_code, ngo_host_endpoint, started_at, completed_at
       )
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
       ON CONFLICT (lobby_code) DO UPDATE SET
         host_player_id = EXCLUDED.host_player_id,
         guest_player_id = EXCLUDED.guest_player_id,
         host_hero_id = EXCLUDED.host_hero_id,
         guest_hero_id = EXCLUDED.guest_hero_id,
         status = EXCLUDED.status,
         ngo_relay_join_code = COALESCE(EXCLUDED.ngo_relay_join_code, coop_sessions.ngo_relay_join_code),
         ngo_host_endpoint = COALESCE(EXCLUDED.ngo_host_endpoint, coop_sessions.ngo_host_endpoint),
         started_at = COALESCE(coop_sessions.started_at, EXCLUDED.started_at),
         completed_at = COALESCE(coop_sessions.completed_at, EXCLUDED.completed_at)`,
      [
        lobby.lobbyCode,
        lobby.act,
        host.playerId,
        guest?.playerId ?? null,
        host.heroId,
        guest?.heroId ?? null,
        lobby.status,
        lobby.ngoSession?.relayJoinCode ?? null,
        lobby.ngoSession?.hostEndpoint ?? null,
        startedAt,
        completedAt
      ]
    );
  }
}
