import { describe, expect, it } from 'vitest';
import { runGdprPurge, type IGdprPurgeStore } from '../src/modules/auth/gdpr-purge.job.js';

describe('GDPR Deferred Account Purge Job', () => {
  it('elimina solo cuentas cuya solicitud GDPR superó la ventana de retención', async () => {
    const records = [
      { id: 'player_old', deletionRequestedAt: '2026-10-01T00:00:00.000Z' },
      { id: 'player_recent', deletionRequestedAt: '2026-12-20T00:00:00.000Z' },
      { id: 'player_active', deletionRequestedAt: null }
    ];

    const fakeStore: IGdprPurgeStore = {
      async deleteExpiredPlayers(cutoffIso: string) {
        const deleted: string[] = [];
        for (const r of records) {
          if (r.deletionRequestedAt && r.deletionRequestedAt <= cutoffIso) {
            deleted.push(r.id);
          }
        }
        return deleted;
      }
    };

    const now = new Date('2026-12-30T00:00:00.000Z');
    const result = await runGdprPurge(fakeStore, 30, now);

    expect(result.cutoffIso).toBe('2026-11-30T00:00:00.000Z');
    expect(result.purgedPlayerIds).toEqual(['player_old']);
  });
});
