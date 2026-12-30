import { createServer } from 'node:http';
import { Server as SocketIOServer } from 'socket.io';
import { createApp, type OlympusRuntimeServices } from './app.js';
import { pgPool } from './config/db.js';
import { env } from './config/env.js';
import {
  PostgresGdprPurgeStore,
  startGdprPurgeScheduler
} from './modules/auth/gdpr-purge.job.js';
import { attachOlympusSocketHub } from './modules/coop/coop.socket.js';

const app = createApp();
const services = app.locals.services as OlympusRuntimeServices;
const httpServer = createServer(app);

const io = new SocketIOServer(httpServer, {
  cors: { origin: env.corsOrigins }
});

attachOlympusSocketHub(io, {
  coopService: services.coopService,
  factionService: services.factionService,
  playerRepository: services.playerRepository
});

startGdprPurgeScheduler(new PostgresGdprPurgeStore(pgPool), {
  retentionDays: Number(process.env.GDPR_RETENTION_DAYS ?? 30),
  intervalMs: Number(process.env.GDPR_PURGE_INTERVAL_MS ?? 6 * 60 * 60 * 1000)
});

httpServer.listen(env.port, () => {
  console.log(`⚡ Olympus Reborn API + Socket.io (Co-op 2P & Facciones) en http://localhost:${env.port}`);
});
