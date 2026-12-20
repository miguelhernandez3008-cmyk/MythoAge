import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import {
  applyXpGain,
  calculateCombatDamage,
  computeDerivedHeroMetrics,
  resolveBossPhase,
  xpRequiredForNextLevel
} from '../src/modules/progression/progression.engine.js';
import type { BossDefinition } from '../src/modules/progression/progression.types.js';

describe('RPG Progression, Combat Math & Act I Bestiary', () => {
  it('escala XP monotónicamente hasta nivel 50 y otorga puntos de habilidad', () => {
    const lv1Need = xpRequiredForNextLevel(1);
    const lv10Need = xpRequiredForNextLevel(10);
    expect(lv1Need).toBe(145);
    expect(lv10Need).toBeGreaterThan(lv1Need);
    expect(xpRequiredForNextLevel(50)).toBe(0);

    const gain = applyXpGain(1, 0, 550);
    expect(gain.level).toBe(3);
    expect(gain.xp).toBe(22);
    expect(gain.levelsGained).toBe(2);
    expect(gain.skillPointsEarned).toBe(2);

    const capped = applyXpGain(49, 0, 999_999);
    expect(capped.level).toBe(50);
    expect(capped.xp).toBe(0);
  });

  it('calcula stats derivados por héroe, talentos desbloqueados y equipamiento exclusivo', () => {
    const baseHeracles = computeDerivedHeroMetrics('heracles', 1);
    const equippedHeracles = computeDerivedHeroMetrics(
      'heracles',
      15,
      ['fuerza_nemea_t1', 'fuerza_nemea_t2'],
      ['clava_olivo_nemea', 'piel_leon_nemea', 'arco_real_itaca'] // arco es exclusivo de odiseo -> ignorado
    );

    expect(equippedHeracles.stats.ATK).toBeGreaterThan(baseHeracles.stats.ATK + 40);
    expect(equippedHeracles.maxHp).toBeGreaterThan(baseHeracles.maxHp);
    expect(equippedHeracles.stats.INT).toBe(Math.round(8 + 0.7 * 14)); // sin bono del arco de Odiseo
  });

  it('aplica i-frames de esquiva, mitigación por DEF, daño divino y afinidad con dios patrón', () => {
    const attacker = computeDerivedHeroMetrics('aquiles', 20).stats;
    const defender = computeDerivedHeroMetrics('teseo', 20).stats;

    const dodged = calculateCombatDamage({
      attackerStats: attacker,
      defenderStats: defender,
      damageType: 'physical',
      scalingStat: 'ATK',
      powerMultiplier: 1.75,
      isDefenderInDodgeIFrames: true
    });
    expect(dodged.wasDodged).toBe(true);
    expect(dodged.finalDamage).toBe(0);

    const normalHit = calculateCombatDamage({
      attackerStats: attacker,
      defenderStats: defender,
      damageType: 'physical',
      scalingStat: 'ATK',
      powerMultiplier: 1.75,
      patronGodReputation: 50
    });

    const blessedCritHit = calculateCombatDamage({
      attackerStats: attacker,
      defenderStats: defender,
      damageType: 'hybrid',
      scalingStat: 'ATK',
      powerMultiplier: 1.75,
      isCritical: true,
      patronGodReputation: 95
    });

    expect(normalHit.finalDamage).toBeGreaterThan(0);
    expect(normalHit.mitigatedAmount).toBeGreaterThan(0);
    expect(blessedCritHit.finalDamage).toBeGreaterThan(normalHit.finalDamage);
  });

  it('transiciona fases de jefes del Acto I según porcentaje de HP y sirve catálogos REST', async () => {
    const bestiaryPath = resolve(import.meta.dirname, '../../docs/data/bestiary-act1.json');
    const bestiary = JSON.parse(readFileSync(bestiaryPath, 'utf8')) as { bosses: BossDefinition[] };
    const minotaur = bestiary.bosses.find((b) => b.bossId === 'minotauro_asterion')!;

    expect(resolveBossPhase(minotaur, 2800).phaseNumber).toBe(1);
    expect(resolveBossPhase(minotaur, 1500).phaseNumber).toBe(2);
    expect(resolveBossPhase(minotaur, 600).phaseNumber).toBe(3);

    const app = createApp({
      healthChecker: async () => ({ postgres: 'up', redis: 'up' })
    });

    const [progRes, itemsRes, bestiaryRes] = await Promise.all([
      request(app).get('/api/v1/catalog/progression'),
      request(app).get('/api/v1/catalog/items'),
      request(app).get('/api/v1/catalog/bestiary')
    ]);

    expect(progRes.status).toBe(200);
    expect(progRes.body.abilities).toHaveLength(24);
    expect(itemsRes.status).toBe(200);
    expect(itemsRes.body.items.length).toBeGreaterThanOrEqual(10);
    expect(bestiaryRes.status).toBe(200);
    expect(bestiaryRes.body.bosses).toHaveLength(3);
  });
});
