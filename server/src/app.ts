import cors from 'cors';
import express from 'express';
import helmet from 'helmet';
import { checkInfraHealth, pgPool, redisClient, type InfraHealth } from './config/db.js';
import {
  PostgresPlayerRepository,
  type IPlayerRepository
} from './modules/auth/auth.repository.js';
import { createAuthRouter } from './modules/auth/auth.routes.js';
import { AuthService } from './modules/auth/auth.service.js';
import { catalogRouter } from './modules/catalog/catalog.routes.js';
import { createCoopRouter } from './modules/coop/coop.routes.js';
import { CoopService } from './modules/coop/coop.service.js';
import {
  PostgresRedisFactionWarRepository,
  type IFactionWarRepository
} from './modules/factions/factions.repository.js';
import { createFactionsRouter } from './modules/factions/factions.routes.js';
import { FactionWarService } from './modules/factions/factions.service.js';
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
  factionWarRepository?: IFactionWarRepository;
  coopService?: CoopService;
}

export interface OlympusRuntimeServices {
  playerRepository: IPlayerRepository;
  authService: AuthService;
  syncService: SaveSyncService;
  moirasService: MoirasService;
  factionService: FactionWarService;
  coopService: CoopService;
}

export function createApp(options: AppOptions = {}) {
  const app = express();
  const healthChecker = options.healthChecker ?? checkInfraHealth;
  const playerRepo = options.playerRepository ?? new PostgresPlayerRepository(pgPool);
  const saveSyncRepo = options.saveSyncRepository ?? new PostgresSaveSyncRepository(pgPool);
  const factionRepo =
    options.factionWarRepository ??
    new PostgresRedisFactionWarRepository(pgPool, redisClient);

  const authService = new AuthService(playerRepo);
  const syncService = new SaveSyncService(saveSyncRepo);
  const moirasService = new MoirasService();
  const factionService = new FactionWarService(factionRepo);
  const coopService = options.coopService ?? new CoopService();

  app.locals.services = {
    playerRepository: playerRepo,
    authService,
    syncService,
    moirasService,
    factionService,
    coopService
  } satisfies OlympusRuntimeServices;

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
  app.use('/api/v1/factions', createFactionsRouter(factionService));
  app.use('/api/v1/coop', createCoopRouter(coopService, playerRepo));

  return app;
}
