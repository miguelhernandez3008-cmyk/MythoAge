import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import type { HeroId } from '../moiras/moiras.types.js';
import type {
  BossDefinition,
  BossPhaseDefinition,
  DamageCalculationInput,
  DamageCalculationResult,
  DerivedCombatMetrics,
  HeroArchetype,
  HeroStats,
  ItemDefinition,
  SkillBranchDefinition,
  StatKey,
  XpGainResult
} from './progression.types.js';

const dataDir = resolve(import.meta.dirname, '../../../../docs/data');

interface HeroCatalogEntry {
  heroId: HeroId;
  archetype: HeroArchetype;
  baseStats: HeroStats;
}

interface ProgressionConfig {
  maxLevel: number;
  xpCurve: { baseXp: number; exponent: number; linearStep: number };
  combatConstants: {
    baseHp: number;
    hpPerDef: number;
    hpPerLevel: number;
    baseDivineEnergy: number;
    divineEnergyPerDiv: number;
    defenseMitigationConstant: number;
    baseCritChance: number;
    critChancePerAgi: number;
    maxCritChance: number;
    baseCritMultiplier: number;
    critMultiplierPerInt: number;
  };
  archetypeGrowthPerLevel: Record<HeroArchetype, HeroStats>;
  skillBranches: SkillBranchDefinition[];
}

const STAT_KEYS: readonly StatKey[] = ['ATK', 'DEF', 'AGI', 'INT', 'DIV'] as const;

let cachedHeroes: Map<HeroId, HeroCatalogEntry> | null = null;
let cachedProgression: ProgressionConfig | null = null;
let cachedItems: Map<string, ItemDefinition> | null = null;

function loadCatalogs() {
  if (!cachedHeroes) {
    const raw = JSON.parse(readFileSync(join(dataDir, 'heroes.json'), 'utf8')) as {
      heroes: HeroCatalogEntry[];
    };
    cachedHeroes = new Map(raw.heroes.map((h) => [h.heroId, h]));
  }
  if (!cachedProgression) {
    cachedProgression = JSON.parse(
      readFileSync(join(dataDir, 'progression.json'), 'utf8')
    ) as ProgressionConfig;
  }
  if (!cachedItems) {
    const raw = JSON.parse(readFileSync(join(dataDir, 'items.json'), 'utf8')) as {
      items: ItemDefinition[];
    };
    cachedItems = new Map(raw.items.map((item) => [item.itemId, item]));
  }
  return {
    heroes: cachedHeroes,
    progression: cachedProgression,
    items: cachedItems
  };
}

export function xpRequiredForNextLevel(level: number): number {
  const { progression } = loadCatalogs();
  if (level < 1 || level >= progression.maxLevel) return 0;
  const { baseXp, exponent, linearStep } = progression.xpCurve;
  return Math.round(baseXp * Math.pow(level, exponent) + linearStep * level);
}

export function applyXpGain(currentLevel: number, currentXp: number, gainedXp: number): XpGainResult {
  const { progression } = loadCatalogs();
  if (gainedXp < 0) {
    throw new Error('La experiencia ganada no puede ser negativa.');
  }

  let level = Math.max(1, Math.min(progression.maxLevel, Math.floor(currentLevel)));
  let xp = Math.max(0, Math.floor(currentXp)) + Math.floor(gainedXp);
  let levelsGained = 0;

  while (level < progression.maxLevel) {
    const needed = xpRequiredForNextLevel(level);
    if (xp < needed) break;
    xp -= needed;
    level += 1;
    levelsGained += 1;
  }

  if (level >= progression.maxLevel) {
    xp = 0;
  }

  return {
    level,
    xp,
    levelsGained,
    skillPointsEarned: levelsGained
  };
}

export function computeDerivedHeroMetrics(
  heroId: HeroId,
  level: number,
  unlockedSkillIds: string[] = [],
  equippedItemIds: string[] = []
): DerivedCombatMetrics {
  const { heroes, progression, items } = loadCatalogs();
  const hero = heroes.get(heroId);
  if (!hero) {
    throw new Error(`Héroe desconocido: ${heroId}`);
  }

  const clampedLevel = Math.max(1, Math.min(progression.maxLevel, Math.floor(level)));
  const levelsAboveOne = clampedLevel - 1;
  const growth = progression.archetypeGrowthPerLevel[hero.archetype];

  const stats: HeroStats = {
    ATK: Math.round(hero.baseStats.ATK + growth.ATK * levelsAboveOne),
    DEF: Math.round(hero.baseStats.DEF + growth.DEF * levelsAboveOne),
    AGI: Math.round(hero.baseStats.AGI + growth.AGI * levelsAboveOne),
    INT: Math.round(hero.baseStats.INT + growth.INT * levelsAboveOne),
    DIV: Math.round(hero.baseStats.DIV + growth.DIV * levelsAboveOne)
  };

  // Aplicar nodos de talentos desbloqueados válidos para el héroe y su nivel
  const heroBranches = progression.skillBranches.filter((b) => b.heroId === heroId);
  const skillMap = new Map(heroBranches.flatMap((b) => b.nodes.map((n) => [n.skillId, n])));

  for (const skillId of new Set(unlockedSkillIds)) {
    const node = skillMap.get(skillId);
    if (!node || clampedLevel < node.requiredLevel) continue;
    for (const key of STAT_KEYS) {
      stats[key] += node.statBonuses[key] ?? 0;
    }
  }

  // Aplicar equipamiento compatible con el héroe
  for (const itemId of equippedItemIds) {
    const item = items.get(itemId);
    if (!item || item.slot === 'consumable') continue;
    if (item.allowedHeroes && !item.allowedHeroes.includes(heroId)) continue;
    for (const key of STAT_KEYS) {
      stats[key] += item.statBonuses[key] ?? 0;
    }
  }

  const c = progression.combatConstants;
  const maxHp = Math.round(c.baseHp + stats.DEF * c.hpPerDef + clampedLevel * c.hpPerLevel);
  const maxDivineEnergy = Math.round(c.baseDivineEnergy + stats.DIV * c.divineEnergyPerDiv);
  const critChance = Math.min(c.maxCritChance, c.baseCritChance + stats.AGI * c.critChancePerAgi);
  const critMultiplier = c.baseCritMultiplier + stats.INT * c.critMultiplierPerInt;

  return {
    stats,
    maxHp,
    maxDivineEnergy,
    critChance: Number(critChance.toFixed(4)),
    critMultiplier: Number(critMultiplier.toFixed(4))
  };
}

export function calculateCombatDamage(input: DamageCalculationInput): DamageCalculationResult {
  const { progression } = loadCatalogs();

  if (input.isDefenderInDodgeIFrames) {
    return {
      finalDamage: 0,
      mitigatedAmount: 0,
      wasDodged: true,
      isCritical: false
    };
  }

  if (input.damageType === 'utility' || input.powerMultiplier <= 0) {
    return {
      finalDamage: 0,
      mitigatedAmount: 0,
      wasDodged: false,
      isCritical: false
    };
  }

  const primaryStatValue = input.attackerStats[input.scalingStat];
  const divineBonus =
    input.damageType === 'divine'
      ? input.attackerStats.DIV * 0.45
      : input.damageType === 'hybrid'
        ? input.attackerStats.DIV * 0.25
        : 0;

  const rep = input.patronGodReputation ?? 50;
  // Reputación con el dios patrón: [-10%, +15%] según afinidad [0..100]
  const reputationModifier = rep >= 50 ? 1 + ((rep - 50) / 50) * 0.15 : 1 - ((50 - rep) / 50) * 0.1;

  const rawPower = (primaryStatValue * 4.5 + divineBonus * 3.0) * input.powerMultiplier * reputationModifier;

  const c = progression.combatConstants;
  // Daño divino ignora 40% de DEF física; híbrido ignora 20%
  const effectiveDef =
    input.damageType === 'divine'
      ? input.defenderStats.DEF * 0.6
      : input.damageType === 'hybrid'
        ? input.defenderStats.DEF * 0.8
        : input.defenderStats.DEF;

  const mitigationRatio = effectiveDef / (effectiveDef + c.defenseMitigationConstant);
  const afterDef = rawPower * (1 - mitigationRatio);

  const isCritical = Boolean(input.isCritical);
  const critMult = isCritical
    ? c.baseCritMultiplier + input.attackerStats.INT * c.critMultiplierPerInt
    : 1.0;

  const finalDamage = Math.max(1, Math.round(afterDef * critMult));
  const unmitigatedDamage = Math.max(1, Math.round(rawPower * critMult));

  return {
    finalDamage,
    mitigatedAmount: Math.max(0, unmitigatedDamage - finalDamage),
    wasDodged: false,
    isCritical
  };
}

export function resolveBossPhase(boss: BossDefinition, currentHp: number): BossPhaseDefinition {
  const clampedHp = Math.max(0, Math.min(boss.hp, currentHp));
  const hpPercent = (clampedHp / boss.hp) * 100;

  // Ordenar fases de menor umbral a mayor umbral y elegir la fase más avanzada alcanzada
  const sorted = [...boss.phases].sort((a, b) => a.hpThresholdPercent - b.hpThresholdPercent);
  for (const phase of sorted) {
    if (hpPercent <= phase.hpThresholdPercent) {
      return phase;
    }
  }

  return sorted[sorted.length - 1]!;
}
