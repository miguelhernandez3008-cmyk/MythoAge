import type { Pool } from 'pg';
import type { PlayerEntitlements, SavePushPayload } from './sync.schema.js';

export interface StoredSaveSlot {
  playerId: string;
  saveId: string;
  revision: number;
  deviceId: string;
  platform: 'android' | 'ios' | 'pc';
  hero: SavePushPayload['hero'];
  moirasState: SavePushPayload['moirasState'];
  inventory: SavePushPayload['inventory'];
  serverUpdatedAt: string;
}

export interface ISaveSyncRepository {
  getSave(playerId: string, saveId: string): Promise<StoredSaveSlot | null>;
  listSaves(playerId: string): Promise<StoredSaveSlot[]>;
  upsertSave(slot: StoredSaveSlot): Promise<StoredSaveSlot>;
  getEntitlements(playerId: string): Promise<PlayerEntitlements>;
  upsertEntitlements(playerId: string, entitlements: PlayerEntitlements): Promise<PlayerEntitlements>;
}

const emptyEntitlements = (): PlayerEntitlements => ({
  unlockedDlcs: [],
  discoveredEndings: [],
  achievements: []
});

export class InMemorySaveSyncRepository implements ISaveSyncRepository {
  private readonly saves = new Map<string, StoredSaveSlot>();
  private readonly entitlements = new Map<string, PlayerEntitlements>();

  private key(playerId: string, saveId: string): string {
    return `${playerId}::${saveId}`;
  }

  async getSave(playerId: string, saveId: string): Promise<StoredSaveSlot | null> {
    return this.saves.get(this.key(playerId, saveId)) ?? null;
  }

  async listSaves(playerId: string): Promise<StoredSaveSlot[]> {
    const result: StoredSaveSlot[] = [];
    for (const slot of this.saves.values()) {
      if (slot.playerId === playerId) result.push(slot);
    }
    return result;
  }

  async upsertSave(slot: StoredSaveSlot): Promise<StoredSaveSlot> {
    this.saves.set(this.key(slot.playerId, slot.saveId), slot);
    return slot;
  }

  async getEntitlements(playerId: string): Promise<PlayerEntitlements> {
    return this.entitlements.get(playerId) ?? emptyEntitlements();
  }

  async upsertEntitlements(
    playerId: string,
    entitlements: PlayerEntitlements
  ): Promise<PlayerEntitlements> {
    this.entitlements.set(playerId, entitlements);
    return entitlements;
  }
}

export class PostgresSaveSyncRepository implements ISaveSyncRepository {
  constructor(private readonly pool: Pool) {}

  async getSave(playerId: string, saveId: string): Promise<StoredSaveSlot | null> {
    const res = await this.pool.query(
      `SELECT player_id, save_id, revision, last_device_id, last_platform,
              hero_state, moiras_state, inventory_state, server_updated_at
       FROM save_slots WHERE player_id = $1 AND save_id = $2 LIMIT 1`,
      [playerId, saveId]
    );
    return res.rows[0] ? this.mapRow(res.rows[0]) : null;
  }

  async listSaves(playerId: string): Promise<StoredSaveSlot[]> {
    const res = await this.pool.query(
      `SELECT player_id, save_id, revision, last_device_id, last_platform,
              hero_state, moiras_state, inventory_state, server_updated_at
       FROM save_slots WHERE player_id = $1 ORDER BY server_updated_at DESC`,
      [playerId]
    );
    return res.rows.map((r) => this.mapRow(r));
  }

  async upsertSave(slot: StoredSaveSlot): Promise<StoredSaveSlot> {
    const res = await this.pool.query(
      `INSERT INTO save_slots (
         player_id, save_id, hero_id, revision, last_device_id, last_platform,
         hero_state, moiras_state, inventory_state, server_updated_at
       )
       VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb, $8::jsonb, $9::jsonb, $10)
       ON CONFLICT (player_id, save_id) DO UPDATE SET
         hero_id = EXCLUDED.hero_id,
         revision = EXCLUDED.revision,
         last_device_id = EXCLUDED.last_device_id,
         last_platform = EXCLUDED.last_platform,
         hero_state = EXCLUDED.hero_state,
         moiras_state = EXCLUDED.moiras_state,
         inventory_state = EXCLUDED.inventory_state,
         server_updated_at = EXCLUDED.server_updated_at
       RETURNING player_id, save_id, revision, last_device_id, last_platform,
                 hero_state, moiras_state, inventory_state, server_updated_at`,
      [
        slot.playerId,
        slot.saveId,
        slot.hero.heroId,
        slot.revision,
        slot.deviceId,
        slot.platform,
        JSON.stringify(slot.hero),
        JSON.stringify(slot.moirasState),
        JSON.stringify(slot.inventory),
        slot.serverUpdatedAt
      ]
    );
    return this.mapRow(res.rows[0]);
  }

  async getEntitlements(playerId: string): Promise<PlayerEntitlements> {
    const res = await this.pool.query(
      `SELECT unlocked_dlcs, discovered_endings, achievements
       FROM player_entitlements WHERE player_id = $1 LIMIT 1`,
      [playerId]
    );
    if (!res.rows[0]) return emptyEntitlements();
    return {
      unlockedDlcs: (res.rows[0].unlocked_dlcs as string[]) ?? [],
      discoveredEndings: (res.rows[0].discovered_endings as string[]) ?? [],
      achievements: (res.rows[0].achievements as string[]) ?? []
    };
  }

  async upsertEntitlements(
    playerId: string,
    entitlements: PlayerEntitlements
  ): Promise<PlayerEntitlements> {
    await this.pool.query(
      `INSERT INTO player_entitlements (player_id, unlocked_dlcs, discovered_endings, achievements, updated_at)
       VALUES ($1, $2::jsonb, $3::jsonb, $4::jsonb, NOW())
       ON CONFLICT (player_id) DO UPDATE SET
         unlocked_dlcs = EXCLUDED.unlocked_dlcs,
         discovered_endings = EXCLUDED.discovered_endings,
         achievements = EXCLUDED.achievements,
         updated_at = NOW()`,
      [
        playerId,
        JSON.stringify(entitlements.unlockedDlcs),
        JSON.stringify(entitlements.discoveredEndings),
        JSON.stringify(entitlements.achievements)
      ]
    );
    return entitlements;
  }

  private mapRow(row: Record<string, unknown>): StoredSaveSlot {
    return {
      playerId: String(row.player_id),
      saveId: String(row.save_id),
      revision: Number(row.revision),
      deviceId: String(row.last_device_id),
      platform: row.last_platform as 'android' | 'ios' | 'pc',
      hero: row.hero_state as SavePushPayload['hero'],
      moirasState: row.moiras_state as SavePushPayload['moirasState'],
      inventory: row.inventory_state as SavePushPayload['inventory'],
      serverUpdatedAt: new Date(String(row.server_updated_at)).toISOString()
    };
  }
}
