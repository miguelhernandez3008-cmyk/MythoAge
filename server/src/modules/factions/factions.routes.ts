import { Router } from 'express';
import { z } from 'zod';
import { requireAuth, type AuthenticatedRequest } from '../auth/auth.middleware.js';
import { GOD_IDS } from '../moiras/moiras.types.js';
import { FactionWarError, type FactionWarService } from './factions.service.js';

const pledgeSchema = z.object({
  godId: z.enum(GOD_IDS)
});

const contributeSchema = z.object({
  sourceType: z.enum(['act_quest', 'boss_kill', 'coop_victory', 'moiras_oath']),
  basePoints: z.number().int().min(5).max(500),
  isCoopSession: z.boolean().optional(),
  patronMatchesFaction: z.boolean().optional()
});

export function createFactionsRouter(factionService: FactionWarService): Router {
  const router = Router();

  router.get('/standings', async (_req, res) => {
    const standings = await factionService.getStandings();
    res.json(standings);
  });

  router.get('/me', requireAuth, async (req: AuthenticatedRequest, res) => {
    const status = await factionService.getPlayerStatus(req.auth!.playerId);
    res.json(status);
  });

  router.post('/pledge', requireAuth, async (req: AuthenticatedRequest, res) => {
    const parsed = pledgeSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Dios olímpico inválido.', details: parsed.error.flatten() });
      return;
    }

    try {
      const result = await factionService.pledgeToGod(req.auth!.playerId, parsed.data.godId);
      res.status(200).json(result);
    } catch (err) {
      if (err instanceof FactionWarError) {
        res.status(err.statusCode).json({ error: err.message });
        return;
      }
      res.status(500).json({ error: 'Error al registrar juramento de facción.' });
    }
  });

  router.post('/contribute', requireAuth, async (req: AuthenticatedRequest, res) => {
    const parsed = contributeSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Payload de contribución inválido.', details: parsed.error.flatten() });
      return;
    }

    try {
      const result = await factionService.contribute(req.auth!.playerId, parsed.data);
      res.status(200).json(result);
    } catch (err) {
      if (err instanceof FactionWarError) {
        res.status(err.statusCode).json({ error: err.message });
        return;
      }
      res.status(500).json({ error: 'Error al registrar aporte de facción.' });
    }
  });

  return router;
}
