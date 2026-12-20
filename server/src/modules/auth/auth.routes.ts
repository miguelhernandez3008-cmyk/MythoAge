import { Router } from 'express';
import { z } from 'zod';
import { env } from '../../config/env.js';
import { requireAuth, type AuthenticatedRequest } from './auth.middleware.js';
import { createAuthRateLimiter, type AuthRateLimitOptions } from './auth.ratelimit.js';
import { AuthError, type AuthService } from './auth.service.js';

const registerSchema = z.object({
  email: z.string().email(),
  password: z.string().min(8, 'La contraseña debe tener al menos 8 caracteres'),
  displayName: z.string().min(2).max(40),
  locale: z.enum(['es', 'en', 'pt']).optional()
});

const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1)
});

const refreshSchema = z.object({
  refreshToken: z.string().min(1)
});

export function createAuthRouter(
  authService: AuthService,
  rateLimitOptions?: AuthRateLimitOptions
): Router {
  const router = Router();
  const limiter = createAuthRateLimiter(
    rateLimitOptions ?? {
      windowMs: env.authRateLimitWindowMs,
      maxRequests: env.authRateLimitMax
    }
  );

  router.post('/register', limiter, async (req, res) => {
    const parsed = registerSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Datos de registro inválidos', details: parsed.error.flatten() });
      return;
    }
    try {
      const result = await authService.register(parsed.data);
      res.status(201).json(result);
    } catch (err) {
      if (err instanceof AuthError) {
        res.status(err.statusCode).json({ error: err.message });
        return;
      }
      res.status(500).json({ error: 'Error interno al registrar usuario.' });
    }
  });

  router.post('/login', limiter, async (req, res) => {
    const parsed = loginSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Datos de acceso inválidos', details: parsed.error.flatten() });
      return;
    }
    try {
      const result = await authService.login(parsed.data);
      res.json(result);
    } catch (err) {
      if (err instanceof AuthError) {
        res.status(err.statusCode).json({ error: err.message });
        return;
      }
      res.status(500).json({ error: 'Error interno al iniciar sesión.' });
    }
  });

  router.post('/refresh', async (req, res) => {
    const parsed = refreshSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'refreshToken requerido.' });
      return;
    }
    try {
      const result = await authService.refresh(parsed.data.refreshToken);
      res.json(result);
    } catch (err) {
      if (err instanceof AuthError) {
        res.status(err.statusCode).json({ error: err.message });
        return;
      }
      res.status(500).json({ error: 'Error interno al renovar token.' });
    }
  });

  router.get('/me', requireAuth, async (req: AuthenticatedRequest, res) => {
    try {
      const profile = await authService.getProfile(req.auth!.playerId);
      res.json({ player: profile });
    } catch (err) {
      if (err instanceof AuthError) {
        res.status(err.statusCode).json({ error: err.message });
        return;
      }
      res.status(500).json({ error: 'Error al consultar perfil.' });
    }
  });

  router.delete('/me', requireAuth, async (req: AuthenticatedRequest, res) => {
    try {
      const result = await authService.requestAccountDeletion(req.auth!.playerId);
      res.status(202).json({
        message: 'Solicitud GDPR registrada. La cuenta será eliminada en menos de 72 horas.',
        ...result
      });
    } catch (err) {
      if (err instanceof AuthError) {
        res.status(err.statusCode).json({ error: err.message });
        return;
      }
      res.status(500).json({ error: 'Error al procesar solicitud GDPR.' });
    }
  });

  return router;
}
