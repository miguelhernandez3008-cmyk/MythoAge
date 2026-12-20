import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import {
  applyDecision,
  createInitialMoirasState,
  getAvailableOptions,
  resolveEnding
} from '../src/modules/moiras/moiras.engine.js';
import type { EndingRule, MoirasTree } from '../src/modules/moiras/moiras.types.js';

const sampleTreePath = resolve(
  import.meta.dirname,
  '../../docs/data/sample-act1-prologue.moiras.json'
);
const sampleTree = JSON.parse(readFileSync(sampleTreePath, 'utf8')) as MoirasTree;

describe('Moiras Engine — Narrativa Dinámica y Reputación Olímpica', () => {
  it('inicializa los 12 dioses olímpicos en reputación 50', () => {
    const state = createInitialMoirasState(sampleTree.entryNodeId);
    expect(Object.keys(state.godReputation)).toHaveLength(12);
    expect(state.godReputation.zeus).toBe(50);
    expect(state.godReputation.atenea).toBe(50);
    expect(state.godReputation.ares).toBe(50);
  });

  it('aplica consecuencias de decisión crítica, modifica reputación y bloquea rutas irreversiblemente', () => {
    const initial = createInitialMoirasState(sampleTree.entryNodeId);
    const { availableOptions } = getAvailableOptions(sampleTree, initial, 'odiseo');
    expect(availableOptions).toHaveLength(3);

    const step1 = applyDecision(sampleTree, initial, 'odiseo', 'opt_oath_athena');
    expect(step1.isTreeFinished).toBe(false);
    expect(step1.nextState.currentNodeId).toBe('node_athena_blessing');
    expect(step1.nextState.flags).toContain('swore_wisdom_oath');
    expect(step1.nextState.lockedRoutes).toContain('route_blood_of_ares');
    expect(step1.nextState.godReputation.atenea).toBe(65);
    expect(step1.nextState.godReputation.ares).toBe(40);
    expect(step1.nextState.decisionHistory).toEqual([
      { nodeId: 'node_altar_arrival', optionId: 'opt_oath_athena', sequence: 1 }
    ]);

    const step2 = applyDecision(sampleTree, step1.nextState, 'odiseo', 'opt_continue_athena');
    expect(step2.isTreeFinished).toBe(true);
    expect(step2.nextState.decisionHistory).toHaveLength(2);
  });

  it('hace clamp de reputación en [0, 100] y evalúa condiciones de ruta bloqueada y héroe', () => {
    const customTree: MoirasTree = {
      version: '1.0.0',
      treeId: 'test_clamp_and_locks',
      act: 1,
      entryNodeId: 'n1',
      nodes: [
        {
          nodeId: 'n1',
          type: 'dialogue',
          speakerKey: 'god.zeus',
          dialogueKey: 'd1',
          options: [
            {
              optionId: 'opt_huge_favor',
              textKey: 't1',
              nextNodeId: 'n2',
              consequences: {
                godReputationDelta: { zeus: 80, poseidon: -90 },
                lockRoutes: ['route_sea_pact'],
                allyPermadeath: ['patroclo']
              }
            }
          ]
        },
        {
          nodeId: 'n2',
          type: 'dialogue',
          speakerKey: 'god.poseidon',
          dialogueKey: 'd2',
          options: [
            {
              optionId: 'opt_blocked_by_lock',
              textKey: 't2',
              nextNodeId: null,
              conditions: { forbiddenLockedRoutes: ['route_sea_pact'] }
            },
            {
              optionId: 'opt_only_aquiles',
              textKey: 't3',
              nextNodeId: null,
              conditions: { allowedHeroes: ['aquiles'], minGodReputation: { zeus: 90 } }
            }
          ]
        }
      ]
    };

    const s0 = createInitialMoirasState('n1');
    const s1 = applyDecision(customTree, s0, 'aquiles', 'opt_huge_favor').nextState;

    expect(s1.godReputation.zeus).toBe(100);
    expect(s1.godReputation.poseidon).toBe(0);
    expect(s1.deadAllies).toContain('patroclo');

    const forAquiles = getAvailableOptions(customTree, s1, 'aquiles').availableOptions;
    expect(forAquiles.map((o) => o.optionId)).toEqual(['opt_only_aquiles']);

    const forHeracles = getAvailableOptions(customTree, s1, 'heracles').availableOptions;
    expect(forHeracles).toHaveLength(0);

    expect(() => applyDecision(customTree, s1, 'aquiles', 'opt_blocked_by_lock')).toThrow();
  });

  it('resuelve el final correcto según prioridad, flags y reputación divina', () => {
    const initial = createInitialMoirasState(sampleTree.entryNodeId);
    const afterAthena = applyDecision(sampleTree, initial, 'perseo', 'opt_oath_athena').nextState;

    const endingRules: EndingRule[] = [
      {
        endingId: 'ending_mortal_default',
        priority: 1,
        conditions: {}
      },
      {
        endingId: 'ending_champion_of_athena',
        priority: 10,
        conditions: {
          requiredFlags: ['swore_wisdom_oath'],
          minGodReputation: { atenea: 60 }
        }
      }
    ];

    expect(resolveEnding(afterAthena, 'perseo', endingRules)).toBe('ending_champion_of_athena');
    expect(resolveEnding(initial, 'perseo', endingRules)).toBe('ending_mortal_default');
  });

  it('expone API /api/v1/moiras, recorre act1_delphi_trials y resuelve los 12 finales oficiales v1.0', async () => {
    const app = createApp({
      healthChecker: async () => ({ postgres: 'up', redis: 'up' })
    });

    const treesRes = await request(app).get('/api/v1/moiras/trees');
    expect(treesRes.status).toBe(200);
    expect(treesRes.body.trees.length).toBeGreaterThanOrEqual(2);

    // Ruta de hubris -> final prematuro ending_11_forsaken_oracle_hubris
    const step1 = await request(app).post('/api/v1/moiras/decide').send({
      treeId: 'act1_delphi_trials',
      heroId: 'aquiles',
      optionId: 'opt_plunder_sacred_reliquary'
    });
    expect(step1.status).toBe(200);
    expect(step1.body.nextState.deadAllies).toContain('ally_kyros_scout');

    const step2 = await request(app).post('/api/v1/moiras/decide').send({
      treeId: 'act1_delphi_trials',
      heroId: 'aquiles',
      optionId: 'opt_consume_forbidden_ichor',
      state: step1.body.nextState
    });
    expect(step2.status).toBe(200);

    const step3 = await request(app).post('/api/v1/moiras/decide').send({
      treeId: 'act1_delphi_trials',
      heroId: 'aquiles',
      optionId: 'opt_trigger_forsaken_ending',
      state: step2.body.nextState
    });
    expect(step3.status).toBe(200);
    expect(step3.body.isTreeFinished).toBe(true);
    expect(step3.body.reachedEndingId).toBe('ending_11_forsaken_oracle_hubris');
    expect(step3.body.endingDetails.category).toBe('tragic_hubris');

    // Verificar opción exclusiva de Heracles en node_oracle_prophecy y resolución de final secreto #6
    const heraclesStep1 = await request(app).post('/api/v1/moiras/decide').send({
      treeId: 'act1_delphi_trials',
      heroId: 'heracles',
      optionId: 'opt_defend_sanctum_shield'
    });
    const evalHeracles = await request(app).post('/api/v1/moiras/evaluate').send({
      treeId: 'act1_delphi_trials',
      heroId: 'heracles',
      state: heraclesStep1.body.nextState
    });
    expect(
      evalHeracles.body.availableOptions.some(
        (o: { optionId: string }) => o.optionId === 'opt_heracles_vow_of_restraint'
      )
    ).toBe(true);

    const heraclesStep2 = await request(app).post('/api/v1/moiras/decide').send({
      treeId: 'act1_delphi_trials',
      heroId: 'heracles',
      optionId: 'opt_heracles_vow_of_restraint',
      state: heraclesStep1.body.nextState
    });
    expect(heraclesStep2.status).toBe(200);

    const resolveRes = await request(app).post('/api/v1/moiras/resolve-ending').send({
      heroId: 'heracles',
      state: heraclesStep2.body.nextState
    });
    expect(resolveRes.status).toBe(200);
    expect(resolveRes.body.endingId).toBe('ending_06_heracles_thirteenth_labor');
  });
});
