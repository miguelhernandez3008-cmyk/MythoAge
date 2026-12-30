import cors from 'cors';
import express, { type NextFunction, type Request, type Response } from 'express';
import helmet from 'helmet';
import { checkInfraHealth, pgPool, redisClient, type InfraHealth } from './config/db.js';
import { env } from './config/env.js';
import type { AuthRateLimitOptions } from './modules/auth/auth.ratelimit.js';
import {
  PostgresPlayerRepository,
  type IPlayerRepository
} from './modules/auth/auth.repository.js';
import { createAuthRouter } from './modules/auth/auth.routes.js';
import { AuthService } from './modules/auth/auth.service.js';
import {
  PostgresBillingRepository,
  type IBillingRepository
} from './modules/billing/billing.repository.js';
import { createBillingRouter } from './modules/billing/billing.routes.js';
import { BillingService } from './modules/billing/billing.service.js';
import type { BillingStore } from './modules/billing/billing.types.js';
import {
  createDefaultStoreVerifiers,
  type IStoreReceiptVerifier
} from './modules/billing/billing.validators.js';
import { catalogRouter } from './modules/catalog/catalog.routes.js';
import {
  PostgresCoopSessionRepository,
  type ICoopSessionRepository
} from './modules/coop/coop.repository.js';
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
  coopSessionRepository?: ICoopSessionRepository;
  coopService?: CoopService;
  billingRepository?: IBillingRepository;
  billingVerifiers?: Record<BillingStore, IStoreReceiptVerifier>;
  authRateLimit?: AuthRateLimitOptions;
}

export interface OlympusRuntimeServices {
  playerRepository: IPlayerRepository;
  authService: AuthService;
  syncService: SaveSyncService;
  moirasService: MoirasService;
  factionService: FactionWarService;
  coopService: CoopService;
  billingService: BillingService;
}

export function createApp(options: AppOptions = {}) {
  const app = express();
  const healthChecker = options.healthChecker ?? checkInfraHealth;
  const playerRepo = options.playerRepository ?? new PostgresPlayerRepository(pgPool);
  const saveSyncRepo = options.saveSyncRepository ?? new PostgresSaveSyncRepository(pgPool);
  const factionRepo =
    options.factionWarRepository ??
    new PostgresRedisFactionWarRepository(pgPool, redisClient);
  const coopSessionRepo =
    options.coopSessionRepository ??
    (options.playerRepository ? undefined : new PostgresCoopSessionRepository(pgPool));

  const billingRepo = options.billingRepository ?? new PostgresBillingRepository(pgPool);
  const billingVerifiers =
    options.billingVerifiers ??
    createDefaultStoreVerifiers({
      googlePlayPackageName: env.googlePlayPackageName,
      googlePlayWebhookSecret: env.googlePlayWebhookSecret,
      appleBundleId: env.appleBundleId,
      appleStoreKitSecret: env.appleStoreKitSecret,
      steamAppId: env.steamAppId,
      steamWebApiKey: env.steamWebApiKey
    });

  const authService = new AuthService(playerRepo);
  const syncService = new SaveSyncService(saveSyncRepo);
  const moirasService = new MoirasService();
  const factionService = new FactionWarService(factionRepo);
  const coopService =
    options.coopService ?? new CoopService({ sessionRepository: coopSessionRepo });
  const billingService = new BillingService(billingRepo, saveSyncRepo, billingVerifiers);

  app.locals.services = {
    playerRepository: playerRepo,
    authService,
    syncService,
    moirasService,
    factionService,
    coopService,
    billingService
  } satisfies OlympusRuntimeServices;

  app.use(helmet());
  app.use(cors({ origin: env.corsOrigins }));
  app.use(express.json({ limit: '1mb' }));

  app.get('/', (_req, res) => {
    res.json({
      service: 'olympus-reborn-server',
      status: 'online',
      version: '1.0.0',
      endpoints: [
        '/health',
        '/api/v1/catalog/heroes',
        '/api/v1/catalog/olympians',
        '/api/v1/moiras/trees',
        '/api/v1/billing/products',
        '/api/v1/factions/standings'
      ]
    });
  });

  app.get('/health', async (_req, res) => {
    const infra = await healthChecker();
    const healthy = infra.postgres === 'up' && infra.redis !== 'down';
    res.status(healthy ? 200 : 503).json({
      service: 'olympus-reborn-server',
      status: healthy ? 'ok' : 'degraded',
      timestamp: new Date().toISOString(),
      dependencies: infra
    });
  });

  app.use('/api/v1/catalog', catalogRouter);
  app.use('/api/v1/auth', createAuthRouter(authService, options.authRateLimit));
  app.use('/api/v1/sync', createSyncRouter(syncService));
  app.use('/api/v1/moiras', createMoirasRouter(moirasService));
  app.use('/api/v1/factions', createFactionsRouter(factionService));
  app.use('/api/v1/coop', createCoopRouter(coopService, playerRepo));
  app.use('/api/v1/billing', createBillingRouter(billingService));

  // Middleware global de manejo de errores JSON (Express 5)
  app.use(
    (
      err: Error & { status?: number; statusCode?: number },
      _req: Request,
      res: Response,
      _next: NextFunction
    ) => {
      if (err instanceof SyntaxError && 'body' in err) {
        res.status(400).json({ error: 'JSON malformado en el cuerpo de la petición.' });
        return;
      }

      const rawStatus = err.statusCode ?? err.status ?? 500;
      const status = rawStatus >= 400 && rawStatus < 600 ? rawStatus : 500;
      res.status(status).json({
        error: status === 500 ? 'Error interno del servidor.' : err.message
      });
    }
  );

  return app;
}
