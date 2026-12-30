import type { Pool } from 'pg';
import { pgPool } from '../../config/db.js';

export interface GdprPurgeResult {
  purgedPlayerIds: string[];
  cutoffIso: string;
}

export interface IGdprPurgeStore {
  deleteExpiredPlayers(cutoffIso: string): Promise<string[]>;
}

export class PostgresGdprPurgeStore implements IGdprPurgeStore {
  constructor(private readonly pool: Pool) {}

  async deleteExpiredPlayers(cutoffIso: string): Promise<string[]> {
    // ON DELETE CASCADE elimina save_slots, player_entitlements, billing_transactions,
    // faction_pledges, faction_contributions y coop_sessions asociados.
    const res = await this.pool.query<{ id: string }>(
      `DELETE FROM players
       WHERE deletion_requested_at IS NOT NULL
         AND deletion_requested_at <= $1::timestamptz
       RETURNING id`,
      [cutoffIso]
    );
    return res.rows.map((r) => String(r.id));
  }
}

export async function runGdprPurge(
  store: IGdprPurgeStore,
  retentionDays: number = 30,
  now: Date = new Date()
): Promise<GdprPurgeResult> {
  const safeDays = Math.max(0, retentionDays);
  const cutoffMs = now.getTime() - safeDays * 24 * 60 * 60 * 1000;
  const cutoffIso = new Date(cutoffMs).toISOString();
  const purgedPlayerIds = await store.deleteExpiredPlayers(cutoffIso);
  return { purgedPlayerIds, cutoffIso };
}

export function startGdprPurgeScheduler(
  store: IGdprPurgeStore,
  options: { retentionDays?: number; intervalMs?: number } = {}
): NodeJS.Timeout {
  const retentionDays = options.retentionDays ?? 30;
  const intervalMs = options.intervalMs ?? 6 * 60 * 60 * 1000; // cada 6 horas

  const timer = setInterval(() => {
    runGdprPurge(store, retentionDays)
      .then((res) => {
        if (res.purgedPlayerIds.length > 0) {
          console.log(
            `🧹 [GDPR Purge] Eliminadas definitivamente ${res.purgedPlayerIds.length} cuenta(s) vencida(s) antes de ${res.cutoffIso}.`
          );
        }
      })
      .catch((err) => {
        console.error('⚠️ [GDPR Purge] Error ejecutando purga programada:', err);
      });
  }, intervalMs);

  // Evitar bloquear apagado limpio del proceso Node
  timer.unref();
  return timer;
}

const isMain =
  process.argv[1] &&
  (process.argv[1].endsWith('gdpr-purge.job.ts') || process.argv[1].endsWith('gdpr-purge.job.js'));

if (isMain) {
  const retentionDays = Number(process.env.GDPR_RETENTION_DAYS ?? 30);
  runGdprPurge(new PostgresGdprPurgeStore(pgPool), retentionDays)
    .then((res) => {
      console.log(
        `✅ Purga GDPR ejecutada (corte ${res.cutoffIso}): ${res.purgedPlayerIds.length} cuenta(s) eliminada(s).`
      );
      return pgPool.end();
    })
    .catch((err) => {
      console.error('❌ Error en purga GDPR:', err);
      process.exit(1);
    });
}
