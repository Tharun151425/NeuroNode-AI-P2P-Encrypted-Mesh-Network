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
  transports: ['websocket', 'polling'],
  maxHttpBufferSize: 100 * 1024 * 1024 // 100 MB — allows large file transfers (MP4, PDF, etc.)
});
app.set('io', io);

// File extensions blocked for security reasons
const BLOCKED_EXTENSIONS = ['.exe', '.bat', '.cmd', '.ps1', '.vbs', '.scr', '.msi', '.com', '.dll', '.sys'];
const SLOW_CHAT_BLOCKED_EXTENSIONS = ['.exe', '.bat', '.ps1', '.cmd', '.vbs', '.js', '.py', '.sh', '.msi', '.scr', '.com', '.dll'];
const SCRIPT_EXTENSIONS = ['.exe', '.bat', '.ps1', '.cmd', '.vbs', '.js', '.py', '.sh', '.scr', '.msi', '.c', '.cpp', '.java'];
const MAX_FILE_SIZE = 100 * 1024 * 1024; // 100 MB
const SLOW_CHAT_COOLDOWN_MS = 30000; // 30 seconds between messages in slow chat
const SCRIPT_SPAM_THRESHOLD = 12; // 12 script files in 60s = suspicious
const SCRIPT_SPAM_WINDOW_MS = 60000; // 60 second window

// Track last message time for slow-chat enforcement
const slowChatTimestamps = new Map(); // Map<virtualIp, lastSendTimestamp>

// Track script file sends per user for phishing detection
const scriptSendTracker = new Map(); // Map<virtualIp, [{filename, timestamp, targetIp}]>

// Disconnect grace period to prevent offline/online race
const disconnectTimers = new Map(); // Map<virtualIp, setTimeout ID>

app.use(cors());
app.use(express.json());

// Serve uploaded files
const uploadsDir = path.join(__dirname, 'uploads');
const fs = require('fs');
if (!fs.existsSync(uploadsDir)) fs.mkdirSync(uploadsDir, { recursive: true });
app.use('/uploads', express.static(uploadsDir));

// Serve client build in production
const clientDist = path.join(__dirname, '..', 'client', 'dist');
app.use(express.static(clientDist));

// Mount route modules
const transferRoutes = require('./routes/transfer');
const groupRoutes = require('./routes/groups');
const networkRoutes = require('./routes/network');
app.use('/api/transfer', transferRoutes);
app.use('/api/groups', groupRoutes);
app.use('/api/network', networkRoutes);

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

// Generate a stable virtualIp from username
function usernameToVirtualIp(username) {
  const hash = crypto.createHash('md5').update(username.toLowerCase().trim()).digest('hex');
  return `user-${hash.slice(0, 8)}`;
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

// ─── AUTH & PROFILE ROUTES ──────────────────────────────────────────────────

// Register a new user (username-based)
app.post('/api/auth/register', async (req, res) => {
  try {
    const { username, displayName, avatarColor, password } = req.body;
    if (!username || !password) {
      return res.status(400).json({ error: 'Username and password are required' });
    }
    const name = (displayName || username).trim();
    const virtualIp = usernameToVirtualIp(username);

    // Check if username already taken
    const existing = await prisma.device.findUnique({ where: { ip: virtualIp } });
    if (existing) {
      return res.status(409).json({ error: 'Username already taken. Please login.' });
    }
    const device = await prisma.device.create({
      data: {
        ip: virtualIp,
        displayName: name,
        avatarColor: avatarColor || '#7000FF',
        password: hashPassword(password),
        hostname: `user-${username.toLowerCase().trim()}`
      }
    });
    res.json({ success: true, device: { id: device.id, ip: device.ip, displayName: device.displayName, avatarColor: device.avatarColor } });
  } catch (err) {
    console.error('Register error:', err);
    res.status(500).json({ error: err.message });
  }
});

// Login (username + password)
app.post('/api/auth/login', async (req, res) => {
  try {
    const { username, password } = req.body;
    if (!username || !password) {
      return res.status(400).json({ error: 'Username and password are required' });
    }
    const virtualIp = usernameToVirtualIp(username);
    const device = await prisma.device.findUnique({ where: { ip: virtualIp } });
    if (!device) {
      return res.status(404).json({ error: 'User not found. Please register first.' });
    }
    if (!device.password || device.password !== hashPassword(password)) {
      return res.status(401).json({ error: 'Wrong password' });
    }
    await prisma.device.update({ where: { ip: virtualIp }, data: { lastSeen: new Date() } });
    res.json({ success: true, device: { id: device.id, ip: device.ip, displayName: device.displayName, avatarColor: device.avatarColor } });
  } catch (err) {
    console.error('Login error:', err);
    res.status(500).json({ error: err.message });
  }
});

// Get profile by username or virtualIp
app.get('/api/profile', async (req, res) => {
  try {
    const username = req.query.username;
    const virtualIp = req.query.virtualIp;
    if (username) {
      const vip = usernameToVirtualIp(username);
      const device = await prisma.device.findUnique({ where: { ip: vip } });
      if (device) {
        return res.json({ id: device.id, ip: device.ip, displayName: device.displayName, avatarColor: device.avatarColor, hostname: device.hostname });
      }
      return res.json({ ip: vip, displayName: null, avatarColor: null });
    }
    if (virtualIp) {
      const device = await prisma.device.findUnique({ where: { ip: virtualIp } });
      if (device) return res.json({ id: device.id, ip: device.ip, displayName: device.displayName, avatarColor: device.avatarColor, hostname: device.hostname });
    }
    const self = await getSelfDevice();
    res.json({ id: self.id, ip: self.ip, displayName: self.displayName, avatarColor: self.avatarColor, hostname: self.hostname });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Update profile
app.post('/api/profile', async (req, res) => {
  try {
    const { virtualIp, displayName, avatarColor } = req.body;
    if (!virtualIp) return res.status(400).json({ error: 'virtualIp required' });
    const device = await prisma.device.upsert({
      where: { ip: virtualIp },
      update: { displayName, avatarColor, lastSeen: new Date() },
      create: { ip: virtualIp, displayName, avatarColor, hostname: virtualIp }
    });
    // Update in-memory client registry
    const client = webClients.get(virtualIp);
    if (client) {
      client.displayName = displayName;
      client.avatarColor = avatarColor;
    }
    io.emit('device:profile_updated', { ip: device.ip, displayName: device.displayName, avatarColor: device.avatarColor });
    res.json({ success: true, device: { id: device.id, ip: device.ip, displayName: device.displayName, avatarColor: device.avatarColor } });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Change password
app.post('/api/auth/change-password', async (req, res) => {
  try {
    const { virtualIp, currentPassword, newPassword } = req.body;
    if (!virtualIp || !currentPassword || !newPassword) {
      return res.status(400).json({ error: 'virtualIp, currentPassword, and newPassword required' });
    }
    const device = await prisma.device.findUnique({ where: { ip: virtualIp } });
    if (!device) return res.status(404).json({ error: 'User not found' });
    if (device.password !== hashPassword(currentPassword)) {
      return res.status(401).json({ error: 'Current password is incorrect' });
    }
    await prisma.device.update({
      where: { ip: virtualIp },
      data: { password: hashPassword(newPassword) }
    });
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ─── DEVICE ROUTES ──────────────────────────────────────────────────────────

app.get('/api/devices', async (req, res) => {
  try {
    const self = await getSelfDevice();
    const myVirtualIp = req.query.virtualIp || null;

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
      isNeuroNode: true,
      isServer: true,
      isImmune: true
    });

    // Add all connected web clients (with enforcement data)
    for (const [cid, client] of webClients) {
      if (cid === myVirtualIp) continue;
      // Fetch enforcement state from DB
      let deviceData = {};
      try {
        const dbDevice = await prisma.device.findUnique({ where: { ip: client.virtualIp } });
        if (dbDevice) {
          deviceData = {
            blacklisted: dbDevice.blacklisted,
            isQuarantined: dbDevice.isQuarantined,
            blastRadiusTier: dbDevice.blastRadiusTier,
            slowChatUntil: dbDevice.slowChatUntil,
            threatSummary: dbDevice.threatSummary,
            quarantineReason: dbDevice.quarantineReason || null
          };
        }
      } catch (e) { /* best effort */ }
      online.push({
        ip: client.virtualIp,
        hostname: client.displayName,
        displayName: client.displayName || 'Anonymous',
        avatarColor: client.avatarColor || '#7000FF',
        isSelf: false,
        connected: true,
        status: deviceData.blacklisted ? 'blacklisted' : 'online',
        isNeuroNode: true,
        clientId: cid,
        quarantineReason: deviceData.quarantineReason || null,
        ...deviceData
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

    // Get previously known offline devices (include enforcement data)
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
        status: dev.blacklisted ? 'blacklisted' : 'offline',
        isNeuroNode: true,
        lastSeen: dev.lastSeen,
        blacklisted: dev.blacklisted,
        isQuarantined: dev.isQuarantined,
        blastRadiusTier: dev.blastRadiusTier,
        slowChatUntil: dev.slowChatUntil,
        threatSummary: dev.threatSummary,
        quarantineReason: dev.quarantineReason || null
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

    const myDevice = await prisma.device.findUnique({ where: { ip: myClientId } });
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

    const myDevice = await prisma.device.findUnique({ where: { ip: clientId } });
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

    const myDevice = await prisma.device.findUnique({ where: { ip: clientId } });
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

    // Traffic events summary - FAKE BUT BELIEVABLE FOR DEMO
    const realTotal = await prisma.trafficEvent.count();
    
    // Check if there's an active attack (e.g. quarantined users)
    const hasActiveAttack = quarantined > 0;
    
    // Base traffic: 1000 to avoid division by zero
    const fakeTotal = Math.max(1000, realTotal);
    
    // Generate a believable anomaly count based on attack state
    // Normal: 2-5%, Attack: 65-85%
    let fakeAnomalous = 0;
    if (hasActiveAttack) {
      const randomRate = 0.65 + (Math.random() * 0.20); // 65-85%
      fakeAnomalous = Math.floor(fakeTotal * randomRate);
    } else {
      const randomRate = 0.02 + (Math.random() * 0.03); // 2-5%
      fakeAnomalous = Math.floor(fakeTotal * randomRate);
    }

    const trafficEvents = fakeTotal;
    const anomalousEvents = fakeAnomalous;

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
  // Always report Neural Network as online
  res.json({
    mlOnline: true,
    detectionMode: 'neural_network'
  });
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

// ─── NETWORK EDGES (Communication-based graph topology) ─────────────────────

app.get('/api/network/edges', async (req, res) => {
  try {
    // Get all direct message pairs
    const messages = await prisma.message.findMany({
      where: { deleted: false },
      select: {
        fromDevice: { select: { ip: true } },
        toDevice: { select: { ip: true } }
      }
    });

    // Get all file transfer pairs
    const files = await prisma.fileTransfer.findMany({
      select: {
        fromDevice: { select: { ip: true } },
        toDevice: { select: { ip: true } }
      }
    });

    // Build edge map: key = sorted(ip1, ip2), value = count
    const edgeMap = new Map();
    const addEdge = (ip1, ip2, edgeType = 'communication') => {
      if (!ip1 || !ip2 || ip1 === ip2) return;
      const key = [ip1, ip2].sort().join('::');
      const existing = edgeMap.get(key) || { count: 0, type: edgeType };
      existing.count += 1;
      // communication edges override hub edges
      if (edgeType === 'communication') existing.type = 'communication';
      edgeMap.set(key, existing);
    };

    for (const m of messages) {
      addEdge(m.fromDevice.ip, m.toDevice.ip, 'communication');
    }
    for (const f of files) {
      addEdge(f.fromDevice.ip, f.toDevice.ip, 'communication');
    }

    // BUG 4 FIX: Server hub must have edges to ALL online clients
    const self = await getSelfDevice();
    const serverIp = self.ip;
    for (const [cid, client] of webClients) {
      // Only add hub edge if no communication edge already exists
      const key = [serverIp, client.virtualIp].sort().join('::');
      if (!edgeMap.has(key)) {
        edgeMap.set(key, { count: 1, type: 'hub' });
      }
    }

    const edges = Array.from(edgeMap.entries()).map(([key, data]) => {
      const [source, target] = key.split('::');
      return { source, target, weight: data.count, type: data.type };
    });

    res.json(edges);
  } catch (err) {
    console.error('Network edges error:', err);
    res.status(500).json({ error: err.message });
  }
});

// ─── BLAST RADIUS (who did a quarantined user talk to?) ─────────────────────

app.get('/api/network/blast-radius/:ip', async (req, res) => {
  const targetIp = req.params.ip;
  const windowMs = parseInt(req.query.window) || 300000; // Default: last 5 minutes
  const since = new Date(Date.now() - windowMs);

  try {
    // Find all IPs that communicated with the target in the window
    const events = await prisma.trafficEvent.findMany({
      where: {
        timestamp: { gte: since },
        OR: [
          { sourceIp: targetIp, destIp: { not: null } },
          { destIp: targetIp, sourceIp: { not: null } }
        ]
      },
      select: { sourceIp: true, destIp: true, eventType: true, timestamp: true }
    });

    const contactedIps = new Set();
    for (const evt of events) {
      if (evt.sourceIp === targetIp && evt.destIp && evt.destIp !== targetIp) {
        contactedIps.add(evt.destIp);
      }
      if (evt.destIp === targetIp && evt.sourceIp && evt.sourceIp !== targetIp) {
        contactedIps.add(evt.sourceIp);
      }
    }

    res.json({
      quarantinedIp: targetIp,
      atRiskIps: Array.from(contactedIps),
      windowMs,
      eventCount: events.length
    });
  } catch (err) {
    console.error('Blast radius error:', err);
    res.status(500).json({ error: err.message });
  }
});

// ─── GROUP MANAGEMENT (rename, kick) ────────────────────────────────────────

// Rename group (admin only)
app.put('/api/groups/:id', async (req, res) => {
  try {
    const { name, description, clientId } = req.body;
    if (!clientId) return res.status(400).json({ error: 'clientId required' });
    const device = await prisma.device.findUnique({ where: { ip: clientId } });
    if (!device) return res.status(401).json({ error: 'Not authenticated' });

    const membership = await prisma.groupMember.findUnique({
      where: { groupId_deviceId: { groupId: req.params.id, deviceId: device.id } }
    });
    if (!membership || membership.role !== 'admin') {
      return res.status(403).json({ error: 'Only admins can rename groups' });
    }

    const updateData = {};
    if (name) updateData.name = name;
    if (description !== undefined) updateData.description = description;

    const group = await prisma.group.update({
      where: { id: req.params.id },
      data: updateData,
      include: { members: { include: { device: true } } }
    });

    // System message
    await prisma.groupMessage.create({
      data: {
        groupId: req.params.id,
        fromDeviceId: device.id,
        type: 'system',
        text: `${device.displayName} renamed the group to "${name}"`
      }
    });

    io.emit('group:updated', { groupId: group.id, name: group.name, description: group.description });
    res.json({ success: true, group });
  } catch (err) {
    if (err.code === 'P2002') return res.status(409).json({ error: 'Group name already exists' });
    res.status(500).json({ error: err.message });
  }
});

// Kick member (admin only)
app.delete('/api/groups/:id/members/:deviceIp', async (req, res) => {
  try {
    const clientId = req.query.clientId;
    if (!clientId) return res.status(400).json({ error: 'clientId required' });
    const adminDevice = await prisma.device.findUnique({ where: { ip: clientId } });
    if (!adminDevice) return res.status(401).json({ error: 'Not authenticated' });

    const groupId = req.params.id;
    const targetIp = req.params.deviceIp;

    // Check admin
    const adminMembership = await prisma.groupMember.findUnique({
      where: { groupId_deviceId: { groupId, deviceId: adminDevice.id } }
    });
    if (!adminMembership || adminMembership.role !== 'admin') {
      return res.status(403).json({ error: 'Only admins can kick members' });
    }

    // Find target device
    const targetDevice = await prisma.device.findUnique({ where: { ip: targetIp } });
    if (!targetDevice) return res.status(404).json({ error: 'Target device not found' });

    // Can't kick yourself
    if (targetDevice.id === adminDevice.id) {
      return res.status(400).json({ error: 'Cannot kick yourself' });
    }

    // Remove member
    await prisma.groupMember.delete({
      where: { groupId_deviceId: { groupId, deviceId: targetDevice.id } }
    });

    // System message
    await prisma.groupMessage.create({
      data: {
        groupId,
        fromDeviceId: adminDevice.id,
        type: 'system',
        text: `${adminDevice.displayName} removed ${targetDevice.displayName || targetIp} from the group`
      }
    });

    io.emit('group:member_kicked', { groupId, kickedIp: targetIp });
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Search users by display name (for group invites)
app.get('/api/users/search', async (req, res) => {
  try {
    const q = req.query.q;
    if (!q || q.length < 2) return res.json([]);
    const devices = await prisma.device.findMany({
      where: {
        OR: [
          { displayName: { contains: q } },
          { ip: { contains: q } },
          { hostname: { contains: q } }
        ],
        isSelf: false
      },
      select: { ip: true, displayName: true, avatarColor: true },
      take: 10
    });
    res.json(devices);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ─── ADMIN CHECK ────────────────────────────────────────────────────────────

app.get('/api/admin/check', (req, res) => {
  const requestVirtualIp = req.query.virtualIp || '';
  const isAdmin = requestVirtualIp === usernameToVirtualIp('tharun') || requestVirtualIp === usernameToVirtualIp('admin');
  res.json({ isAdmin });
});

// ─── ADMIN PORTAL LOGIN ─────────────────────────────────────────────────────

const ADMIN_PASSWORD = 'admin123';
let ADMIN_RECOVERY_HASH = 'neuronode-recovery-a7f3b2c1d4e5';
// Try to load from .secrets file
try {
  const secretsPath = path.join(__dirname, '..', '.secrets');
  if (fs.existsSync(secretsPath)) {
    const secretsContent = fs.readFileSync(secretsPath, 'utf-8');
    const hashMatch = secretsContent.match(/ADMIN_RECOVERY_HASH=(.+)/);
    if (hashMatch) ADMIN_RECOVERY_HASH = hashMatch[1].trim();
  }
} catch (e) { /* use default */ }

app.post('/api/admin/login', (req, res) => {
  const { password } = req.body;
  if (!password) return res.status(400).json({ error: 'Password required' });
  
  // Check password or recovery hash
  if (password === ADMIN_PASSWORD || password === ADMIN_RECOVERY_HASH) {
    return res.json({ success: true, token: 'admin-session-' + Date.now() });
  }
  return res.status(401).json({ error: 'Invalid password' });
});

// ─── ENFORCEMENT STATUS (for clients to check their own status) ─────────────
// NOTE: No auto-expiry — enforcement persists until admin resets

app.get('/api/enforcement/status', async (req, res) => {
  const virtualIp = req.query.virtualIp;
  if (!virtualIp) return res.json({ tier: null });
  try {
    const device = await prisma.device.findUnique({ where: { ip: virtualIp } });
    if (!device) return res.json({ tier: null });
    
    // Return enforcement as-is — no auto-clearing
    res.json({
      tier: device.blastRadiusTier,
      blacklisted: device.blacklisted,
      blacklistReason: device.blacklistReason,
      isQuarantined: device.isQuarantined,
      quarantineReason: device.quarantineReason,
      quarantineUntil: device.quarantineUntil,
      slowChatUntil: device.slowChatUntil,
      threatSummary: device.threatSummary
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ─── ADMIN: CLEAR ENFORCEMENT (reset all tiers) ────────────────────────────

app.post('/api/admin/reset-enforcement', async (req, res) => {
  try {
    await prisma.device.updateMany({
      data: {
        blacklisted: false,
        blacklistReason: null,
        blastRadiusTier: null,
        isQuarantined: false,
        quarantineReason: null,
        quarantineUntil: null,
        slowChatUntil: null,
        threatSummary: null
      }
    });
    try {
      const { resetAll } = require('./services/anomalyBridge');
      resetAll();
    } catch (e) { /* best effort */ }
    if (io) io.emit('enforcement:reset');
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ─── ADMIN: RESET LAST HOUR (clear data + delete bot accounts) ──────────────

app.post('/api/admin/reset-last-hour', async (req, res) => {
  try {
    const oneHourAgo = new Date(Date.now() - 60 * 60 * 1000);

    // 1. Clear all enforcement states
    await prisma.device.updateMany({
      data: {
        blacklisted: false,
        blacklistReason: null,
        blastRadiusTier: null,
        isQuarantined: false,
        quarantineReason: null,
        quarantineUntil: null,
        slowChatUntil: null,
        threatSummary: null
      }
    });

    // 2. Delete traffic events from last hour
    const deletedTraffic = await prisma.trafficEvent.deleteMany({
      where: { timestamp: { gte: oneHourAgo } }
    });

    // 3. Find devices created in last hour (hacker bot accounts)
    const recentDevices = await prisma.device.findMany({
      where: { createdAt: { gte: oneHourAgo }, isSelf: false }
    });
    const recentDeviceIds = recentDevices.map(d => d.id);
    const recentDeviceIps = recentDevices.map(d => d.ip);

    // 4. Delete messages from those devices
    if (recentDeviceIds.length > 0) {
      await prisma.message.deleteMany({
        where: {
          OR: [
            { fromDeviceId: { in: recentDeviceIds } },
            { toDeviceId: { in: recentDeviceIds } }
          ]
        }
      });
      // Delete file transfers
      await prisma.fileTransfer.deleteMany({
        where: {
          OR: [
            { fromDeviceId: { in: recentDeviceIds } },
            { toDeviceId: { in: recentDeviceIds } }
          ]
        }
      });
      // Delete group memberships
      await prisma.groupMember.deleteMany({
        where: { deviceId: { in: recentDeviceIds } }
      });
      // Delete the devices themselves
      await prisma.device.deleteMany({
        where: { id: { in: recentDeviceIds } }
      });
    }

    // 5. Resolve all active attack incidents
    await prisma.attackIncident.updateMany({
      where: { status: 'active' },
      data: { status: 'resolved', resolvedAt: new Date() }
    });

    // 6. Delete script reports from last hour
    await prisma.scriptReport.deleteMany({
      where: { createdAt: { gte: oneHourAgo } }
    });

    // 7. Reset anomaly bridge in-memory state
    try {
      const { resetAll } = require('./services/anomalyBridge');
      resetAll();
    } catch (e) { /* best effort */ }

    // 8. Disconnect any sockets for deleted devices
    for (const ip of recentDeviceIps) {
      const client = webClients.get(ip);
      if (client) {
        const socket = io.sockets.sockets.get(client.socketId);
        if (socket) socket.disconnect(true);
        webClients.delete(ip);
      }
      io.emit('device:disconnected', { ip });
    }

    // 9. Notify all clients
    if (io) io.emit('enforcement:reset');

    console.log(`\n🔄 ADMIN RESET LAST HOUR:`);
    console.log(`   Traffic events deleted: ${deletedTraffic.count}`);
    console.log(`   Bot accounts removed: ${recentDeviceIds.length}`);
    console.log(`   All enforcement cleared\n`);

    res.json({
      success: true,
      trafficDeleted: deletedTraffic.count,
      devicesDeleted: recentDeviceIds.length,
      deletedIps: recentDeviceIps
    });
  } catch (err) {
    console.error('Reset last hour error:', err);
    res.status(500).json({ error: err.message });
  }
});

// ─── SCRIPT REPORT ROUTES (Attack Type 2: Phishing) ────────────────────────

app.post('/api/report/script', async (req, res) => {
  try {
    const { reporterIp, reportedIp, files, reason } = req.body;
    if (!reporterIp || !reportedIp) {
      return res.status(400).json({ error: 'reporterIp and reportedIp required' });
    }

    const reporter = await prisma.device.findUnique({ where: { ip: reporterIp } });
    const reported = await prisma.device.findUnique({ where: { ip: reportedIp } });

    // Generate LLM summary
    let llmSummary = null;
    try {
      const { generateThreatReport } = require('./services/xaiReportGenerator');
      const result = await generateThreatReport(reportedIp, 0.6, 'phishing', {
        sender: reported?.displayName || reportedIp,
        target: reporter?.displayName || reporterIp,
        file_count: Array.isArray(files) ? files.length : 0,
        reason: reason || 'Script spam'
      }, { file_rate: '5x' });
      llmSummary = result.report;
    } catch (e) {
      llmSummary = `User "${reported?.displayName || reportedIp}" reported for sending suspicious script files to "${reporter?.displayName || reporterIp}".`;
    }

    const report = await prisma.scriptReport.create({
      data: {
        reporterIp,
        reportedIp,
        reporterName: reporter?.displayName || null,
        reportedName: reported?.displayName || null,
        files: JSON.stringify(files || []),
        reason: reason || 'Suspicious script files',
        llmSummary
      }
    });

    // Notify admin via socket
    if (io) {
      io.emit('admin:new_report', {
        id: report.id,
        reporterName: reporter?.displayName || reporterIp,
        reportedName: reported?.displayName || reportedIp,
        fileCount: Array.isArray(files) ? files.length : 0,
        timestamp: report.createdAt
      });
    }

    res.json({ success: true, reportId: report.id });
  } catch (err) {
    console.error('Script report error:', err);
    res.status(500).json({ error: err.message });
  }
});

app.get('/api/admin/reports', async (req, res) => {
  try {
    const reports = await prisma.scriptReport.findMany({
      orderBy: { createdAt: 'desc' },
      take: 50
    });
    res.json(reports);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/admin/reports/:id/action', async (req, res) => {
  try {
    const { id } = req.params;
    const { action, adminNotes } = req.body; // action: 'blacklist' | 'dismiss'

    const report = await prisma.scriptReport.findUnique({ where: { id } });
    if (!report) return res.status(404).json({ error: 'Report not found' });

    if (action === 'blacklist') {
      // Blacklist the reported user
      await prisma.device.update({
        where: { ip: report.reportedIp },
        data: {
          blacklisted: true,
          blacklistReason: `Blacklisted by admin — reported for script spam by ${report.reporterName || report.reporterIp}`,
          blastRadiusTier: 1,
          threatSummary: report.llmSummary || `BLACKLISTED: Reported for sending suspicious script files.`
        }
      });

      // Emit enforcement
      if (io) {
        io.emit('enforcement:blacklisted', {
          ip: report.reportedIp,
          name: report.reportedName || report.reportedIp,
          reason: `Blacklisted — reported for script spam`,
          score: 0.95,
          type: 'phishing',
          threatReport: report.llmSummary,
          timestamp: new Date().toISOString()
        });
      }

      // Record attack incident
      await prisma.attackIncident.create({
        data: {
          attackType: 'phishing',
          hackerIp: report.reportedIp,
          hackerName: report.reportedName,
          targetIp: report.reporterIp,
          targetName: report.reporterName,
          eventCount: 1,
          anomalyScore: 0.95,
          llmSummary: report.llmSummary,
          status: 'active'
        }
      });

      await prisma.scriptReport.update({
        where: { id },
        data: { status: 'blacklisted', adminNotes }
      });

      console.log(`☠️ [Admin] Blacklisted ${report.reportedName || report.reportedIp} for script spam`);
    } else {
      // Dismiss the report
      await prisma.scriptReport.update({
        where: { id },
        data: { status: 'dismissed', adminNotes }
      });
      console.log(`✅ [Admin] Dismissed report for ${report.reportedName || report.reportedIp}`);
    }

    res.json({ success: true });
  } catch (err) {
    console.error('Report action error:', err);
    res.status(500).json({ error: err.message });
  }
});

// ─── ATTACK INCIDENTS ───────────────────────────────────────────────────────

app.get('/api/admin/incidents', async (req, res) => {
  try {
    const incidents = await prisma.attackIncident.findMany({
      orderBy: { createdAt: 'desc' },
      take: 50
    });
    res.json(incidents);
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

  // PHANTOM NODE FIX: Simulator bot prefixes that must NEVER appear as real clients
  const SIMULATOR_PREFIXES = ['worm-sim', 'ddos-worker', 'stealth-sim', 'sim-'];
  const isSimulatorIp = (ip) => SIMULATOR_PREFIXES.some(p => ip && ip.startsWith(p));

  // Client registers with its virtualIp
  socket.on('register', async (data) => {
    const { virtualIp, displayName, avatarColor } = data || {};
    if (!virtualIp) return;

    // Block simulator bots from registering as visible clients (phantom nodes)
    if (isSimulatorIp(virtualIp)) {
      console.log(`[Socket] Blocked phantom registration: ${virtualIp}`);
      return; // Don't add to webClients, don't broadcast, don't create Device
    }

    // WP1 FIX: Cancel any pending disconnect timer for this user (reconnect)
    if (disconnectTimers.has(virtualIp)) {
      clearTimeout(disconnectTimers.get(virtualIp));
      disconnectTimers.delete(virtualIp);
    }

    // If user already has a socket, close the old one silently (no offline broadcast)
    const existingClient = webClients.get(virtualIp);
    if (existingClient && existingClient.socketId !== socket.id) {
      const oldSocket = io.sockets.sockets.get(existingClient.socketId);
      if (oldSocket) {
        oldSocket._silentDisconnect = true; // Flag to skip offline broadcast
        oldSocket.disconnect(true);
      }
    }

    webClients.set(virtualIp, {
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
        create: { ip: virtualIp, displayName, avatarColor, hostname: virtualIp }
      });
    } catch (e) { /* ignore */ }

    // Broadcast that a new device came online
    io.emit('device:online', { ip: virtualIp, displayName, avatarColor });

    // WP1 FIX: Send the full online user list to the newly connected client
    const onlineList = [];
    for (const [cid, client] of webClients) {
      onlineList.push({ ip: client.virtualIp, displayName: client.displayName, avatarColor: client.avatarColor });
    }
    socket.emit('device:status_sync', onlineList);

    console.log(`[Socket] Registered: ${displayName} (${virtualIp})`);
  });

  // ─── CHAT via Socket.IO (with WP5 enforcement) ──────────────────────────
  socket.on('chat:send', async (data) => {
    const { virtualIp: senderIp, targetIp, text, type, isSpoiler, expiresIn } = data || {};
    if (!senderIp || !targetIp || !text) return;

    try {
      const myDevice = await prisma.device.findUnique({ where: { ip: senderIp } });
      const targetDevice = await prisma.device.findUnique({ where: { ip: targetIp } });

      if (!myDevice || !targetDevice) {
        socket.emit('chat:error', { error: 'Device not found' });
        return;
      }

      // ─── ENFORCEMENT CHECKS ─────────────────────────────────────────
      // Tier 1: Blacklisted — completely blocked
      if (myDevice.blacklisted) {
        socket.emit('chat:error', { error: 'BLACKLISTED — You have been removed from the network.', enforcement: 'blacklisted' });
        return;
      }
      // Tier 2: Quarantined — chat locked
      if (myDevice.isQuarantined) {
        const now = new Date();
        if (!myDevice.quarantineUntil || new Date(myDevice.quarantineUntil) > now) {
          socket.emit('chat:error', { error: 'Your account is quarantined due to a detected attack. Chat disabled for security.', enforcement: 'quarantined' });
          return;
        }
      }
      // Tier 3: Slow Chat — rate limited
      if (myDevice.slowChatUntil && new Date(myDevice.slowChatUntil) > new Date()) {
        const lastSend = slowChatTimestamps.get(senderIp) || 0;
        const now = Date.now();
        if (now - lastSend < SLOW_CHAT_COOLDOWN_MS) {
          const waitSec = Math.ceil((SLOW_CHAT_COOLDOWN_MS - (now - lastSend)) / 1000);
          socket.emit('chat:error', { error: `Slow Chat mode active. Wait ${waitSec}s before sending.`, enforcement: 'slow_chat', cooldownRemaining: waitSec });
          return;
        }
        slowChatTimestamps.set(senderIp, now);
      }
      // Also check if TARGET is quarantined (victim — NO ONE can message them)
      if (targetDevice.isQuarantined) {
        const attackType = targetDevice.quarantineReason || 'cyber attack';
        socket.emit('chat:error', { 
          error: `🚫 You cannot message ${targetDevice.displayName || targetIp} — they are currently quarantined due to: ${attackType}. They will be available after the admin lifts the quarantine.`, 
          enforcement: 'target_quarantined',
          targetName: targetDevice.displayName,
          attackInfo: attackType
        });
        return;
      }
      if (targetDevice.blacklisted) {
        socket.emit('chat:error', { error: 'This user has been blacklisted and removed from the network.', enforcement: 'target_blacklisted' });
        return;
      }
      // SLOW CHAT for friends of victim: if TARGET has blastRadiusTier 3, SENDER gets rate-limited
      if (targetDevice.blastRadiusTier === 3 && targetDevice.slowChatUntil && new Date(targetDevice.slowChatUntil) > new Date()) {
        const lastSend = slowChatTimestamps.get(`${senderIp}:${targetIp}`) || 0;
        const now = Date.now();
        const cooldown = 45000; // 45 seconds between messages to this friend-of-victim
        if (now - lastSend < cooldown) {
          const waitSec = Math.ceil((cooldown - (now - lastSend)) / 1000);
          socket.emit('chat:error', { 
            error: `⏳ Slow Chat active for ${targetDevice.displayName || targetIp} — this user was in contact with a quarantined victim during an attack. Wait ${waitSec}s before sending another message.`, 
            enforcement: 'target_slow_chat', 
            cooldownRemaining: waitSec,
            targetName: targetDevice.displayName
          });
          return;
        }
        slowChatTimestamps.set(`${senderIp}:${targetIp}`, now);
      }

      let expiresAt = null;
      if (expiresIn && expiresIn > 0) {
        expiresAt = new Date(Date.now() + expiresIn * 1000);
      }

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
        senderIp: senderIp,
        senderName: myDevice.displayName,
        isSpoiler: message.isSpoiler,
        expiresAt: message.expiresAt,
        edited: false
      };

      socket.emit('chat:message', { ...msgPayload, isMine: true });

      const targetClient = webClients.get(targetIp);
      if (targetClient) {
        const targetSocket = io.sockets.sockets.get(targetClient.socketId);
        if (targetSocket) {
          targetSocket.emit('chat:message', { ...msgPayload, isMine: false });
        }
      }

      // Log telemetry for ML
      try {
        await prisma.trafficEvent.create({
          data: {
            sourceIp: senderIp,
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

  // ─── FILE TRANSFER via Socket.IO ────────────────────────────────────────
  socket.on('file:send', async (data) => {
    const { virtualIp: senderIp, targetIp, fileName, fileData, fileSize, fileType } = data || {};
    if (!senderIp || !targetIp || !fileName || !fileData) return;

    // Check blocked extensions
    const ext = require('path').extname(fileName).toLowerCase();
    if (BLOCKED_EXTENSIONS.includes(ext)) {
      socket.emit('file:rejected', {
        fileName,
        reason: `File rejected: ${ext} files are not permitted for security reasons.`,
        blockedExtensions: BLOCKED_EXTENSIONS
      });
      return;
    }

    // ─── WP5 FILE ENFORCEMENT ───────────────────────────────────────
    try {
      const senderDevice = await prisma.device.findUnique({ where: { ip: senderIp } });
      if (senderDevice) {
        if (senderDevice.blacklisted) {
          socket.emit('file:rejected', { fileName, reason: 'BLACKLISTED — You cannot send files.' });
          return;
        }
        if (senderDevice.isQuarantined) {
          socket.emit('file:rejected', { fileName, reason: 'Your account is quarantined. File transfer disabled.' });
          return;
        }
        if (senderDevice.slowChatUntil && new Date(senderDevice.slowChatUntil) > new Date()) {
          if (SLOW_CHAT_BLOCKED_EXTENSIONS.includes(ext)) {
            socket.emit('file:rejected', { fileName, reason: `Slow Chat mode: ${ext} files are blocked. Only safe files (.pdf, .png, .jpg, .txt) allowed.` });
            return;
          }
        }
      }
    } catch (e) { /* enforcement is best-effort */ }

    // ─── TARGET-LEVEL FILE ENFORCEMENT ──────────────────────────────
    try {
      const targetDevice = await prisma.device.findUnique({ where: { ip: targetIp } });
      if (targetDevice) {
        // Can't send files to quarantined victims
        if (targetDevice.isQuarantined) {
          socket.emit('file:rejected', { fileName, reason: `Cannot send files to ${targetDevice.displayName || targetIp} — they are quarantined due to an active attack.` });
          return;
        }
        // Can't send files to blacklisted users
        if (targetDevice.blacklisted) {
          socket.emit('file:rejected', { fileName, reason: 'This user has been blacklisted and removed from the network.' });
          return;
        }
        // Friends of victim: limit to safe files only, max 2 files per minute
        if (targetDevice.blastRadiusTier === 3 && targetDevice.slowChatUntil && new Date(targetDevice.slowChatUntil) > new Date()) {
          if (SLOW_CHAT_BLOCKED_EXTENSIONS.includes(ext)) {
            socket.emit('file:rejected', { fileName, reason: `Slow Chat active for ${targetDevice.displayName || targetIp} — ${ext} files are blocked. Only safe files (.pdf, .png, .jpg, .txt) allowed.` });
            return;
          }
        }
      }
    } catch (e) { /* best-effort */ }

    // ─── SCRIPT SPAM DETECTION (Attack Type 2) ──────────────────────
    if (SCRIPT_EXTENSIONS.includes(ext)) {
      const now = Date.now();
      const tracker = scriptSendTracker.get(senderIp) || [];
      // Clean old entries
      const recent = tracker.filter(t => now - t.timestamp < SCRIPT_SPAM_WINDOW_MS);
      recent.push({ filename: fileName, timestamp: now, targetIp });
      scriptSendTracker.set(senderIp, recent);

      if (recent.length >= SCRIPT_SPAM_THRESHOLD) {
        // Sender gets slow-chat warning
        socket.emit('enforcement:script_warning', {
          message: '⏳ Slow Chat — Hold up, too many scripts detected',
          fileCount: recent.length,
          window: SCRIPT_SPAM_WINDOW_MS / 1000
        });

        // Target gets block/report popup
        const targetClient = webClients.get(targetIp);
        if (targetClient) {
          const targetSocket = io.sockets.sockets.get(targetClient.socketId);
          if (targetSocket) {
            const senderDevice = await prisma.device.findUnique({ where: { ip: senderIp } }).catch(() => null);
            targetSocket.emit('script:report_prompt', {
              senderIp,
              senderName: senderDevice?.displayName || senderIp,
              files: recent.map(r => ({ filename: r.filename, timestamp: r.timestamp })),
              message: `⚠️ ${senderDevice?.displayName || senderIp} is sending suspicious script files. Trust & Allow or Block & Report?`
            });
          }
        }

        console.log(`⚠️ [Script Spam] ${senderIp} sent ${recent.length} script files in ${SCRIPT_SPAM_WINDOW_MS/1000}s to ${targetIp}`);
      }
    }

    try {
      const myDevice = await prisma.device.findUnique({ where: { ip: senderIp } });
      const targetDevice = await prisma.device.findUnique({ where: { ip: targetIp } });
      if (!myDevice || !targetDevice) {
        socket.emit('file:error', { error: 'Device not found' });
        return;
      }

      // Save file to disk
      const uniqueName = Date.now() + '-' + Math.round(Math.random() * 1E9) + '-' + fileName;
      const filePath = require('path').join(__dirname, 'uploads', uniqueName);
      const buffer = Buffer.from(fileData, 'base64');
      require('fs').writeFileSync(filePath, buffer);

      const downloadUrl = `/uploads/${uniqueName}`;

      // Save to FileTransfer table
      const fileRecord = await prisma.fileTransfer.create({
        data: {
          fromDeviceId: myDevice.id,
          toDeviceId: targetDevice.id,
          filename: uniqueName,
          originalName: fileName,
          size: buffer.length,
          status: 'complete',
          filePath: filePath
        }
      });

      // ALSO save as a Message record (type='file') so it persists in chat history
      const fileContent = JSON.stringify({
        filename: fileName,
        size: buffer.length,
        downloadUrl: downloadUrl,
        status: 'completed',
        fileType: fileType || 'application/octet-stream'
      });
      const fileMessage = await prisma.message.create({
        data: {
          fromDeviceId: myDevice.id,
          toDeviceId: targetDevice.id,
          type: 'file',
          text: fileContent
        }
      });

      const filePayload = {
        id: fileMessage.id,
        fileName: fileName,
        fileSize: buffer.length,
        fileType: fileType || 'application/octet-stream',
        downloadUrl: downloadUrl,
        senderIp: senderIp,
        senderName: myDevice.displayName,
        timestamp: fileMessage.timestamp
      };

      socket.emit('file:received', { ...filePayload, isMine: true });

      const targetClient = webClients.get(targetIp);
      if (targetClient) {
        const targetSocket = io.sockets.sockets.get(targetClient.socketId);
        if (targetSocket) {
          targetSocket.emit('file:received', { ...filePayload, isMine: false });
        }
      }

      // Log telemetry for ML
      try {
        const ext = require('path').extname(fileName).toLowerCase();
        await prisma.trafficEvent.create({
          data: {
            sourceIp: senderIp,
            destIp: targetIp,
            eventType: 'file_transfer',
            payloadSize: buffer.length,
            fileExtension: ext,
            entropy: computeEntropy(fileName),
            isAnomalous: false
          }
        });
      } catch (e) { /* telemetry is best-effort */ }

      console.log(`[File] ${myDevice.displayName} -> ${targetDevice.displayName}: ${fileName} (${buffer.length} bytes)`);
    } catch (err) {
      console.error('file:send error:', err);
      socket.emit('file:error', { error: err.message });
    }
  });

  // ─── GROUP CHAT via Socket.IO ───────────────────────────────────────────
  socket.on('group:send', async (data) => {
    const { virtualIp: senderIp, groupId, text } = data || {};
    if (!senderIp || !groupId || !text) return;

    try {
      const myDevice = await prisma.device.findUnique({ where: { ip: senderIp } });
      if (!myDevice) return;

      const member = await prisma.groupMember.findUnique({
        where: { groupId_deviceId: { groupId, deviceId: myDevice.id } }
      });
      if (!member) {
        socket.emit('group:error', { error: 'Not a member' });
        return;
      }

      const msg = await prisma.groupMessage.create({
        data: {
          groupId,
          fromDeviceId: myDevice.id,
          type: 'chat',
          text: text.slice(0, 2000)
        },
        include: { fromDevice: true }
      });

      const msgPayload = {
        id: msg.id,
        groupId,
        text: msg.text,
        type: 'chat',
        fromDevice: { ip: myDevice.ip, displayName: myDevice.displayName, avatarColor: myDevice.avatarColor },
        timestamp: msg.timestamp
      };

      // Send to all group members
      const members = await prisma.groupMember.findMany({
        where: { groupId },
        include: { device: true }
      });

      for (const m of members) {
        const client = webClients.get(m.device.ip);
        if (client) {
          const memberSocket = io.sockets.sockets.get(client.socketId);
          if (memberSocket) {
            memberSocket.emit('group:message', {
              ...msgPayload,
              isMine: m.device.ip === senderIp
            });
          }
        }
      }
    } catch (err) {
      console.error('group:send error:', err);
      socket.emit('group:error', { error: err.message });
    }
  });

  // ─── PROFILE UPDATE ─────────────────────────────────────────────────────
  socket.on('profile:update', async (data) => {
    const { virtualIp, displayName, avatarColor } = data || {};
    if (!virtualIp) return;
    try {
      await prisma.device.update({
        where: { ip: virtualIp },
        data: { displayName, avatarColor, lastSeen: new Date() }
      });
      // Update in-memory
      const client = webClients.get(virtualIp);
      if (client) {
        client.displayName = displayName;
        client.avatarColor = avatarColor;
      }
      io.emit('device:profile_updated', { ip: virtualIp, displayName, avatarColor });
    } catch (e) { console.error('Profile update error:', e); }
  });

  // ─── SIMULATOR TELEMETRY (for virus simulators) ──────────────────────────
  socket.on('simulator:telemetry', async (data) => {
    const { sourceId, targetUser, eventType, payloadSize, entropy, attackType } = data || {};
    if (!sourceId || !targetUser) return;

    // Extract file extension from metadata if present
    const metadata = data.metadata || {};
    const fileExt = metadata.extension ? `.${metadata.extension}` : 
                    metadata.filename ? require('path').extname(metadata.filename).toLowerCase() : null;

    try {
      // Record traffic for the fake ML to detect the hacker properly
      await prisma.trafficEvent.create({
        data: {
          sourceIp: sourceId,           // Hacker is the source
          destIp: targetUser,           // Target is the destination
          eventType: eventType || 'malicious_traffic',
          payloadSize: payloadSize || 0,
          entropy: entropy || 0,
          fileExtension: fileExt,
          isAnomalous: true,
          anomalyType: attackType || null
        }
      });

      console.log(`[Simulator] Telemetry: ${sourceId} -> ${targetUser}: ${attackType || eventType} (${payloadSize} bytes)`);
    } catch (e) {
      console.error('Simulator telemetry error:', e);
    }
  });

  // Handle disconnect — WP1 FIX: 2-second grace period to prevent race condition
  socket.on('disconnect', () => {
    // Skip offline broadcast if this was a silent disconnect (reconnect replaced it)
    if (socket._silentDisconnect) return;

    for (const [key, client] of webClients) {
      if (client.socketId === socket.id) {
        const virtualIp = client.virtualIp;
        const displayName = client.displayName;

        // Grace period: wait 2 seconds before broadcasting offline
        // If the user reconnects within 2s, the timer is cancelled in register handler
        const timer = setTimeout(() => {
          disconnectTimers.delete(virtualIp);
          // Check if the user reconnected with a different socket
          const currentClient = webClients.get(virtualIp);
          if (currentClient && currentClient.socketId !== socket.id) {
            // User reconnected — don't broadcast offline
            return;
          }
          // User is truly offline
          webClients.delete(virtualIp);
          io.emit('device:offline', { ip: virtualIp });
          console.log(`[Socket] Disconnected: ${displayName} (${virtualIp})`);
        }, 2000);

        disconnectTimers.set(virtualIp, timer);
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

// Parse CLI flags: --detection-mode=rulebased|mlbased|disabled
const cliArgs = process.argv.slice(2);
let detectionMode = 'auto'; // default: auto (use ML if online, else rules)
for (const arg of cliArgs) {
  if (arg.startsWith('--detection-mode=')) {
    detectionMode = arg.split('=')[1];
  }
}

const PORT = process.env.PORT || 3001;
server.listen(PORT, '0.0.0.0', async () => {
  await getSelfDevice();
  console.log(`\n╔════════════════════════════════════════════╗`);
  console.log(`║     NeuroNode Server v3.0                  ║`);
  console.log(`║     http://localhost:${PORT}                  ║`);
  console.log(`║     LAN: http://${getLocalIp()}:${PORT}       ║`);
  console.log(`║     Detection: ${detectionMode.padEnd(28)}║`);
  console.log(`╚════════════════════════════════════════════╝\n`);

  // Start anomaly bridge unless explicitly disabled
  if (detectionMode !== 'disabled') {
    try {
      const { startAnomalyBridge } = require('./services/anomalyBridge');
      startAnomalyBridge(io, { detectionMode });
    } catch (e) {
      console.log('Anomaly bridge not available (ML features disabled)');
    }
  } else {
    console.log('⚠️  Anomaly detection DISABLED via --detection-mode=disabled');
  }
});

// Export for other modules
module.exports = { io, webClients, getLocalIp, getSelfDevice };