import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { createInitialMoirasState } from '../src/modules/moiras/moiras.engine.js';
import { MoirasService } from '../src/modules/moiras/moiras.service.js';
import type { HeroId, MoirasState } from '../src/modules/moiras/moiras.types.js';
import { resolveBossPhase } from '../src/modules/progression/progression.engine.js';

interface PlaythroughStep {
  treeId: string;
  options: string[];
}

function runCampaignPlaythrough(
  moiras: MoirasService,
  heroId: HeroId,
  steps: PlaythroughStep[]
): MoirasState {
  let state: MoirasState | null = null;

  for (const step of steps) {
    const tree = moiras.getTree(step.treeId);
    state = state
      ? { ...state, currentNodeId: tree.entryNodeId }
      : createInitialMoirasState(tree.entryNodeId);

    for (const optionId of step.options) {
      const res = moiras.decide(step.treeId, heroId, optionId, state);
      state = res.nextState;
    }
  }

  return state!;
}

describe('Phase 5 — Act II & Act III Content and Full 12 v1.0 Endings Reachability', () => {
  const moiras = new MoirasService();

  const endingScenarios: Array<{
    expectedEndingId: string;
    heroId: HeroId;
    steps: PlaythroughStep[];
  }> = [
    {
      expectedEndingId: 'ending_01_champion_of_olympus',
      heroId: 'teseo',
      steps: [
        { treeId: 'act1_prologue_altar', options: ['opt_oath_athena', 'opt_continue_athena'] },
        {
          treeId: 'act1_delphi_trials',
          options: ['opt_defend_sanctum_shield', 'opt_purify_nemea_altar', 'opt_finish_act1']
        },
        {
          treeId: 'act2_aegean_labyrinth',
          options: ['opt_spare_labyrinth_oracle', 'opt_kindle_hephaestus_beacons', 'opt_finish_act2']
        },
        {
          treeId: 'act3_olympus_summit',
          options: ['opt_seal_olympus_concord', 'opt_claim_olympian_apotheosis', 'opt_seal_v1_destiny']
        }
      ]
    },
    {
      expectedEndingId: 'ending_02_twilight_iconoclast',
      heroId: 'perseo',
      steps: [
        { treeId: 'act1_prologue_altar', options: ['opt_defy_gods', 'opt_continue_mortal'] },
        {
          treeId: 'act2_aegean_labyrinth',
          options: ['opt_claim_abyssal_trident_oath', 'opt_shatter_olympian_shrines', 'opt_finish_act2']
        },
        {
          treeId: 'act3_olympus_summit',
          options: ['opt_sever_moiras_loom', 'opt_break_divine_chains', 'opt_seal_v1_destiny']
        }
      ]
    },
    {
      expectedEndingId: 'ending_03_aegis_strategist',
      heroId: 'teseo',
      steps: [
        { treeId: 'act1_prologue_altar', options: ['opt_oath_athena', 'opt_continue_athena'] },
        {
          treeId: 'act2_aegean_labyrinth',
          options: ['opt_spare_labyrinth_oracle', 'opt_kindle_hephaestus_beacons', 'opt_finish_act2']
        },
        {
          treeId: 'act3_olympus_summit',
          options: ['opt_honor_mortal_covenant', 'opt_step_before_the_loom', 'opt_seal_v1_destiny']
        }
      ]
    },
    {
      expectedEndingId: 'ending_04_blood_avatar_of_ares',
      heroId: 'aquiles',
      steps: [
        { treeId: 'act1_prologue_altar', options: ['opt_oath_ares', 'opt_continue_ares'] },
        {
          treeId: 'act2_aegean_labyrinth',
          options: ['opt_consecrate_labyrinth_blood', 'opt_kindle_hephaestus_beacons', 'opt_finish_act2']
        },
        {
          treeId: 'act3_olympus_summit',
          options: ['opt_honor_mortal_covenant', 'opt_step_before_the_loom', 'opt_seal_v1_destiny']
        }
      ]
    },
    {
      expectedEndingId: 'ending_05_trident_lord_of_seas',
      heroId: 'jason',
      steps: [
        { treeId: 'act1_prologue_altar', options: ['opt_defy_gods', 'opt_continue_mortal'] },
        {
          treeId: 'act2_aegean_labyrinth',
          options: ['opt_claim_abyssal_trident_oath', 'opt_kindle_hephaestus_beacons', 'opt_finish_act2']
        },
        {
          treeId: 'act3_olympus_summit',
          options: ['opt_honor_mortal_covenant', 'opt_step_before_the_loom', 'opt_seal_v1_destiny']
        }
      ]
    },
    {
      expectedEndingId: 'ending_06_heracles_thirteenth_labor',
      heroId: 'heracles',
      steps: [
        { treeId: 'act1_prologue_altar', options: ['opt_defy_gods', 'opt_continue_mortal'] },
        {
          treeId: 'act1_delphi_trials',
          options: ['opt_defend_sanctum_shield', 'opt_heracles_vow_of_restraint', 'opt_finish_act1']
        },
        {
          treeId: 'act3_olympus_summit',
          options: ['opt_heracles_shoulder_sky', 'opt_step_before_the_loom', 'opt_seal_v1_destiny']
        }
      ]
    },
    {
      expectedEndingId: 'ending_07_achilles_unbroken_heel',
      heroId: 'aquiles',
      steps: [
        { treeId: 'act1_prologue_altar', options: ['opt_defy_gods', 'opt_continue_mortal'] },
        {
          treeId: 'act2_aegean_labyrinth',
          options: ['opt_spare_labyrinth_oracle', 'opt_achilles_shield_fleet', 'opt_finish_act2']
        },
        {
          treeId: 'act3_olympus_summit',
          options: ['opt_honor_mortal_covenant', 'opt_step_before_the_loom', 'opt_seal_v1_destiny']
        }
      ]
    },
    {
      expectedEndingId: 'ending_08_odysseus_golden_voyage',
      heroId: 'odiseo',
      steps: [
        { treeId: 'act1_prologue_altar', options: ['opt_defy_gods', 'opt_continue_mortal'] },
        {
          treeId: 'act2_aegean_labyrinth',
          options: ['opt_odysseus_reconcile_seas', 'opt_kindle_hephaestus_beacons', 'opt_finish_act2']
        },
        {
          treeId: 'act3_olympus_summit',
          options: ['opt_honor_mortal_covenant', 'opt_step_before_the_loom', 'opt_seal_v1_destiny']
        }
      ]
    },
    {
      expectedEndingId: 'ending_09_flame_of_hephaestus',
      heroId: 'jason',
      steps: [
        { treeId: 'act1_prologue_altar', options: ['opt_defy_gods', 'opt_continue_mortal'] },
        {
          treeId: 'act2_aegean_labyrinth',
          options: ['opt_spare_labyrinth_oracle', 'opt_kindle_hephaestus_beacons', 'opt_finish_act2']
        },
        {
          treeId: 'act3_olympus_summit',
          options: ['opt_honor_mortal_covenant', 'opt_step_before_the_loom', 'opt_seal_v1_destiny']
        }
      ]
    },
    {
      expectedEndingId: 'ending_10_oracle_weaver_of_apollo',
      heroId: 'perseo',
      steps: [
        { treeId: 'act1_prologue_altar', options: ['opt_defy_gods', 'opt_continue_mortal'] },
        {
          treeId: 'act2_aegean_labyrinth',
          options: ['opt_spare_labyrinth_oracle', 'opt_invoke_twin_archers', 'opt_finish_act2']
        },
        {
          treeId: 'act3_olympus_summit',
          options: ['opt_honor_mortal_covenant', 'opt_step_before_the_loom', 'opt_seal_v1_destiny']
        }
      ]
    },
    {
      expectedEndingId: 'ending_11_forsaken_oracle_hubris',
      heroId: 'jason',
      steps: [
        {
          treeId: 'act1_delphi_trials',
          options: ['opt_plunder_sacred_reliquary', 'opt_consume_forbidden_ichor', 'opt_trigger_forsaken_ending']
        }
      ]
    },
    {
      expectedEndingId: 'ending_12_wandering_myth_default',
      heroId: 'perseo',
      steps: [
        { treeId: 'act1_prologue_altar', options: ['opt_defy_gods', 'opt_continue_mortal'] },
        {
          treeId: 'act3_olympus_summit',
          options: ['opt_honor_mortal_covenant', 'opt_step_before_the_loom', 'opt_seal_v1_destiny']
        }
      ]
    }
  ];

  it('alcanza los 12 finales oficiales v1.0 mediante recorridos reales por los árboles Moiras de Actos I-III', () => {
    const reachedEndings = new Set<string>();

    for (const scenario of endingScenarios) {
      const finalState = runCampaignPlaythrough(moiras, scenario.heroId, scenario.steps);
      const resolved = moiras.resolveOfficialEnding(scenario.heroId, finalState);
      expect(resolved.endingId, `Falló ruta para ${scenario.expectedEndingId}`).toBe(
        scenario.expectedEndingId
      );
      reachedEndings.add(resolved.endingId!);
    }

    expect(reachedEndings.size).toBe(12);
  });

  it('sirve bestiarios, localizaciones ES/EN/PT y árboles Moiras de Actos II y III con fases de jefes válidas', async () => {
    const app = createApp();

    const [treesRes, act2Bestiary, act3Bestiary, act2Loc, act3Loc] = await Promise.all([
      request(app).get('/api/v1/moiras/trees'),
      request(app).get('/api/v1/catalog/bestiary/act2'),
      request(app).get('/api/v1/catalog/bestiary/act3'),
      request(app).get('/api/v1/catalog/localization/act2'),
      request(app).get('/api/v1/catalog/localization/act3')
    ]);

    expect(treesRes.status).toBe(200);
    const treeIds = (treesRes.body.trees as Array<{ treeId: string }>).map((t) => t.treeId);
    expect(treeIds).toEqual(
      expect.arrayContaining([
        'act1_prologue_altar',
        'act1_delphi_trials',
        'act2_aegean_labyrinth',
        'act3_olympus_summit'
      ])
    );

    expect(act2Bestiary.status).toBe(200);
    expect(act2Bestiary.body.act).toBe(2);
    expect(act2Bestiary.body.bosses).toHaveLength(3);

    expect(act3Bestiary.status).toBe(200);
    expect(act3Bestiary.body.act).toBe(3);
    expect(act3Bestiary.body.bosses).toHaveLength(3);

    // Verificar transición a Fase 3 del jefe final Eco de Cronos (HP al 20%)
    const cronos = act3Bestiary.body.bosses.find((b: { bossId: string }) => b.bossId === 'eco_de_cronos');
    expect(cronos).toBeDefined();
    const cronosPhase3 = resolveBossPhase(cronos, cronos.hp * 0.2);
    expect(cronosPhase3.phaseNumber).toBe(3);
    expect(cronosPhase3.attackMultiplier).toBe(1.6);

    expect(act2Loc.status).toBe(200);
    expect(act2Loc.body.locales).toEqual(['es', 'en', 'pt']);
    expect(act3Loc.status).toBe(200);
    expect(act3Loc.body.locales).toEqual(['es', 'en', 'pt']);
  });
});
