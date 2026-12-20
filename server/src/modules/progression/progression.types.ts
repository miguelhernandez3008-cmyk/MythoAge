import type { HeroId } from '../moiras/moiras.types.js';

export type StatKey = 'ATK' | 'DEF' | 'AGI' | 'INT' | 'DIV';

export type HeroStats = Record<StatKey, number>;

export type HeroArchetype =
  | 'brawler_tank'
  | 'duelist_vanguard'
  | 'agile_slayer'
  | 'tactical_fighter'
  | 'ranged_strategist'
  | 'commander_hybrid';

export type AbilitySlot = 'primary' | 'secondary' | 'mobility' | 'ultimate';
export type DamageType = 'physical' | 'divine' | 'hybrid' | 'utility';

export interface AbilityDefinition {
  abilityId: string;
  heroId: HeroId;
  slot: AbilitySlot;
  damageType: DamageType;
  scalingStat: StatKey;
  powerMultiplier: number;
  cooldownSeconds: number;
  divineCost: number;
  statusEffect: string | null;
}

export interface SkillNodeDefinition {
  skillId: string;
  tier: 1 | 2 | 3;
  requiredLevel: number;
  statBonuses: Partial<HeroStats>;
}

export interface SkillBranchDefinition {
  branchId: string;
  heroId: HeroId;
  nodes: SkillNodeDefinition[];
}

export interface ItemDefinition {
  itemId: string;
  slot: 'weapon' | 'armor' | 'relic' | 'consumable';
  rarity: 'comun' | 'raro' | 'epico' | 'legendario' | 'divino';
  allowedHeroes?: HeroId[];
  statBonuses: Partial<HeroStats>;
  healAmount?: number;
}

export interface BossPhaseDefinition {
  phaseNumber: number;
  hpThresholdPercent: number;
  attackMultiplier: number;
  defenseMultiplier: number;
  patterns: string[];
  arenaHazard: string | null;
}

export interface BossDefinition {
  bossId: string;
  level: number;
  hp: number;
  stats: HeroStats;
  xpReward: number;
  guaranteedDropItemId: string;
  phases: BossPhaseDefinition[];
}

export interface DerivedCombatMetrics {
  stats: HeroStats;
  maxHp: number;
  maxDivineEnergy: number;
  critChance: number;
  critMultiplier: number;
}

export interface XpGainResult {
  level: number;
  xp: number;
  levelsGained: number;
  skillPointsEarned: number;
}

export interface DamageCalculationInput {
  attackerStats: HeroStats;
  defenderStats: HeroStats;
  damageType: DamageType;
  scalingStat: StatKey;
  powerMultiplier: number;
  isCritical?: boolean;
  isDefenderInDodgeIFrames?: boolean;
  patronGodReputation?: number; // 0-100, neutral 50
}

export interface DamageCalculationResult {
  finalDamage: number;
  mitigatedAmount: number;
  wasDodged: boolean;
  isCritical: boolean;
}
