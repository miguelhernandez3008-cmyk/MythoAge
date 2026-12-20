import { createServer } from 'node:http';
import { Server as SocketIOServer } from 'socket.io';
import { createApp } from './app.js';
import { env } from './config/env.js';

const app = createApp();
const httpServer = createServer(app);

// Socket.io reservado para matchmaking, lobbies co-op y estado global de facciones (ADR-001)
const io = new SocketIOServer(httpServer, {
  cors: { origin: '*' }
});

io.on('connection', (socket) => {
  socket.emit('olympus:connected', {
    socketId: socket.id,
    serverTime: new Date().toISOString()
  });
});

httpServer.listen(env.port, () => {
  console.log(`⚡ Olympus Reborn API + Socket.io escuchando en http://localhost:${env.port}`);
});
