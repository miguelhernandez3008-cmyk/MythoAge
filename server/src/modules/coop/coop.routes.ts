import { Router } from 'express';
import { z } from 'zod';
import { requireAuth, type AuthenticatedRequest } from '../auth/auth.middleware.js';
import type { IPlayerRepository } from '../auth/auth.repository.js';
import { HERO_IDS } from '../moiras/moiras.types.js';
import { CoopError, type CoopService } from './coop.service.js';

const createLobbySchema = z.object({
  heroId: z.enum(HERO_IDS),
  level: z.number().int().min(1).max(50),
  act: z.number().int().min(1).max(5),
  isPrivate: z.boolean().optional()
});

const joinLobbySchema = z.object({
  heroId: z.enum(HERO_IDS),
  level: z.number().int().min(1).max(50)
});

const readySchema = z.object({
  isReady: z.boolean(),
  heroId: z.enum(HERO_IDS).optional()
});

const ngoHostSchema = z.object({
  relayJoinCode: z.string().min(4).max(32).optional(),
  hostEndpoint: z.string().min(3).max(128).optional()
});

const matchmakingSchema = z.object({
  heroId: z.enum(HERO_IDS),
  level: z.number().int().min(1).max(50),
  act: z.number().int().min(1).max(5)
});

export function createCoopRouter(coopService: CoopService, playerRepo: IPlayerRepository): Router {
  const router = Router();
  router.use(requireAuth);

  async function resolveDisplayName(playerId: string, fallbackEmail: string): Promise<string> {
    const player = await playerRepo.findById(playerId);
    return player?.displayName ?? fallbackEmail.split('@')[0] ?? 'Héroe';
  }

  router.post('/lobbies', async (req: AuthenticatedRequest, res) => {
    const parsed = createLobbySchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Datos de sala inválidos.', details: parsed.error.flatten() });
      return;
    }

    const displayName = await resolveDisplayName(req.auth!.playerId, req.auth!.email);
    const lobby = coopService.createLobby({
      playerId: req.auth!.playerId,
      displayName,
      ...parsed.data
    });
    res.status(201).json({ lobby });
  });

  router.get('/lobbies/:lobbyCode', (req: AuthenticatedRequest, res) => {
    try {
      const lobby = coopService.getLobby(String(req.params.lobbyCode));
      res.json({ lobby });
    } catch (err) {
      if (err instanceof CoopError) {
        res.status(err.statusCode).json({ error: err.message });
        return;
      }
      res.status(500).json({ error: 'Error al consultar sala co-op.' });
    }
  });

  router.post('/lobbies/:lobbyCode/join', async (req: AuthenticatedRequest, res) => {
    const parsed = joinLobbySchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Datos inválidos para unirse a sala.', details: parsed.error.flatten() });
      return;
    }

    try {
      const displayName = await resolveDisplayName(req.auth!.playerId, req.auth!.email);
      const lobby = coopService.joinLobby(String(req.params.lobbyCode), {
        playerId: req.auth!.playerId,
        displayName,
        ...parsed.data
      });
      res.json({ lobby });
    } catch (err) {
      if (err instanceof CoopError) {
        res.status(err.statusCode).json({ error: err.message });
        return;
      }
      res.status(500).json({ error: 'Error al unirse a sala co-op.' });
    }
  });

  router.post('/lobbies/:lobbyCode/ready', (req: AuthenticatedRequest, res) => {
    const parsed = readySchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Payload ready inválido.', details: parsed.error.flatten() });
      return;
    }

    try {
      const lobby = coopService.setReadyState(
        String(req.params.lobbyCode),
        req.auth!.playerId,
        parsed.data
      );
      res.json({ lobby });
    } catch (err) {
      if (err instanceof CoopError) {
        res.status(err.statusCode).json({ error: err.message });
        return;
      }
      res.status(500).json({ error: 'Error al actualizar estado ready.' });
    }
  });

  router.post('/lobbies/:lobbyCode/ngo-host', (req: AuthenticatedRequest, res) => {
    const parsed = ngoHostSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Datos NGO inválidos.', details: parsed.error.flatten() });
      return;
    }

    try {
      const lobby = coopService.publishNgoHostEndpoint(
        String(req.params.lobbyCode),
        req.auth!.playerId,
        parsed.data
      );
      res.json({ lobby });
    } catch (err) {
      if (err instanceof CoopError) {
        res.status(err.statusCode).json({ error: err.message });
        return;
      }
      res.status(500).json({ error: 'Error al publicar sesión Unity Netcode.' });
    }
  });

  router.post('/lobbies/:lobbyCode/complete', (req: AuthenticatedRequest, res) => {
    try {
      const lobby = coopService.completeSession(String(req.params.lobbyCode), req.auth!.playerId);
      res.json({ lobby });
    } catch (err) {
      if (err instanceof CoopError) {
        res.status(err.statusCode).json({ error: err.message });
        return;
      }
      res.status(500).json({ error: 'Error al finalizar sesión co-op.' });
    }
  });

  router.post('/lobbies/:lobbyCode/leave', (req: AuthenticatedRequest, res) => {
    try {
      const lobby = coopService.leaveLobby(String(req.params.lobbyCode), req.auth!.playerId);
      res.json({ lobby });
    } catch (err) {
      if (err instanceof CoopError) {
        res.status(err.statusCode).json({ error: err.message });
        return;
      }
      res.status(500).json({ error: 'Error al abandonar sala co-op.' });
    }
  });

  router.post('/matchmaking/enqueue', async (req: AuthenticatedRequest, res) => {
    const parsed = matchmakingSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Parámetros de matchmaking inválidos.', details: parsed.error.flatten() });
      return;
    }

    const displayName = await resolveDisplayName(req.auth!.playerId, req.auth!.email);
    const result = coopService.enqueueMatchmaking({
      playerId: req.auth!.playerId,
      displayName,
      ...parsed.data
    });
    res.status(result.matched ? 200 : 202).json(result);
  });

  router.post('/matchmaking/cancel', (req: AuthenticatedRequest, res) => {
    const cancelled = coopService.cancelMatchmaking(req.auth!.playerId);
    res.json({ cancelled });
  });

  return router;
}
