import { GOD_IDS, type GodId } from '../moiras/moiras.types.js';
import type {
  ContributionSource,
  FactionSeasonInfo,
  IFactionWarRepository,
  PlayerFactionPledge
} from './factions.repository.js';

export type FactionWarTier = 'neofito' | 'hoplita' | 'campeon' | 'arconte_divino';

export interface GodFactionStanding {
  rank: number;
  godId: GodId;
  totalPoints: number;
  sharePercent: number;
  leadingBlessingActive: boolean;
}

export interface FactionStandingsSnapshot {
  season: FactionSeasonInfo;
  totalGlobalPoints: number;
  standings: GodFactionStanding[];
}

export class FactionWarError extends Error {
  constructor(
    message: string,
    public readonly statusCode: number
  ) {
    super(message);
  }
}

export function resolveFactionTier(points: number): FactionWarTier {
  if (points >= 1500) return 'arconte_divino';
  if (points >= 600) return 'campeon';
  if (points >= 150) return 'hoplita';
  return 'neofito';
}

export class FactionWarService {
  private standingsListeners: Array<(snapshot: FactionStandingsSnapshot) => void> = [];

  constructor(private readonly repo: IFactionWarRepository) {}

  onStandingsUpdated(listener: (snapshot: FactionStandingsSnapshot) => void): void {
    this.standingsListeners.push(listener);
  }

  async getStandings(): Promise<FactionStandingsSnapshot> {
    const [season, totals] = await Promise.all([
      this.repo.getActiveSeason(),
      this.repo.getGodTotals()
    ]);

    const totalGlobalPoints = Object.values(totals).reduce((acc, v) => acc + v, 0);

    const sorted = [...GOD_IDS]
      .map((godId) => ({
        godId,
        totalPoints: totals[godId] ?? 0
      }))
      .sort((a, b) => b.totalPoints - a.totalPoints || a.godId.localeCompare(b.godId));

    const topPoints = sorted[0]?.totalPoints ?? 0;

    const standings: GodFactionStanding[] = sorted.map((entry, idx) => ({
      rank: idx + 1,
      godId: entry.godId,
      totalPoints: entry.totalPoints,
      sharePercent:
        totalGlobalPoints > 0
          ? Number(((entry.totalPoints / totalGlobalPoints) * 100).toFixed(2))
          : 0,
      leadingBlessingActive: idx === 0 && topPoints > 0
    }));

    return {
      season,
      totalGlobalPoints,
      standings
    };
  }

  async getPlayerStatus(playerId: string): Promise<{
    pledge: PlayerFactionPledge | null;
    tier: FactionWarTier;
  }> {
    const pledge = await this.repo.getPledge(playerId);
    return {
      pledge,
      tier: resolveFactionTier(pledge?.contributionPoints ?? 0)
    };
  }

  async pledgeToGod(playerId: string, godId: GodId): Promise<{
    pledge: PlayerFactionPledge;
    tier: FactionWarTier;
  }> {
    const existing = await this.repo.getPledge(playerId);
    if (existing && existing.godId !== godId && existing.contributionPoints > 0) {
      throw new FactionWarError(
        `No puedes abandonar la facción de "${existing.godId}" tras haber aportado puntos en la temporada activa.`,
        409
      );
    }

    const pledge = await this.repo.upsertPledge(playerId, godId);
    return {
      pledge,
      tier: resolveFactionTier(pledge.contributionPoints)
    };
  }

  async contribute(
    playerId: string,
    input: {
      sourceType: ContributionSource;
      basePoints: number;
      isCoopSession?: boolean;
      patronMatchesFaction?: boolean;
    }
  ): Promise<{
    awardedPoints: number;
    pledge: PlayerFactionPledge;
    tier: FactionWarTier;
    godTotalPoints: number;
  }> {
    const pledge = await this.repo.getPledge(playerId);
    if (!pledge) {
      throw new FactionWarError(
        'Debes jurar lealtad a un dios olímpico antes de aportar puntos a la guerra de facciones.',
        422
      );
    }

    const clampedBase = Math.max(5, Math.min(500, Math.round(input.basePoints)));
    const coopMult = input.isCoopSession ? 1.25 : 1.0;
    const patronMult = input.patronMatchesFaction ? 1.15 : 1.0;
    const awardedPoints = Math.round(clampedBase * coopMult * patronMult);

    const { updatedPledge, godTotalPoints } = await this.repo.addContribution({
      playerId,
      godId: pledge.godId,
      sourceType: input.sourceType,
      points: awardedPoints
    });

    const snapshot = await this.getStandings();
    for (const listener of this.standingsListeners) {
      listener(snapshot);
    }

    return {
      awardedPoints,
      pledge: updatedPledge,
      tier: resolveFactionTier(updatedPledge.contributionPoints),
      godTotalPoints
    };
  }
}
