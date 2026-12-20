import { createServer } from 'node:http';
import { Server as SocketIOServer } from 'socket.io';
import { createApp, type OlympusRuntimeServices } from './app.js';
import { env } from './config/env.js';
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

httpServer.listen(env.port, () => {
  console.log(`⚡ Olympus Reborn API + Socket.io (Co-op 2P & Facciones) en http://localhost:${env.port}`);
});
