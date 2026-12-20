import type { ISaveSyncRepository, StoredSaveSlot } from './sync.repository.js';
import type { PlayerEntitlements, SavePushPayload } from './sync.schema.js';

function unionUnique(a: string[], b: string[]): string[] {
  return Array.from(new Set([...a, ...b]));
}

export function mergeEntitlementsAdditive(
  cloud: PlayerEntitlements,
  local: PlayerEntitlements
): PlayerEntitlements {
  return {
    unlockedDlcs: unionUnique(cloud.unlockedDlcs, local.unlockedDlcs),
    discoveredEndings: unionUnique(cloud.discoveredEndings, local.discoveredEndings),
    achievements: unionUnique(cloud.achievements, local.achievements)
  };
}

export type SyncPushResult =
  | {
      status: 'synced';
      save: StoredSaveSlot;
      entitlements: PlayerEntitlements;
    }
  | {
      status: 'conflict';
      serverSave: StoredSaveSlot;
      mergedEntitlements: PlayerEntitlements;
      reason: string;
    };

export class SaveSyncService {
  constructor(private readonly repo: ISaveSyncRepository) {}

  async listPlayerSaves(playerId: string): Promise<{
    saves: StoredSaveSlot[];
    entitlements: PlayerEntitlements;
  }> {
    const [saves, entitlements] = await Promise.all([
      this.repo.listSaves(playerId),
      this.repo.getEntitlements(playerId)
    ]);
    return { saves, entitlements };
  }

  async getPlayerSave(playerId: string, saveId: string): Promise<{
    save: StoredSaveSlot | null;
    entitlements: PlayerEntitlements;
  }> {
    const [save, entitlements] = await Promise.all([
      this.repo.getSave(playerId, saveId),
      this.repo.getEntitlements(playerId)
    ]);
    return { save, entitlements };
  }

  async pushSave(
    playerId: string,
    saveId: string,
    payload: SavePushPayload
  ): Promise<SyncPushResult> {
    const [existing, cloudEntitlements] = await Promise.all([
      this.repo.getSave(playerId, saveId),
      this.repo.getEntitlements(playerId)
    ]);

    // Merge aditivo siempre aplicado: compras, DLCs, finales descubiertos y logros nunca se pierden (ADR-001)
    const mergedEntitlements = mergeEntitlementsAdditive(cloudEntitlements, payload.entitlements);
    await this.repo.upsertEntitlements(playerId, mergedEntitlements);

    // Verificar divergencia de revisión lógica
    if (existing && payload.baseRevision !== existing.revision && payload.resolution !== 'keep_client') {
      return {
        status: 'conflict',
        serverSave: existing,
        mergedEntitlements,
        reason: `Divergencia detectada: el cliente parte de revisión ${payload.baseRevision}, pero la nube está en revisión ${existing.revision}.`
      };
    }

    const nextRevision = existing ? existing.revision + 1 : 1;
    const nowIso = new Date().toISOString();

    const saved = await this.repo.upsertSave({
      playerId,
      saveId,
      revision: nextRevision,
      deviceId: payload.deviceId,
      platform: payload.platform,
      hero: payload.hero,
      moirasState: payload.moirasState,
      inventory: payload.inventory,
      serverUpdatedAt: nowIso
    });

    return {
      status: 'synced',
      save: saved,
      entitlements: mergedEntitlements
    };
  }
}
