export const GOD_IDS = [
  'zeus',
  'hera',
  'poseidon',
  'demeter',
  'atenea',
  'apolo',
  'artemisa',
  'ares',
  'afrodita',
  'hefesto',
  'hermes',
  'dioniso'
] as const;

export type GodId = (typeof GOD_IDS)[number];

export const HERO_IDS = [
  'heracles',
  'aquiles',
  'perseo',
  'teseo',
  'odiseo',
  'jason'
] as const;

export type HeroId = (typeof HERO_IDS)[number];

export type GodReputationMap = Record<GodId, number>;

export interface MoirasCondition {
  requiredFlags?: string[];
  forbiddenFlags?: string[];
  forbiddenLockedRoutes?: string[];
  minGodReputation?: Partial<Record<GodId, number>>;
  maxGodReputation?: Partial<Record<GodId, number>>;
  allowedHeroes?: HeroId[];
}

export interface MoirasConsequence {
  setFlags?: string[];
  clearFlags?: string[];
  lockRoutes?: string[];
  godReputationDelta?: Partial<Record<GodId, number>>;
  allyPermadeath?: string[];
  endingId?: string;
}

export interface MoirasChoiceOption {
  optionId: string;
  textKey: string;
  nextNodeId: string | null;
  conditions?: MoirasCondition;
  consequences?: MoirasConsequence;
}

export interface MoirasNarrativeNode {
  nodeId: string;
  type: 'dialogue' | 'critical_decision' | 'oracle' | 'ending';
  speakerKey: string;
  dialogueKey: string;
  options: MoirasChoiceOption[];
}

export interface MoirasTree {
  version: string;
  treeId: string;
  act: number;
  heroFilter?: HeroId[];
  entryNodeId: string;
  nodes: MoirasNarrativeNode[];
}

export interface DecisionRecord {
  nodeId: string;
  optionId: string;
  sequence: number;
}

export interface MoirasState {
  currentNodeId: string;
  flags: string[];
  lockedRoutes: string[];
  deadAllies: string[];
  godReputation: GodReputationMap;
  decisionHistory: DecisionRecord[];
}

export interface EndingRule {
  endingId: string;
  priority: number;
  conditions: MoirasCondition;
}

export interface ApplyDecisionResult {
  nextState: MoirasState;
  reachedEndingId: string | null;
  isTreeFinished: boolean;
}
