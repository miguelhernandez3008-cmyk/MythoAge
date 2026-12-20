import cors from 'cors';
import express from 'express';
import helmet from 'helmet';
import { checkInfraHealth, pgPool, type InfraHealth } from './config/db.js';
import {
  PostgresPlayerRepository,
  type IPlayerRepository
} from './modules/auth/auth.repository.js';
import { createAuthRouter } from './modules/auth/auth.routes.js';
import { AuthService } from './modules/auth/auth.service.js';
import { catalogRouter } from './modules/catalog/catalog.routes.js';
import { createMoirasRouter } from './modules/moiras/moiras.routes.js';
import { MoirasService } from './modules/moiras/moiras.service.js';
import {
  PostgresSaveSyncRepository,
  type ISaveSyncRepository
} from './modules/sync/sync.repository.js';
import { createSyncRouter } from './modules/sync/sync.routes.js';
import { SaveSyncService } from './modules/sync/sync.service.js';

export interface AppOptions {
  healthChecker?: () => Promise<InfraHealth>;
  playerRepository?: IPlayerRepository;
  saveSyncRepository?: ISaveSyncRepository;
}

export function createApp(options: AppOptions = {}) {
  const app = express();
  const healthChecker = options.healthChecker ?? checkInfraHealth;
  const playerRepo = options.playerRepository ?? new PostgresPlayerRepository(pgPool);
  const saveSyncRepo = options.saveSyncRepository ?? new PostgresSaveSyncRepository(pgPool);

  const authService = new AuthService(playerRepo);
  const syncService = new SaveSyncService(saveSyncRepo);
  const moirasService = new MoirasService();

  app.use(helmet());
  app.use(cors());
  app.use(express.json({ limit: '1mb' }));

  app.get('/health', async (_req, res) => {
    const infra = await healthChecker();
    const healthy = infra.postgres === 'up' && infra.redis === 'up';
    res.status(healthy ? 200 : 503).json({
      service: 'olympus-reborn-server',
      status: healthy ? 'ok' : 'degraded',
      timestamp: new Date().toISOString(),
      dependencies: infra
    });
  });

  app.use('/api/v1/catalog', catalogRouter);
  app.use('/api/v1/auth', createAuthRouter(authService));
  app.use('/api/v1/sync', createSyncRouter(syncService));
  app.use('/api/v1/moiras', createMoirasRouter(moirasService));

  return app;
}
