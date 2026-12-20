import { Router } from 'express';
import { requireAuth, type AuthenticatedRequest } from '../auth/auth.middleware.js';
import { savePushPayloadSchema } from './sync.schema.js';
import type { SaveSyncService } from './sync.service.js';

export function createSyncRouter(syncService: SaveSyncService): Router {
  const router = Router();

  router.use(requireAuth);

  router.get('/saves', async (req: AuthenticatedRequest, res) => {
    const data = await syncService.listPlayerSaves(req.auth!.playerId);
    res.json(data);
  });

  router.get('/saves/:saveId', async (req: AuthenticatedRequest, res) => {
    const saveId = String(req.params.saveId);
    const data = await syncService.getPlayerSave(req.auth!.playerId, saveId);
    if (!data.save) {
      res.status(404).json({ error: `Partida "${saveId}" no encontrada.`, entitlements: data.entitlements });
      return;
    }
    res.json(data);
  });

  router.post('/saves/:saveId/push', async (req: AuthenticatedRequest, res) => {
    const saveId = String(req.params.saveId);
    const parsed = savePushPayloadSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: 'Payload de sincronización inválido',
        details: parsed.error.flatten()
      });
      return;
    }

    const result = await syncService.pushSave(req.auth!.playerId, saveId, parsed.data);
    if (result.status === 'conflict') {
      res.status(409).json({
        conflict: true,
        reason: result.reason,
        serverSave: result.serverSave,
        mergedEntitlements: result.mergedEntitlements,
        resolutionOptions: ['keep_server', 'keep_client']
      });
      return;
    }

    res.json({
      conflict: false,
      save: result.save,
      entitlements: result.entitlements
    });
  });

  return router;
}
