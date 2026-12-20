import type { NextFunction, Request, Response } from 'express';

export interface AuthRateLimitOptions {
  windowMs: number;
  maxRequests: number;
}

interface RateBucket {
  count: number;
  expiresAt: number;
}

/**
 * Limitador de tasa ligero en memoria con limpieza automática de ventanas expiradas
 * para proteger /api/v1/auth/login y /api/v1/auth/register frente a fuerza bruta.
 */
export function createAuthRateLimiter(options: AuthRateLimitOptions) {
  const buckets = new Map<string, RateBucket>();
  let opsSinceSweep = 0;

  return function authRateLimitMiddleware(req: Request, res: Response, next: NextFunction): void {
    const now = Date.now();
    opsSinceSweep += 1;

    if (opsSinceSweep >= 100) {
      opsSinceSweep = 0;
      for (const [key, bucket] of buckets.entries()) {
        if (bucket.expiresAt <= now) {
          buckets.delete(key);
        }
      }
    }

    const clientIp = req.ip || req.socket.remoteAddress || 'unknown';
    const key = `${clientIp}:${req.path}`;
    const existing = buckets.get(key);

    if (!existing || existing.expiresAt <= now) {
      buckets.set(key, { count: 1, expiresAt: now + options.windowMs });
      next();
      return;
    }

    if (existing.count >= options.maxRequests) {
      const retryAfterSeconds = Math.max(1, Math.ceil((existing.expiresAt - now) / 1000));
      res.setHeader('Retry-After', String(retryAfterSeconds));
      res.status(429).json({
        error: 'Demasiados intentos de autenticación. Intenta nuevamente más tarde.',
        retryAfterSeconds
      });
      return;
    }

    existing.count += 1;
    next();
  };
}
