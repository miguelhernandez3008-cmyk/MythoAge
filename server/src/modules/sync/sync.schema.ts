import { z } from 'zod';
import { HERO_IDS } from '../moiras/moiras.types.js';

const repScore = z.number().int().min(0).max(100);

export const godReputationSchema = z.object({
  zeus: repScore,
  hera: repScore,
  poseidon: repScore,
  demeter: repScore,
  atenea: repScore,
  apolo: repScore,
  artemisa: repScore,
  ares: repScore,
  afrodita: repScore,
  hefesto: repScore,
  hermes: repScore,
  dioniso: repScore
});

export const entitlementsSchema = z.object({
  unlockedDlcs: z.array(z.string()).default([]),
  discoveredEndings: z.array(z.string()).default([]),
  achievements: z.array(z.string()).default([])
});

export const savePushPayloadSchema = z.object({
  schemaVersion: z.string().regex(/^\d+\.\d+\.\d+$/),
  baseRevision: z.number().int().min(0),
  deviceId: z.string().min(1),
  platform: z.enum(['android', 'ios', 'pc']),
  resolution: z.enum(['keep_client']).optional(),
  hero: z.object({
    heroId: z.enum(HERO_IDS),
    level: z.number().int().min(1).max(50),
    xp: z.number().int().min(0),
    act: z.number().int().min(1).max(5),
    stats: z.object({
      ATK: z.number().int().min(1),
      DEF: z.number().int().min(1),
      AGI: z.number().int().min(1),
      INT: z.number().int().min(1),
      DIV: z.number().int().min(1)
    }),
    unlockedSkills: z.array(z.string())
  }),
  moirasState: z.object({
    currentNodeId: z.string(),
    flags: z.array(z.string()),
    lockedRoutes: z.array(z.string()),
    deadAllies: z.array(z.string()).default([]),
    godReputation: godReputationSchema,
    decisionHistory: z.array(
      z.object({
        nodeId: z.string(),
        optionId: z.string(),
        sequence: z.number().int().min(1)
      })
    )
  }),
  inventory: z.object({
    maxSlots: z.number().int().min(1).max(60),
    items: z
      .array(
        z.object({
          itemId: z.string().min(1),
          rarity: z.enum(['comun', 'raro', 'epico', 'legendario', 'divino']),
          quantity: z.number().int().min(1),
          equipped: z.boolean().optional()
        })
      )
      .max(60)
  }),
  entitlements: entitlementsSchema
});

export type SavePushPayload = z.infer<typeof savePushPayloadSchema>;
export type PlayerEntitlements = z.infer<typeof entitlementsSchema>;
