require('dotenv').config();
const express = require('express');
const cors = require('cors');
const http = require('http');
const { Server } = require('socket.io');

const tcpManager = require('./services/tcpManager');
require('./services/fileTransfer'); // Attach event listeners

const devicesRouter = require('./routes/devices');
const connectionRouter = require('./routes/connection');
const transferRouter = require('./routes/transfer');
const { createRateLimiter } = require('./middleware/rateLimiter');

const app = express();
const server = http.createServer(app);
const io = new Server(server, {
    cors: { origin: '*', methods: ['GET', 'POST'] }
});

app.use(cors());
app.use(express.json());

// ─── Rate Limiting ───────────────────────────────────────────────────────────
// General API: 100 requests per minute
app.use('/api', createRateLimiter({ windowMs: 60000, maxRequests: 100 }));

// Stricter limit for file uploads: 20 per minute
app.use('/api/transfer/send', createRateLimiter({ windowMs: 60000, maxRequests: 20, message: 'File upload rate limit exceeded.' }));

// Routes
app.use('/api/devices', devicesRouter);
app.use('/api', connectionRouter);
app.use('/api/transfer', transferRouter);

// Socket.IO real-time relay
io.on('connection', (socket) => {
    console.log('Frontend client connected to Socket.IO');
    socket.emit('init', { message: 'Connected to Local Backend' });
});

// Relay TCP Events to Socket.IO
tcpManager.tcpEvents.on('connection:status', (data) => {
    io.emit('connection:status', data);
});

tcpManager.tcpEvents.on('chat:message', (data) => {
    io.emit('chat:message', data);
});

tcpManager.tcpEvents.on('transfer:progress', (data) => {
    io.emit('transfer:progress', data);
});

tcpManager.tcpEvents.on('transfer:complete', (data) => {
    io.emit('transfer:complete', data);
});

tcpManager.tcpEvents.on('encryption:ready', (data) => {
    io.emit('encryption:ready', data);
});

tcpManager.tcpEvents.on('reconnect:failed', (data) => {
    io.emit('reconnect:failed', data);
});

// Setup TCP Server
tcpManager.startServer();

// Start Express HTTP Server
const HTTP_PORT = process.env.HTTP_PORT || 3001;
server.listen(HTTP_PORT, () => {
    console.log(`Express API Server running on port ${HTTP_PORT}`);
});
