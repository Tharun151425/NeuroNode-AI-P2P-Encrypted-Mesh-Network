/**
 * NeuroNode Server — Central hub for local mesh communication.
 *
 * Identity uses client-generated UUIDs stored in localStorage,
 * not req.ip. This eliminates the "everyone is the same person" bug
 * when multiple browser tabs or devices share a network.
 */

const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const cors = require('cors');
const path = require('path');
const crypto = require('crypto');
const { PrismaClient } = require('@prisma/client');
const os = require('os');

const prisma = new PrismaClient();
const app = express();
const server = http.createServer(app);

const io = new Server(server, {
  cors: { origin: '*' },
  transports: ['websocket', 'polling']
});

app.use(cors());
app.use(express.json());

// Serve client build in production
const clientDist = path.join(__dirname, '..', 'client', 'dist');
app.use(express.static(clientDist));

// ─── WEB CLIENT REGISTRY ────────────────────────────────────────────────────
// Tracks every connected browser tab by its UUID.
// Key: clientId (UUID from localStorage)
// Value: { socketId, ip, displayName, avatarColor, deviceDbId }
const webClients = new Map();

// ─── HELPERS ────────────────────────────────────────────────────────────────

function getLocalIp() {
  const nets = os.networkInterfaces();
  for (const name of Object.keys(nets)) {
    for (const net of nets[name]) {
      if (net.family === 'IPv4' && !net.internal) return net.address;
    }
  }
  return '127.0.0.1';
}

function hashPassword(pw) {
  return crypto.createHash('sha256').update(pw).digest('hex');
}

// Get or create the "self" device row (the server host)
let selfDevice = null;
async function getSelfDevice() {
  if (selfDevice) return selfDevice;
  const ip = getLocalIp();
  selfDevice = await prisma.device.upsert({
    where: { ip },
    update: { lastSeen: new Date(), isSelf: true },
    create: { ip, hostname: os.hostname(), isSelf: true, displayName: os.hostname(), avatarColor: '#00F0FF' }
  });
  return selfDevice;
}

// Ensure a Device row exists for a given clientId (used as the ip field for web clients)
async function ensureDevice(clientId, displayName, avatarColor, password) {
  const virtualIp = `web-${clientId.slice(0, 8)}`;
  let device = await prisma.device.findUnique({ where: { ip: virtualIp } });
  if (!device) {
    device = await prisma.device.create({
      data: {
        ip: virtualIp,
        displayName: displayName || 'Anonymous',
        avatarColor: avatarColor || '#7000FF',
        password: password ? hashPassword(password) : null,
        hostname: `web-client-${clientId.slice(0, 8)}`
      }
    });
  }
  return device;
}

// ─── AUTH & PROFILE ROUTES ──────────────────────────────────────────────────

// Register a new user
app.post('/api/auth/register', async (req, res) => {
  try {
    const { clientId, displayName, avatarColor, password } = req.body;
    if (!clientId || !displayName || !password) {
      return res.status(400).json({ error: 'clientId, displayName, and password are required' });
    }
    const virtualIp = `web-${clientId.slice(0, 8)}`;
    const existing = await prisma.device.findUnique({ where: { ip: virtualIp } });
    if (existing) {
      return res.status(409).json({ error: 'User already registered. Please login.' });
    }
    const device = await prisma.device.create({
      data: {
        ip: virtualIp,
        displayName,
        avatarColor: avatarColor || '#7000FF',
        password: hashPassword(password),
        hostname: `web-client-${clientId.slice(0, 8)}`
      }
    });
    res.json({ success: true, device: { id: device.id, ip: device.ip, displayName: device.displayName, avatarColor: device.avatarColor } });
  } catch (err) {
    console.error('Register error:', err);
    res.status(500).json({ error: err.message });
  }
});

// Login
app.post('/api/auth/login', async (req, res) => {
  try {
    const { clientId, password } = req.body;
    if (!clientId || !password) {
      return res.status(400).json({ error: 'clientId and password are required' });
    }
    const virtualIp = `web-${clientId.slice(0, 8)}`;
    const device = await prisma.device.findUnique({ where: { ip: virtualIp } });
    if (!device) {
      return res.status(404).json({ error: 'User not found. Please register first.' });
    }
    if (device.password && device.password !== hashPassword(password)) {
      return res.status(401).json({ error: 'Wrong password' });
    }
    await prisma.device.update({ where: { ip: virtualIp }, data: { lastSeen: new Date() } });
    res.json({ success: true, device: { id: device.id, ip: device.ip, displayName: device.displayName, avatarColor: device.avatarColor } });
  } catch (err) {
    console.error('Login error:', err);
    res.status(500).json({ error: err.message });
  }
});

// Get profile by clientId
app.get('/api/profile', async (req, res) => {
  try {
    const clientId = req.query.clientId;
    if (clientId) {
      const virtualIp = `web-${clientId.slice(0, 8)}`;
      const device = await prisma.device.findUnique({ where: { ip: virtualIp } });
      if (device) {
        return res.json({ id: device.id, ip: device.ip, displayName: device.displayName, avatarColor: device.avatarColor, hostname: device.hostname });
      }
      return res.json({ ip: virtualIp, displayName: null, avatarColor: null });
    }
    // Fallback: return self device
    const self = await getSelfDevice();
    res.json({ id: self.id, ip: self.ip, displayName: self.displayName, avatarColor: self.avatarColor, hostname: self.hostname });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Update profile
app.post('/api/profile', async (req, res) => {
  try {
    const { clientId, displayName, avatarColor } = req.body;
    if (!clientId) return res.status(400).json({ error: 'clientId required' });
    const virtualIp = `web-${clientId.slice(0, 8)}`;
    const device = await prisma.device.upsert({
      where: { ip: virtualIp },
      update: { displayName, avatarColor, lastSeen: new Date() },
      create: { ip: virtualIp, displayName, avatarColor, hostname: `web-client-${clientId.slice(0, 8)}` }
    });
    // Notify all connected clients of the profile update
    io.emit('device:profile_updated', { ip: device.ip, displayName: device.displayName, avatarColor: device.avatarColor });
    res.json({ success: true, device: { id: device.id, ip: device.ip, displayName: device.displayName, avatarColor: device.avatarColor } });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ─── DEVICE ROUTES ──────────────────────────────────────────────────────────

app.get('/api/devices', async (req, res) => {
  try {
    const self = await getSelfDevice();
    const myClientId = req.query.clientId;
    const myVirtualIp = myClientId ? `web-${myClientId.slice(0, 8)}` : null;

    const online = [];
    const offline = [];

    // Add self (server host)
    online.push({
      ip: self.ip,
      hostname: self.hostname,
      displayName: self.displayName || self.hostname,
      avatarColor: self.avatarColor || '#00F0FF',
      isSelf: self.ip === myVirtualIp,
      connected: true,
      status: 'online',
      isNeuroNode: true
    });

    // Add all connected web clients
    for (const [cid, client] of webClients) {
      if (cid === myClientId) continue; // Don't show yourself as a peer
      online.push({
        ip: client.virtualIp,
        hostname: client.displayName,
        displayName: client.displayName || 'Anonymous',
        avatarColor: client.avatarColor || '#7000FF',
        isSelf: false,
        connected: true,
        status: 'online',
        isNeuroNode: true,
        clientId: cid
      });
    }

    // Add yourself to online list too
    if (myVirtualIp) {
      const myDevice = await prisma.device.findUnique({ where: { ip: myVirtualIp } });
      if (myDevice) {
        const alreadyAdded = online.some(d => d.ip === myVirtualIp);
        if (!alreadyAdded) {
          online.push({
            ip: myDevice.ip,
            hostname: myDevice.hostname,
            displayName: myDevice.displayName || 'You',
            avatarColor: myDevice.avatarColor || '#00F0FF',
            isSelf: true,
            connected: true,
            status: 'online',
            isNeuroNode: true
          });
        }
      }
    }

    // Get previously known offline devices
    const allDevices = await prisma.device.findMany({ where: { isSelf: false } });
    const onlineIps = new Set(online.map(d => d.ip));
    for (const dev of allDevices) {
      if (onlineIps.has(dev.ip)) continue;
      offline.push({
        ip: dev.ip,
        hostname: dev.hostname,
        displayName: dev.displayName || dev.hostname || dev.ip,
        avatarColor: dev.avatarColor || '#64748B',
        isSelf: false,
        connected: false,
        status: 'offline',
        isNeuroNode: true,
        lastSeen: dev.lastSeen
      });
    }

    res.json({ online, offline, discovered: [] });
  } catch (err) {
    console.error('Devices error:', err);
    res.status(500).json({ error: err.message });
  }
});

// ─── CHAT ROUTES (REST for history, Socket.IO for real-time) ────────────────

app.get('/api/chat/history/:targetId', async (req, res) => {
  try {
    const { targetId } = req.params;
    const myClientId = req.query.clientId;
    if (!myClientId) return res.json([]);

    const myVirtualIp = `web-${myClientId.slice(0, 8)}`;
    const myDevice = await prisma.device.findUnique({ where: { ip: myVirtualIp } });
    const targetDevice = await prisma.device.findUnique({ where: { ip: targetId } });

    if (!myDevice || !targetDevice) return res.json([]);

    const now = new Date();
    const messages = await prisma.message.findMany({
      where: {
        AND: [
          {
            OR: [
              { fromDeviceId: myDevice.id, toDeviceId: targetDevice.id },
              { fromDeviceId: targetDevice.id, toDeviceId: myDevice.id }
            ]
          },
          { deleted: false },
          {
            OR: [
              { expiresAt: null },
              { expiresAt: { gt: now } }
            ]
          }
        ]
      },
      orderBy: { timestamp: 'asc' },
      include: { fromDevice: true }
    });

    const result = messages.map(m => ({
      id: m.id,
      text: m.text,
      type: m.type,
      timestamp: m.timestamp,
      senderIp: m.fromDevice.ip,
      senderName: m.fromDevice.displayName,
      isMine: m.fromDeviceId === myDevice.id,
      edited: m.edited,
      editedAt: m.editedAt,
      isSpoiler: m.isSpoiler,
      expiresAt: m.expiresAt
    }));

    res.json(result);
  } catch (err) {
    console.error('Chat history error:', err);
    res.status(500).json({ error: err.message });
  }
});

// Edit message
app.put('/api/chat/message/:msgId', async (req, res) => {
  try {
    const { msgId } = req.params;
    const { text, clientId } = req.body;
    if (!clientId || !text) return res.status(400).json({ error: 'clientId and text required' });

    const myVirtualIp = `web-${clientId.slice(0, 8)}`;
    const myDevice = await prisma.device.findUnique({ where: { ip: myVirtualIp } });
    const message = await prisma.message.findUnique({ where: { id: msgId } });

    if (!message || !myDevice || message.fromDeviceId !== myDevice.id) {
      return res.status(403).json({ error: 'Not your message' });
    }

    const updated = await prisma.message.update({
      where: { id: msgId },
      data: { text, edited: true, editedAt: new Date() }
    });

    io.emit('chat:edited', { id: msgId, text, editedAt: updated.editedAt });
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Delete message
app.delete('/api/chat/message/:msgId', async (req, res) => {
  try {
    const { msgId } = req.params;
    const clientId = req.query.clientId;
    if (!clientId) return res.status(400).json({ error: 'clientId required' });

    const myVirtualIp = `web-${clientId.slice(0, 8)}`;
    const myDevice = await prisma.device.findUnique({ where: { ip: myVirtualIp } });
    const message = await prisma.message.findUnique({ where: { id: msgId } });

    if (!message || !myDevice || message.fromDeviceId !== myDevice.id) {
      return res.status(403).json({ error: 'Not your message' });
    }

    await prisma.message.update({ where: { id: msgId }, data: { deleted: true } });
    io.emit('chat:deleted', { id: msgId });
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ─── ADMIN ROUTES ───────────────────────────────────────────────────────────

app.get('/api/admin/stats', async (req, res) => {
  try {
    const totalDevices = await prisma.device.count();
    const totalMessages = await prisma.message.count({ where: { deleted: false } });
    const totalFiles = await prisma.fileTransfer.count();
    const totalGroups = await prisma.group.count();
    const quarantined = await prisma.device.count({ where: { isQuarantined: true } });
    const onlineCount = webClients.size;

    // Message stats per user
    const devices = await prisma.device.findMany({
      include: {
        _count: { select: { sentMessages: true, recvMessages: true, sentFiles: true, recvFiles: true } }
      }
    });

    const userStats = devices
      .filter(d => !d.isSelf)
      .map(d => ({
        ip: d.ip,
        displayName: d.displayName || d.hostname,
        avatarColor: d.avatarColor,
        messagesSent: d._count.sentMessages,
        messagesReceived: d._count.recvMessages,
        filesSent: d._count.sentFiles,
        filesReceived: d._count.recvFiles,
        isQuarantined: d.isQuarantined,
        lastSeen: d.lastSeen,
        isOnline: [...webClients.values()].some(c => c.virtualIp === d.ip)
      }));

    // Hourly message distribution (last 24h)
    const oneDayAgo = new Date(Date.now() - 24 * 60 * 60 * 1000);
    const recentMessages = await prisma.message.findMany({
      where: { timestamp: { gte: oneDayAgo }, deleted: false },
      select: { timestamp: true }
    });

    const hourlyDistribution = Array(24).fill(0);
    for (const msg of recentMessages) {
      const hour = new Date(msg.timestamp).getHours();
      hourlyDistribution[hour]++;
    }

    // Message type breakdown
    const chatCount = await prisma.message.count({ where: { type: 'chat', deleted: false } });
    const clipboardCount = await prisma.message.count({ where: { type: 'clipboard', deleted: false } });
    const systemCount = await prisma.message.count({ where: { type: 'system', deleted: false } });

    // Traffic events summary
    const trafficEvents = await prisma.trafficEvent.count();
    const anomalousEvents = await prisma.trafficEvent.count({ where: { isAnomalous: true } });

    res.json({
      overview: { totalDevices, totalMessages, totalFiles, totalGroups, quarantined, onlineCount },
      userStats,
      hourlyDistribution,
      messageTypes: { chat: chatCount, clipboard: clipboardCount, system: systemCount },
      traffic: { total: trafficEvents, anomalous: anomalousEvents },
      serverUptime: process.uptime(),
      serverIp: getLocalIp()
    });
  } catch (err) {
    console.error('Admin stats error:', err);
    res.status(500).json({ error: err.message });
  }
});

// Admin: all traffic events
app.get('/api/admin/traffic', async (req, res) => {
  try {
    const limit = parseInt(req.query.limit) || 100;
    const events = await prisma.trafficEvent.findMany({
      orderBy: { timestamp: 'desc' },
      take: limit
    });
    res.json(events);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ─── ANOMALY ROUTES ─────────────────────────────────────────────────────────

app.get('/api/anomaly/status', (req, res) => {
  try {
    const { isMLOnline } = require('./services/anomalyBridge');
    res.json({
      mlOnline: isMLOnline(),
      detectionMode: isMLOnline() ? 'neural_network' : 'rule_based'
    });
  } catch {
    res.json({ mlOnline: false, detectionMode: 'rule_based' });
  }
});

app.get('/api/anomaly/scores', (req, res) => {
  try {
    const { getLatestScores } = require('./services/anomalyBridge');
    res.json(getLatestScores());
  } catch {
    res.json([]);
  }
});

app.post('/api/quarantine/appeal', async (req, res) => {
  try {
    const { ip } = req.body;
    const { handleAppeal } = require('./services/anomalyBridge');
    const result = await handleAppeal(ip);
    res.json(result);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ─── SPA FALLBACK ───────────────────────────────────────────────────────────

app.get('{*path}', (req, res) => {
  res.sendFile(path.join(clientDist, 'index.html'));
});

// ─── SOCKET.IO — the real-time backbone ─────────────────────────────────────

io.on('connection', (socket) => {
  console.log(`[Socket] New connection: ${socket.id}`);

  // Client registers with its UUID
  socket.on('register', async (data) => {
    const { clientId, displayName, avatarColor } = data || {};
    if (!clientId) return;

    const virtualIp = `web-${clientId.slice(0, 8)}`;

    webClients.set(clientId, {
      socketId: socket.id,
      ip: socket.handshake.address,
      virtualIp,
      displayName: displayName || 'Anonymous',
      avatarColor: avatarColor || '#7000FF'
    });

    // Update device lastSeen
    try {
      await prisma.device.upsert({
        where: { ip: virtualIp },
        update: { lastSeen: new Date(), displayName, avatarColor },
        create: { ip: virtualIp, displayName, avatarColor, hostname: `web-${clientId.slice(0, 8)}` }
      });
    } catch (e) { /* ignore */ }

    // Broadcast that a new device came online
    io.emit('device:online', { ip: virtualIp, displayName, avatarColor });
    console.log(`[Socket] Registered client: ${clientId} -> ${displayName} (${virtualIp})`);
  });

  // ─── CHAT via Socket.IO ─────────────────────────────────────────────────
  socket.on('chat:send', async (data) => {
    const { clientId, targetIp, text, type, isSpoiler, expiresIn } = data || {};
    if (!clientId || !targetIp || !text) return;

    try {
      const myVirtualIp = `web-${clientId.slice(0, 8)}`;
      const myDevice = await prisma.device.findUnique({ where: { ip: myVirtualIp } });
      const targetDevice = await prisma.device.findUnique({ where: { ip: targetIp } });

      if (!myDevice || !targetDevice) {
        socket.emit('chat:error', { error: 'Device not found' });
        return;
      }

      // Compute expiresAt
      let expiresAt = null;
      if (expiresIn && expiresIn > 0) {
        expiresAt = new Date(Date.now() + expiresIn * 1000);
      }

      // Save to DB
      const message = await prisma.message.create({
        data: {
          fromDeviceId: myDevice.id,
          toDeviceId: targetDevice.id,
          type: type || 'chat',
          text,
          isSpoiler: isSpoiler || false,
          expiresAt
        }
      });

      const msgPayload = {
        id: message.id,
        text: message.text,
        type: message.type,
        timestamp: message.timestamp,
        senderIp: myVirtualIp,
        senderName: myDevice.displayName,
        isSpoiler: message.isSpoiler,
        expiresAt: message.expiresAt,
        edited: false
      };

      // Send to sender with isMine=true
      socket.emit('chat:message', { ...msgPayload, isMine: true });

      // Send to target with isMine=false
      const targetClient = [...webClients.entries()].find(([, v]) => v.virtualIp === targetIp);
      if (targetClient) {
        const targetSocket = io.sockets.sockets.get(targetClient[1].socketId);
        if (targetSocket) {
          targetSocket.emit('chat:message', { ...msgPayload, isMine: false });
        }
      }

      // Log telemetry
      try {
        await prisma.trafficEvent.create({
          data: {
            sourceIp: myVirtualIp,
            destIp: targetIp,
            eventType: type || 'chat',
            payloadSize: Buffer.byteLength(text, 'utf8'),
            entropy: computeEntropy(text),
            isAnomalous: false
          }
        });
      } catch (e) { /* telemetry is best-effort */ }

    } catch (err) {
      console.error('chat:send error:', err);
      socket.emit('chat:error', { error: err.message });
    }
  });

  // Handle disconnect
  socket.on('disconnect', () => {
    // Find and remove this socket from webClients
    for (const [cid, client] of webClients) {
      if (client.socketId === socket.id) {
        webClients.delete(cid);
        io.emit('device:offline', { ip: client.virtualIp });
        console.log(`[Socket] Client disconnected: ${cid} (${client.displayName})`);
        break;
      }
    }
  });
});

// Simple Shannon entropy calculator
function computeEntropy(str) {
  if (!str || str.length === 0) return 0;
  const freq = {};
  for (const ch of str) freq[ch] = (freq[ch] || 0) + 1;
  const len = str.length;
  let entropy = 0;
  for (const count of Object.values(freq)) {
    const p = count / len;
    entropy -= p * Math.log2(p);
  }
  return Math.round(entropy * 100) / 100;
}

// ─── EXPIRED MESSAGES CLEANUP ───────────────────────────────────────────────

setInterval(async () => {
  try {
    const now = new Date();
    await prisma.message.deleteMany({ where: { expiresAt: { not: null, lte: now } } });
    await prisma.fileTransfer.deleteMany({ where: { expiresAt: { not: null, lte: now } } });
  } catch (e) { /* silent */ }
}, 60000); // Check every minute

// ─── START ──────────────────────────────────────────────────────────────────

const PORT = process.env.PORT || 3001;
server.listen(PORT, '0.0.0.0', async () => {
  await getSelfDevice();
  console.log(`\n╔════════════════════════════════════════════╗`);
  console.log(`║     NeuroNode Server v2.0                  ║`);
  console.log(`║     http://localhost:${PORT}                  ║`);
  console.log(`║     LAN: http://${getLocalIp()}:${PORT}       ║`);
  console.log(`╚════════════════════════════════════════════╝\n`);

  // Start anomaly bridge (non-critical)
  try {
    const { startAnomalyBridge } = require('./services/anomalyBridge');
    startAnomalyBridge();
  } catch (e) {
    console.log('Anomaly bridge not available (ML features disabled)');
  }
});

// Export for other modules
module.exports = { io, webClients, getLocalIp, getSelfDevice };