import { Router } from 'express';
import { z } from 'zod';
import { GOD_IDS, HERO_IDS, type GodReputationMap, type MoirasState } from './moiras.types.js';
import { MoirasError, type MoirasService } from './moiras.service.js';

const godReputationSchema = z.object(
  Object.fromEntries(GOD_IDS.map((god) => [god, z.number().int().min(0).max(100)])) as Record<
    (typeof GOD_IDS)[number],
    z.ZodNumber
  >
);

const moirasStateSchema: z.ZodType<MoirasState, z.ZodTypeDef, unknown> = z.object({
  currentNodeId: z.string().min(1),
  flags: z.array(z.string()),
  lockedRoutes: z.array(z.string()),
  deadAllies: z.array(z.string()).default([]),
  godReputation: godReputationSchema as unknown as z.ZodType<GodReputationMap>,
  decisionHistory: z.array(
    z.object({
      nodeId: z.string().min(1),
      optionId: z.string().min(1),
      sequence: z.number().int().min(1)
    })
  )
});

const evaluateSchema = z.object({
  treeId: z.string().min(1),
  heroId: z.enum(HERO_IDS),
  state: moirasStateSchema.optional()
});

const decideSchema = z.object({
  treeId: z.string().min(1),
  heroId: z.enum(HERO_IDS),
  optionId: z.string().min(1),
  state: moirasStateSchema.optional()
});

const resolveEndingSchema = z.object({
  heroId: z.enum(HERO_IDS),
  state: moirasStateSchema
});

export function createMoirasRouter(moirasService: MoirasService): Router {
  const router = Router();

  router.get('/trees', (_req, res) => {
    res.json({ trees: moirasService.listTrees() });
  });

  router.get('/trees/:treeId', (req, res) => {
    try {
      const tree = moirasService.getTree(String(req.params.treeId));
      res.json({ tree });
    } catch (err) {
      if (err instanceof MoirasError) {
        res.status(err.statusCode).json({ error: err.message });
        return;
      }
      res.status(500).json({ error: 'Error interno al cargar árbol narrativo.' });
    }
  });

  router.post('/evaluate', (req, res) => {
    const parsed = evaluateSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Payload inválido', details: parsed.error.flatten() });
      return;
    }

    try {
      const result = moirasService.evaluateNode(
        parsed.data.treeId,
        parsed.data.heroId,
        parsed.data.state
      );
      res.json(result);
    } catch (err) {
      if (err instanceof MoirasError) {
        res.status(err.statusCode).json({ error: err.message });
        return;
      }
      res.status(500).json({ error: 'Error al evaluar nodo narrativo.' });
    }
  });

  router.post('/decide', (req, res) => {
    const parsed = decideSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Payload de decisión inválido', details: parsed.error.flatten() });
      return;
    }

    try {
      const result = moirasService.decide(
        parsed.data.treeId,
        parsed.data.heroId,
        parsed.data.optionId,
        parsed.data.state
      );
      res.json(result);
    } catch (err) {
      if (err instanceof MoirasError) {
        res.status(err.statusCode).json({ error: err.message });
        return;
      }
      res.status(500).json({ error: 'Error al aplicar decisión narrativa.' });
    }
  });

  router.post('/resolve-ending', (req, res) => {
    const parsed = resolveEndingSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Payload inválido', details: parsed.error.flatten() });
      return;
    }

    const resolved = moirasService.resolveOfficialEnding(parsed.data.heroId, parsed.data.state);
    res.json(resolved);
  });

  return router;
}
