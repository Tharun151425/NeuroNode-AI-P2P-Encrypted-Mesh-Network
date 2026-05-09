require('dotenv').config();
const express = require('express');
const cors = require('cors');
const http = require('http');
const path = require('path');
const { Server } = require('socket.io');

const tcpManager = require('./services/tcpManager');
require('./services/fileTransfer'); // Attach event listeners
const { startTelemetry } = require('./services/telemetryLogger');
const { startAnomalyBridge, handleAppeal, getLatestScores, isMLOnline } = require('./services/anomalyBridge');

const devicesRouter = require('./routes/devices');
const connectionRouter = require('./routes/connection');
const transferRouter = require('./routes/transfer');
const groupsRouter = require('./routes/groups');
const { createRateLimiter } = require('./middleware/rateLimiter');

const app = express();
const server = http.createServer(app);
const io = new Server(server, {
    cors: { origin: '*', methods: ['GET', 'POST'] }
});

app.use(cors());
app.use(express.json());

// ─── Serve static frontend in production ────────────────────────────────────
const clientBuildPath = path.join(__dirname, '..', 'client', 'dist');
app.use(express.static(clientBuildPath));

// ─── Rate Limiting ───────────────────────────────────────────────────────────
app.use('/api', createRateLimiter({ windowMs: 60000, maxRequests: 100 }));
app.use('/api/transfer/send', createRateLimiter({ windowMs: 60000, maxRequests: 20, message: 'File upload rate limit exceeded.' }));

// ─── Routes ──────────────────────────────────────────────────────────────────
app.use('/api/devices', devicesRouter);
app.use('/api', connectionRouter);
app.use('/api/transfer', transferRouter);
app.use('/api/groups', groupsRouter);

// ─── Profile endpoint ────────────────────────────────────────────────────────
app.post('/api/profile', async (req, res) => {
    const { displayName, avatarColor } = req.body;
    if (!displayName) return res.status(400).json({ error: 'displayName is required' });
    try {
        // Persist to DB
        const { PrismaClient } = require('@prisma/client');
        const prisma = new PrismaClient();
        const self = await tcpManager.getSelfDevice();
        await prisma.device.update({
            where: { id: self.id },
            data: { displayName, avatarColor: avatarColor || '#00F0FF' }
        });
        // Clear cached self so next getSelfDevice() picks up changes
        tcpManager._clearSelfCache && tcpManager._clearSelfCache();
        // Broadcast to connected peers
        try { await tcpManager.broadcastProfile(displayName, avatarColor); } catch (_) {}
        res.json({ success: true, displayName, avatarColor });
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
});

app.get('/api/profile', async (req, res) => {
    try {
        const self = await tcpManager.getSelfDevice();
        res.json({
            ip: self.ip,
            displayName: self.displayName || self.hostname,
            avatarColor: self.avatarColor || '#00F0FF',
            hostname: self.hostname
        });
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
});

// ─── Anomaly / Quarantine endpoints ──────────────────────────────────────────
app.get('/api/anomaly/scores', (req, res) => {
    res.json({
        scores: getLatestScores(),
        mlOnline: isMLOnline()
    });
});

app.post('/api/quarantine/appeal', async (req, res) => {
    const { ip } = req.body;
    if (!ip) return res.status(400).json({ error: 'ip is required' });
    try {
        const result = await handleAppeal(ip);
        res.json(result);
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
});

app.get('/api/anomaly/status', (req, res) => {
    res.json({
        mlOnline: isMLOnline(),
        detectionMode: isMLOnline() ? 'neural_network' : 'rule_based'
    });
});

// ─── SPA fallback (serve index.html for client-side routing) ─────────────────
app.get('{*path}', (req, res) => {
    if (!req.path.startsWith('/api')) {
        res.sendFile(path.join(clientBuildPath, 'index.html'));
    }
});

// ─── Socket.IO real-time relay ───────────────────────────────────────────────
io.on('connection', (socket) => {
    console.log('Frontend client connected to Socket.IO');
    socket.emit('init', { message: 'Connected to NeuroNode Backend' });
});

// ─── Relay TCP Events to Socket.IO ───────────────────────────────────────────
const relayEvents = [
    'connection:status',
    'chat:message',
    'transfer:progress',
    'transfer:complete',
    'encryption:ready',
    'reconnect:failed',
    'quarantine:alert',
    'quarantine:lifted',
    'anomaly:warning',
    'anomaly:scores',
    'group:message',
    'group:created',
    'group:member_joined',
    'group:member_left',
    'group:message_deleted',
    'group:invite',
    'device:profile_updated'
];

for (const event of relayEvents) {
    tcpManager.tcpEvents.on(event, (data) => {
        io.emit(event, data);
    });
}

// ─── Startup ─────────────────────────────────────────────────────────────────
tcpManager.startServer();
startTelemetry();
startAnomalyBridge();

const HTTP_PORT = process.env.HTTP_PORT || 3001;
server.listen(HTTP_PORT, '0.0.0.0', () => {
    console.log(`\n╔══════════════════════════════════════════════════════╗`);
    console.log(`║  NeuroNode Server running on port ${HTTP_PORT}              ║`);
    console.log(`║  TCP Mesh on port ${process.env.TCP_PORT || 5001}                            ║`);
    console.log(`║  Open http://localhost:${HTTP_PORT} in your browser        ║`);
    console.log(`╚══════════════════════════════════════════════════════╝\n`);
});
