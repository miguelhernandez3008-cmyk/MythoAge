import type { Pool } from 'pg';
import { GOD_IDS, type GodId } from '../moiras/moiras.types.js';

export type ContributionSource = 'act_quest' | 'boss_kill' | 'coop_victory' | 'moiras_oath';

export interface FactionSeasonInfo {
  seasonId: string;
  seasonCode: string;
  title: string;
  endsAt: string;
}

export interface PlayerFactionPledge {
  seasonCode: string;
  playerId: string;
  godId: GodId;
  contributionPoints: number;
  pledgedAt: string;
}

export interface RedisSortedSetLike {
  isOpen: boolean;
  connect(): Promise<unknown>;
  zIncrBy(key: string, increment: number, member: string): Promise<number>;
  zScore(key: string, member: string): Promise<number | null>;
  zRangeWithScores?(
    key: string,
    min: number,
    max: number
  ): Promise<Array<{ value: string; score: number }>>;
}

export interface IFactionWarRepository {
  getActiveSeason(): Promise<FactionSeasonInfo>;
  getPledge(playerId: string): Promise<PlayerFactionPledge | null>;
  upsertPledge(playerId: string, godId: GodId): Promise<PlayerFactionPledge>;
  addContribution(params: {
    playerId: string;
    godId: GodId;
    sourceType: ContributionSource;
    points: number;
  }): Promise<{ updatedPledge: PlayerFactionPledge; godTotalPoints: number }>;
  getGodTotals(): Promise<Record<GodId, number>>;
}

export class InMemoryFactionWarRepository implements IFactionWarRepository {
  private readonly season: FactionSeasonInfo = {
    seasonId: '00000000-0000-0000-0000-000000000001',
    seasonCode: 'season_01_wrath_of_olympus',
    title: 'Temporada I: La Cólera del Olimpo',
    endsAt: new Date(Date.now() + 30 * 24 * 3600 * 1000).toISOString()
  };

  private readonly pledges = new Map<string, PlayerFactionPledge>();
  private readonly godTotals: Record<GodId, number> = Object.fromEntries(
    GOD_IDS.map((g) => [g, 0])
  ) as Record<GodId, number>;

  async getActiveSeason(): Promise<FactionSeasonInfo> {
    return this.season;
  }

  async getPledge(playerId: string): Promise<PlayerFactionPledge | null> {
    return this.pledges.get(playerId) ?? null;
  }

  async upsertPledge(playerId: string, godId: GodId): Promise<PlayerFactionPledge> {
    const existing = this.pledges.get(playerId);
    const pledge: PlayerFactionPledge = {
      seasonCode: this.season.seasonCode,
      playerId,
      godId,
      contributionPoints: existing?.contributionPoints ?? 0,
      pledgedAt: new Date().toISOString()
    };
    this.pledges.set(playerId, pledge);
    return pledge;
  }

  async addContribution(params: {
    playerId: string;
    godId: GodId;
    sourceType: ContributionSource;
    points: number;
  }): Promise<{ updatedPledge: PlayerFactionPledge; godTotalPoints: number }> {
    const existing = this.pledges.get(params.playerId);
    const nextPoints = (existing?.contributionPoints ?? 0) + params.points;
    const updatedPledge: PlayerFactionPledge = {
      seasonCode: this.season.seasonCode,
      playerId: params.playerId,
      godId: params.godId,
      contributionPoints: nextPoints,
      pledgedAt: existing?.pledgedAt ?? new Date().toISOString()
    };
    this.pledges.set(params.playerId, updatedPledge);
    this.godTotals[params.godId] = (this.godTotals[params.godId] ?? 0) + params.points;

    return {
      updatedPledge,
      godTotalPoints: this.godTotals[params.godId]
    };
  }

  async getGodTotals(): Promise<Record<GodId, number>> {
    return { ...this.godTotals };
  }
}

export class PostgresRedisFactionWarRepository implements IFactionWarRepository {
  constructor(
    private readonly pool: Pool,
    private readonly redis?: RedisSortedSetLike
  ) {}

  private redisKey(seasonCode: string): string {
    return `olympus:factions:${seasonCode}:standings`;
  }

  async getActiveSeason(): Promise<FactionSeasonInfo> {
    const res = await this.pool.query<{
      id: string;
      season_code: string;
      title: string;
      ends_at: Date;
    }>(
      `SELECT id, season_code, title, ends_at
       FROM faction_seasons
       WHERE is_active = TRUE
       ORDER BY starts_at DESC
       LIMIT 1`
    );

    const row = res.rows[0];
    if (!row) {
      throw new Error('No existe temporada activa de guerra de facciones.');
    }

    return {
      seasonId: row.id,
      seasonCode: row.season_code,
      title: row.title,
      endsAt: row.ends_at.toISOString()
    };
  }

  async getPledge(playerId: string): Promise<PlayerFactionPledge | null> {
    const season = await this.getActiveSeason();
    const res = await this.pool.query<{
      god_id: GodId;
      contribution_points: number;
      pledged_at: Date;
    }>(
      `SELECT god_id, contribution_points, pledged_at
       FROM faction_pledges
       WHERE season_id = $1 AND player_id = $2`,
      [season.seasonId, playerId]
    );

    const row = res.rows[0];
    if (!row) return null;

    return {
      seasonCode: season.seasonCode,
      playerId,
      godId: row.god_id,
      contributionPoints: row.contribution_points,
      pledgedAt: row.pledged_at.toISOString()
    };
  }

  async upsertPledge(playerId: string, godId: GodId): Promise<PlayerFactionPledge> {
    const season = await this.getActiveSeason();
    const res = await this.pool.query<{
      god_id: GodId;
      contribution_points: number;
      pledged_at: Date;
    }>(
      `INSERT INTO faction_pledges (season_id, player_id, god_id)
       VALUES ($1, $2, $3)
       ON CONFLICT (season_id, player_id)
       DO UPDATE SET god_id = EXCLUDED.god_id, updated_at = NOW()
       RETURNING god_id, contribution_points, pledged_at`,
      [season.seasonId, playerId, godId]
    );

    const row = res.rows[0]!;
    return {
      seasonCode: season.seasonCode,
      playerId,
      godId: row.god_id,
      contributionPoints: row.contribution_points,
      pledgedAt: row.pledged_at.toISOString()
    };
  }

  async addContribution(params: {
    playerId: string;
    godId: GodId;
    sourceType: ContributionSource;
    points: number;
  }): Promise<{ updatedPledge: PlayerFactionPledge; godTotalPoints: number }> {
    const season = await this.getActiveSeason();

    await this.pool.query(
      `INSERT INTO faction_contributions (season_id, player_id, god_id, source_type, points)
       VALUES ($1, $2, $3, $4, $5)`,
      [season.seasonId, params.playerId, params.godId, params.sourceType, params.points]
    );

    const pledgeRes = await this.pool.query<{
      god_id: GodId;
      contribution_points: number;
      pledged_at: Date;
    }>(
      `UPDATE faction_pledges
       SET contribution_points = contribution_points + $3, updated_at = NOW()
       WHERE season_id = $1 AND player_id = $2
       RETURNING god_id, contribution_points, pledged_at`,
      [season.seasonId, params.playerId, params.points]
    );

    let godTotalPoints = 0;
    if (this.redis) {
      try {
        if (!this.redis.isOpen) await this.redis.connect();
        godTotalPoints = await this.redis.zIncrBy(
          this.redisKey(season.seasonCode),
          params.points,
          params.godId
        );
      } catch {
        // Fallback transparente a agregación SQL si Redis no responde
      }
    }

    if (godTotalPoints === 0) {
      const sumRes = await this.pool.query<{ total: string }>(
        `SELECT COALESCE(SUM(points), 0)::text AS total
         FROM faction_contributions
         WHERE season_id = $1 AND god_id = $2`,
        [season.seasonId, params.godId]
      );
      godTotalPoints = Number(sumRes.rows[0]?.total ?? 0);
    }

    const row = pledgeRes.rows[0]!;
    return {
      updatedPledge: {
        seasonCode: season.seasonCode,
        playerId: params.playerId,
        godId: row.god_id,
        contributionPoints: row.contribution_points,
        pledgedAt: row.pledged_at.toISOString()
      },
      godTotalPoints
    };
  }

  async getGodTotals(): Promise<Record<GodId, number>> {
    const season = await this.getActiveSeason();
    const totals = Object.fromEntries(GOD_IDS.map((g) => [g, 0])) as Record<GodId, number>;
    const key = this.redisKey(season.seasonCode);

    // 1. Intentar lectura rápida desde Sorted Set de Redis
    if (this.redis?.zRangeWithScores) {
      try {
        if (!this.redis.isOpen) await this.redis.connect();
        const cached = await this.redis.zRangeWithScores(key, 0, -1);
        if (cached.length > 0) {
          for (const entry of cached) {
            if ((GOD_IDS as readonly string[]).includes(entry.value)) {
              totals[entry.value as GodId] = Number(entry.score);
            }
          }
          return totals;
        }
      } catch {
        // Fallback transparente a PostgreSQL si Redis no está disponible
      }
    }

    // 2. Fallback a PostgreSQL y calentamiento opcional de caché Redis
    const res = await this.pool.query<{ god_id: GodId; total: string }>(
      `SELECT god_id, COALESCE(SUM(points), 0)::text AS total
       FROM faction_contributions
       WHERE season_id = $1
       GROUP BY god_id`,
      [season.seasonId]
    );

    for (const row of res.rows) {
      totals[row.god_id] = Number(row.total);
    }
    return totals;
  }
}
