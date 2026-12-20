import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import {
  applyDecision,
  createInitialMoirasState,
  getAvailableOptions,
  resolveEnding
} from './moiras.engine.js';
import type {
  ApplyDecisionResult,
  EndingRule,
  HeroId,
  MoirasChoiceOption,
  MoirasNarrativeNode,
  MoirasState,
  MoirasTree
} from './moiras.types.js';

const dataDir = resolve(import.meta.dirname, '../../../../docs/data');

export interface OfficialEnding extends EndingRule {
  category: string;
  title: { es: string; en: string; pt: string };
  summary: { es: string; en: string; pt: string };
}

export class MoirasError extends Error {
  constructor(
    message: string,
    public readonly statusCode: number
  ) {
    super(message);
  }
}

export class MoirasService {
  private readonly trees = new Map<string, MoirasTree>();
  private readonly endings: OfficialEnding[];

  constructor() {
    const files = readdirSync(dataDir).filter((f) => f.endsWith('.moiras.json'));
    for (const file of files) {
      const tree = JSON.parse(readFileSync(join(dataDir, file), 'utf8')) as MoirasTree;
      this.trees.set(tree.treeId, tree);
    }

    const endingsDoc = JSON.parse(readFileSync(join(dataDir, 'endings.json'), 'utf8')) as {
      endings: OfficialEnding[];
    };
    this.endings = endingsDoc.endings;
  }

  listTrees() {
    return Array.from(this.trees.values()).map((t) => ({
      treeId: t.treeId,
      version: t.version,
      act: t.act,
      entryNodeId: t.entryNodeId,
      heroFilter: t.heroFilter ?? null,
      nodeCount: t.nodes.length
    }));
  }

  getTree(treeId: string): MoirasTree {
    const tree = this.trees.get(treeId);
    if (!tree) {
      throw new MoirasError(`Árbol narrativo "${treeId}" no encontrado.`, 404);
    }
    return tree;
  }

  listEndings(): OfficialEnding[] {
    return this.endings;
  }

  evaluateNode(
    treeId: string,
    heroId: HeroId,
    state?: MoirasState
  ): { state: MoirasState; node: MoirasNarrativeNode; availableOptions: MoirasChoiceOption[] } {
    const tree = this.getTree(treeId);
    if (tree.heroFilter && !tree.heroFilter.includes(heroId)) {
      throw new MoirasError(`El árbol "${treeId}" no está disponible para "${heroId}".`, 422);
    }
    const effectiveState = state ?? createInitialMoirasState(tree.entryNodeId);
    try {
      const { node, availableOptions } = getAvailableOptions(tree, effectiveState, heroId);
      return { state: effectiveState, node, availableOptions };
    } catch (err) {
      throw new MoirasError((err as Error).message, 400);
    }
  }

  decide(
    treeId: string,
    heroId: HeroId,
    optionId: string,
    state?: MoirasState
  ): ApplyDecisionResult & { endingDetails: OfficialEnding | null } {
    const tree = this.getTree(treeId);
    const effectiveState = state ?? createInitialMoirasState(tree.entryNodeId);

    try {
      const result = applyDecision(tree, effectiveState, heroId, optionId);
      const endingDetails = result.reachedEndingId
        ? (this.endings.find((e) => e.endingId === result.reachedEndingId) ?? null)
        : null;
      return { ...result, endingDetails };
    } catch (err) {
      throw new MoirasError((err as Error).message, 422);
    }
  }

  resolveOfficialEnding(heroId: HeroId, state: MoirasState): {
    endingId: string | null;
    ending: OfficialEnding | null;
  } {
    const endingId = resolveEnding(state, heroId, this.endings);
    const ending = endingId ? (this.endings.find((e) => e.endingId === endingId) ?? null) : null;
    return { endingId, ending };
  }
}
