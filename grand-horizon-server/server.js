'use strict';
const express = require('express');
const http = require('http');
const { Server } = require('socket.io');

const app = express();
const server = http.createServer(app);
const io = new Server(server, {
  cors: { origin: true, methods: ['GET', 'POST'] },
  transports: ['websocket', 'polling'],
  pingInterval: 25000,
  pingTimeout: 20000,
  maxHttpBufferSize: 1e5
});
const PORT = Number(process.env.PORT || 3000);
const players = new Map();

app.get('/', (_req, res) => res.status(200).send(
  '<!doctype html><meta charset="utf-8"><title>Grand Horizon Online</title>' +
  '<body style="background:#101b27;color:#fff;font:16px Arial;padding:32px">' +
  '<h1>GRAND HORIZON ONLINE</h1><p>Multiplayer server is running.</p>' +
  '<p id="status">Checking…</p><script>fetch("/health").then(r=>r.json()).then(d=>status.textContent="Online · "+d.players+" player(s)")</script></body>'
));
app.get('/health', (_req, res) => res.json({
  ok: true,
  game: 'GRAND HORIZON ONLINE',
  players: players.size,
  uptime: Math.floor(process.uptime())
}));

function cleanName(value) {
  const name = String(value || '').replace(/[<>]/g, '').trim().slice(0, 18);
  return name || 'بازیکن';
}
function publicPlayer(p) {
  return { id: p.id, name: p.name, x: p.x, z: p.z, yaw: p.yaw, vehicle: p.vehicle };
}

io.on('connection', socket => {
  const player = {
    id: socket.id,
    name: cleanName(socket.handshake.auth && socket.handshake.auth.name),
    x: 0, z: 60, yaw: 0, vehicle: false,
    lastStateAt: 0, lastChatAt: 0
  };
  players.set(socket.id, player);
  socket.emit('world:players', Array.from(players.values(), publicPlayer));
  socket.broadcast.emit('player:join', publicPlayer(player));
  io.emit('server:count', players.size);

  socket.on('player:state', data => {
    const now = Date.now();
    if (!data || now - player.lastStateAt < 45) return;
    if (!Number.isFinite(data.x) || !Number.isFinite(data.z)) return;
    player.lastStateAt = now;
    player.x = Math.max(-4450, Math.min(4450, data.x));
    player.z = Math.max(-4450, Math.min(4450, data.z));
    player.yaw = Number.isFinite(data.yaw) ? data.yaw : 0;
    player.vehicle = !!data.vehicle;
    socket.broadcast.emit('player:state', publicPlayer(player));
  });

  socket.on('chat:message', value => {
    const now = Date.now();
    if (now - player.lastChatAt < 700) return;
    player.lastChatAt = now;
    const message = String(value || '').replace(/[<>]/g, '').trim().slice(0, 180);
    if (!message) return;
    io.emit('chat:message', {
      id: socket.id, name: player.name, message, at: now
    });
  });

  socket.on('disconnect', () => {
    players.delete(socket.id);
    io.emit('player:leave', socket.id);
    io.emit('server:count', players.size);
  });
});

server.listen(PORT, '0.0.0.0', () => {
  console.log('GRAND HORIZON ONLINE multiplayer listening on ' + PORT);
});
