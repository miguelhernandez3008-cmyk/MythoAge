import {
  GOD_IDS,
  type ApplyDecisionResult,
  type EndingRule,
  type GodId,
  type GodReputationMap,
  type HeroId,
  type MoirasChoiceOption,
  type MoirasCondition,
  type MoirasNarrativeNode,
  type MoirasState,
  type MoirasTree
} from './moiras.types.js';

export const DEFAULT_GOD_REPUTATION = 50;
export const MIN_GOD_REPUTATION = 0;
export const MAX_GOD_REPUTATION = 100;

export function createDefaultGodReputation(): GodReputationMap {
  return GOD_IDS.reduce((acc, godId) => {
    acc[godId] = DEFAULT_GOD_REPUTATION;
    return acc;
  }, {} as GodReputationMap);
}

export function createInitialMoirasState(entryNodeId: string): MoirasState {
  return {
    currentNodeId: entryNodeId,
    flags: [],
    lockedRoutes: [],
    deadAllies: [],
    godReputation: createDefaultGodReputation(),
    decisionHistory: []
  };
}

export function clampReputation(value: number): number {
  return Math.max(MIN_GOD_REPUTATION, Math.min(MAX_GOD_REPUTATION, Math.round(value)));
}

export function evaluateCondition(
  condition: MoirasCondition | undefined,
  state: MoirasState,
  heroId: HeroId
): boolean {
  if (!condition) return true;

  if (condition.allowedHeroes && !condition.allowedHeroes.includes(heroId)) {
    return false;
  }

  const flagSet = new Set(state.flags);
  if (condition.requiredFlags) {
    for (const flag of condition.requiredFlags) {
      if (!flagSet.has(flag)) return false;
    }
  }

  if (condition.forbiddenFlags) {
    for (const flag of condition.forbiddenFlags) {
      if (flagSet.has(flag)) return false;
    }
  }

  const lockedSet = new Set(state.lockedRoutes);
  if (condition.forbiddenLockedRoutes) {
    for (const route of condition.forbiddenLockedRoutes) {
      if (lockedSet.has(route)) return false;
    }
  }

  if (condition.minGodReputation) {
    for (const [god, minVal] of Object.entries(condition.minGodReputation) as [GodId, number][]) {
      if ((state.godReputation[god] ?? DEFAULT_GOD_REPUTATION) < minVal) {
        return false;
      }
    }
  }

  if (condition.maxGodReputation) {
    for (const [god, maxVal] of Object.entries(condition.maxGodReputation) as [GodId, number][]) {
      if ((state.godReputation[god] ?? DEFAULT_GOD_REPUTATION) > maxVal) {
        return false;
      }
    }
  }

  return true;
}

export function getNodeById(tree: MoirasTree, nodeId: string): MoirasNarrativeNode | undefined {
  return tree.nodes.find((n) => n.nodeId === nodeId);
}

export function getAvailableOptions(
  tree: MoirasTree,
  state: MoirasState,
  heroId: HeroId
): { node: MoirasNarrativeNode; availableOptions: MoirasChoiceOption[] } {
  const node = getNodeById(tree, state.currentNodeId);
  if (!node) {
    throw new Error(`Nodo narrativo no encontrado: "${state.currentNodeId}" en árbol "${tree.treeId}"`);
  }

  const availableOptions = node.options.filter((opt) =>
    evaluateCondition(opt.conditions, state, heroId)
  );

  return { node, availableOptions };
}

export function applyDecision(
  tree: MoirasTree,
  state: MoirasState,
  heroId: HeroId,
  optionId: string
): ApplyDecisionResult {
  if (tree.heroFilter && !tree.heroFilter.includes(heroId)) {
    throw new Error(`El árbol "${tree.treeId}" no está habilitado para el héroe "${heroId}".`);
  }

  const { node, availableOptions } = getAvailableOptions(tree, state, heroId);
  const chosen = node.options.find((o) => o.optionId === optionId);

  if (!chosen) {
    throw new Error(`Opción "${optionId}" no existe en nodo "${node.nodeId}".`);
  }

  if (!availableOptions.some((o) => o.optionId === optionId)) {
    throw new Error(`Opción "${optionId}" no cumple las condiciones narrativas actuales.`);
  }

  const flagSet = new Set(state.flags);
  const lockedSet = new Set(state.lockedRoutes);
  const deadAlliesSet = new Set(state.deadAllies);
  const nextReputation: GodReputationMap = { ...state.godReputation };

  const c = chosen.consequences;
  if (c) {
    for (const flag of c.setFlags ?? []) flagSet.add(flag);
    for (const flag of c.clearFlags ?? []) flagSet.delete(flag);
    // Rutas cerradas son irreversibles (UC-002): solo se agregan, nunca se eliminan
    for (const route of c.lockRoutes ?? []) lockedSet.add(route);
    for (const ally of c.allyPermadeath ?? []) deadAlliesSet.add(ally);

    if (c.godReputationDelta) {
      for (const [god, delta] of Object.entries(c.godReputationDelta) as [GodId, number][]) {
        const current = nextReputation[god] ?? DEFAULT_GOD_REPUTATION;
        nextReputation[god] = clampReputation(current + delta);
      }
    }
  }

  const nextState: MoirasState = {
    currentNodeId: chosen.nextNodeId ?? state.currentNodeId,
    flags: Array.from(flagSet),
    lockedRoutes: Array.from(lockedSet),
    deadAllies: Array.from(deadAlliesSet),
    godReputation: nextReputation,
    decisionHistory: [
      ...state.decisionHistory,
      {
        nodeId: node.nodeId,
        optionId: chosen.optionId,
        sequence: state.decisionHistory.length + 1
      }
    ]
  };

  return {
    nextState,
    reachedEndingId: c?.endingId ?? null,
    isTreeFinished: chosen.nextNodeId === null
  };
}

export function resolveEnding(
  state: MoirasState,
  heroId: HeroId,
  rules: EndingRule[]
): string | null {
  const ordered = [...rules].sort((a, b) => b.priority - a.priority);
  for (const rule of ordered) {
    if (evaluateCondition(rule.conditions, state, heroId)) {
      return rule.endingId;
    }
  }
  return null;
}
