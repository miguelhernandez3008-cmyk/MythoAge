import type { NextFunction, Request, Response } from 'express';
import { env } from '../../config/env.js';
import { verifyJwt } from './auth.crypto.js';

export interface AuthenticatedRequest extends Request {
  auth?: {
    playerId: string;
    email: string;
  };
}

export function requireAuth(req: AuthenticatedRequest, res: Response, next: NextFunction): void {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Token de autenticación requerido.' });
    return;
  }

  const token = header.slice('Bearer '.length).trim();
  const payload = verifyJwt(token, env.jwtAccessSecret);
  if (!payload || payload.type !== 'access') {
    res.status(401).json({ error: 'Token inválido o expirado.' });
    return;
  }

  req.auth = { playerId: payload.sub, email: payload.email };
  next();
}
