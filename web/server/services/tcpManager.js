const net = require('net');
const { PrismaClient } = require('@prisma/client');
const prisma = new PrismaClient();
const os = require('os');
const { resolveHostname } = require('./deviceNamer');
const { EventEmitter } = require('events');
const { generateKeyPair, deriveSharedKey, encryptText, decryptText } = require('./cryptoUtils');

const tcpEvents = new EventEmitter();
const connections = new Map();   // Map<peerIp, net.Socket>
const TCP_PORT = parseInt(process.env.TCP_PORT || 5001, 10);

// ─── SESSION CACHES ───────────────────────────────────────────────────────────
let cachedSelfDevice = null;
const peerCache = new Map();

// ─── PER-PEER ENCRYPTION STATE ───────────────────────────────────────────────
const peerKeys = new Map();      // Map<ip, Buffer> — derived 32-byte AES keys
const pendingECDH = new Map();   // Map<ip, ECDH>
const messageQueue = new Map();  // Map<ip, Array>

// ─── HEARTBEAT STATE ─────────────────────────────────────────────────────────
const HEARTBEAT_INTERVAL = 10000; // 10 seconds
const HEARTBEAT_TIMEOUT = 5000;   // 5 seconds to respond
const heartbeatTimers = new Map();   // Map<ip, { interval, timeout }>
const lastPongTime = new Map();     // Map<ip, timestamp>

// ─── AUTO-RECONNECT STATE ────────────────────────────────────────────────────
const MAX_RECONNECT_ATTEMPTS = 3;
const RECONNECT_DELAY = 5000;     // 5 seconds between retries
const reconnectAttempts = new Map(); // Map<ip, number>
const manualDisconnects = new Set(); // IPs that were manually disconnected
const reconnectTimers = new Map();   // Map<ip, timeoutId>

// ─── QUARANTINE BLOCKLIST ────────────────────────────────────────────────────
const blockedIps = new Set();

// ─── DB HELPERS ──────────────────────────────────────────────────────────────

async function getSelfDevice() {
    if (cachedSelfDevice) return cachedSelfDevice;
    const { getLocalIp } = require('./networkScanner');
    const ip = await getLocalIp();
    cachedSelfDevice = await prisma.device.upsert({
        where: { ip },
        update: {},
        create: { ip, isSelf: true, hostname: os.hostname() }
    });
    return cachedSelfDevice;
}

async function getOrUpsertPeer(ip) {
    if (peerCache.has(ip)) return peerCache.get(ip);
    const hostname = await resolveHostname(ip);
    const peer = await prisma.device.upsert({
        where: { ip },
        update: { lastSeen: new Date(), hostname },
        create: { ip, hostname, isSelf: false }
    });
    peerCache.set(ip, peer);
    return peer;
}

function getPeerKey(ip) {
    return peerKeys.get(ip) || null;
}

// ─── ECDH HANDSHAKE ──────────────────────────────────────────────────────────

function initiateHandshake(socket, peerIp) {
    const ecdh = generateKeyPair();
    pendingECDH.set(peerIp, ecdh);
    messageQueue.set(peerIp, []);

    const msg = JSON.stringify({
        type: 'key_exchange',
        publicKey: ecdh.getPublicKey('hex')
    }) + '\n';
    socket.write(msg);
    console.log(`🔑 Sent ECDH public key to ${peerIp}`);
}

function handleKeyExchange(socket, peerIp, peerPublicKeyHex) {
    let ecdh = pendingECDH.get(peerIp);

    if (!ecdh) {
        ecdh = generateKeyPair();
        const msg = JSON.stringify({
            type: 'key_exchange',
            publicKey: ecdh.getPublicKey('hex')
        }) + '\n';
        socket.write(msg);
        console.log(`🔑 Responded with ECDH public key to ${peerIp}`);
    }

    const sharedKey = deriveSharedKey(ecdh, peerPublicKeyHex);
    peerKeys.set(peerIp, sharedKey);
    pendingECDH.delete(peerIp);

    console.log(`🔒 Encryption established with ${peerIp} (AES-256-GCM, ephemeral ECDH)`);
    tcpEvents.emit('encryption:ready', { ip: peerIp });

    // Flush queued messages
    const queued = messageQueue.get(peerIp) || [];
    messageQueue.delete(peerIp);
    for (const msg of queued) {
        handleIncomingMessage(peerIp, msg);
    }

    // Start heartbeat after handshake
    startHeartbeat(peerIp);
}

// ─── HEARTBEAT / KEEPALIVE ───────────────────────────────────────────────────

function startHeartbeat(peerIp) {
    stopHeartbeat(peerIp); // Clear any existing

    const interval = setInterval(() => {
        const socket = connections.get(peerIp);
        if (!socket || socket.destroyed) {
            stopHeartbeat(peerIp);
            return;
        }

        // Send ping
        socket.write(JSON.stringify({ type: 'ping' }) + '\n');

        // Set a timeout — if no pong arrives, connection is dead
        const timeout = setTimeout(() => {
            const lastPong = lastPongTime.get(peerIp) || 0;
            const elapsed = Date.now() - lastPong;

            if (elapsed > HEARTBEAT_INTERVAL + HEARTBEAT_TIMEOUT) {
                console.log(`💀 Heartbeat timeout for ${peerIp} — connection dead`);
                const socket = connections.get(peerIp);
                if (socket) socket.destroy();
                cleanupPeer(peerIp);
            }
        }, HEARTBEAT_TIMEOUT);

        heartbeatTimers.set(peerIp, { interval, timeout });
    }, HEARTBEAT_INTERVAL);

    heartbeatTimers.set(peerIp, { interval, timeout: null });
    lastPongTime.set(peerIp, Date.now()); // Initialize
}

function stopHeartbeat(peerIp) {
    const timers = heartbeatTimers.get(peerIp);
    if (timers) {
        clearInterval(timers.interval);
        if (timers.timeout) clearTimeout(timers.timeout);
        heartbeatTimers.delete(peerIp);
    }
}

function handlePing(socket, peerIp) {
    socket.write(JSON.stringify({ type: 'pong' }) + '\n');
}

function handlePong(peerIp) {
    lastPongTime.set(peerIp, Date.now());
    // Clear the pending timeout since we got a response
    const timers = heartbeatTimers.get(peerIp);
    if (timers && timers.timeout) {
        clearTimeout(timers.timeout);
        timers.timeout = null;
    }
}

// ─── AUTO-RECONNECT ──────────────────────────────────────────────────────────

function scheduleReconnect(peerIp) {
    // Don't reconnect if manually disconnected
    if (manualDisconnects.has(peerIp)) return;
    // Don't reconnect to self
    if (peerIp === '127.0.0.1') return;

    const attempts = reconnectAttempts.get(peerIp) || 0;
    if (attempts >= MAX_RECONNECT_ATTEMPTS) {
        console.log(`🚫 Max reconnect attempts reached for ${peerIp}`);
        reconnectAttempts.delete(peerIp);
        tcpEvents.emit('reconnect:failed', { ip: peerIp, attempts });
        return;
    }

    reconnectAttempts.set(peerIp, attempts + 1);
    console.log(`🔄 Reconnecting to ${peerIp} in ${RECONNECT_DELAY / 1000}s (attempt ${attempts + 1}/${MAX_RECONNECT_ATTEMPTS})`);

    const timer = setTimeout(async () => {
        try {
            await connectTo(peerIp);
            console.log(`✅ Reconnected to ${peerIp}`);
            reconnectAttempts.delete(peerIp);
        } catch (err) {
            console.warn(`Reconnect to ${peerIp} failed:`, err.message);
            scheduleReconnect(peerIp);
        }
    }, RECONNECT_DELAY);

    reconnectTimers.set(peerIp, timer);
}

function cleanupPeer(peerIp) {
    connections.delete(peerIp);
    peerKeys.delete(peerIp);
    pendingECDH.delete(peerIp);
    messageQueue.delete(peerIp);
    stopHeartbeat(peerIp);
    tcpEvents.emit('connection:status', { ip: peerIp, connected: false });

    // Try auto-reconnect
    scheduleReconnect(peerIp);
}

// ─── TCP SERVER ──────────────────────────────────────────────────────────────

function startServer() {
    const server = net.createServer((socket) => {
        let peerIp = socket.remoteAddress.replace(/^.*:/, ''); 
        if (peerIp === '1') peerIp = '127.0.0.1';
        
        // Reject quarantined/blocked IPs
        if (blockedIps.has(peerIp)) {
            console.log(`🚫 Rejected connection from blocked IP: ${peerIp}`);
            socket.destroy();
            return;
        }
        
        console.log(`Incoming connection from ${peerIp}`);
        setupSocket(socket, peerIp);
    });

    server.listen(TCP_PORT, '0.0.0.0', () => {
        console.log(`TCP Server listening on port ${TCP_PORT}`);
    });
}

async function connectTo(ip, port = TCP_PORT) {
    if (connections.has(ip)) {
        return connections.get(ip);
    }

    // Clear manual disconnect flag if reconnecting
    manualDisconnects.delete(ip);

    return new Promise((resolve, reject) => {
        const socket = new net.Socket();
        
        socket.connect(port, ip, () => {
            console.log(`Connected to ${ip}`);
            setupSocket(socket, ip);
            initiateHandshake(socket, ip);
            getOrUpsertPeer(ip).catch(err => console.warn('Peer upsert failed:', err.message));
            resolve(socket);
        });

        socket.on('error', (err) => {
            console.error(`Connection to ${ip} failed:`, err.message);
            reject(err);
        });
    });
}

function setupSocket(socket, peerIp) {
    connections.set(peerIp, socket);
    tcpEvents.emit('connection:status', { ip: peerIp, connected: true });

    let buffer = '';

    socket.on('data', async (data) => {
        buffer += data.toString();
        
        let boundary = buffer.indexOf('\n');
        while (boundary !== -1) {
            const line = buffer.substring(0, boundary).trim();
            buffer = buffer.substring(boundary + 1);
            boundary = buffer.indexOf('\n');

            if (line.length > 0) {
                try {
                    const msg = JSON.parse(line);
                    
                    // Heartbeat — handle immediately, no encryption needed
                    if (msg.type === 'ping') {
                        handlePing(socket, peerIp);
                    } else if (msg.type === 'pong') {
                        handlePong(peerIp);
                    } else if (msg.type === 'key_exchange') {
                        handleKeyExchange(socket, peerIp, msg.publicKey);
                    } else if (msg.type === 'group_msg') {
                        // Group messages from peers — emit for local UI
                        tcpEvents.emit('group:message', {
                            id: msg.msgId,
                            groupId: msg.groupId,
                            text: msg.text,
                            type: 'chat',
                            fromDevice: { ip: msg.fromIp, displayName: msg.fromName },
                            timestamp: msg.timestamp,
                            isMine: false
                        });
                    } else if (msg.type === 'profile_update') {
                        // Peer updated their display name / color
                        handleProfileUpdate(peerIp, msg);
                    } else if (!peerKeys.has(peerIp)) {
                        if (!messageQueue.has(peerIp)) messageQueue.set(peerIp, []);
                        messageQueue.get(peerIp).push(msg);
                    } else {
                        await handleIncomingMessage(peerIp, msg);
                    }
                } catch (err) {
                    console.error('Failed to parse message from peer:', err.message);
                }
            }
        }
    });

    socket.on('close', () => {
        console.log(`Connection to ${peerIp} closed.`);
        cleanupPeer(peerIp);
    });

    socket.on('error', (err) => {
        console.error(`Socket error from ${peerIp}:`, err.message);
    });
}

function disconnect(ip) {
    // Cancel any pending reconnection
    manualDisconnects.add(ip);
    const timer = reconnectTimers.get(ip);
    if (timer) {
        clearTimeout(timer);
        reconnectTimers.delete(ip);
    }
    reconnectAttempts.delete(ip);

    if (connections.has(ip)) {
        connections.get(ip).destroy();
    }
    cleanupPeer(ip);
}

// ─── QUARANTINE / BLOCKLIST ─────────────────────────────────────────────────

function blockIp(ip) {
    blockedIps.add(ip);
    disconnect(ip);
    console.log(`🚫 IP ${ip} added to blocklist`);
}

function unblock(ip) {
    blockedIps.delete(ip);
    manualDisconnects.delete(ip);
    console.log(`✅ IP ${ip} removed from blocklist`);
}

function isBlocked(ip) {
    return blockedIps.has(ip);
}

// ─── PROFILE UPDATE HANDLER ────────────────────────────────────────────────

async function handleProfileUpdate(peerIp, msg) {
    try {
        await prisma.device.upsert({
            where: { ip: peerIp },
            update: {
                displayName: msg.displayName || undefined,
                avatarColor: msg.avatarColor || undefined,
                lastSeen: new Date()
            },
            create: {
                ip: peerIp,
                displayName: msg.displayName,
                avatarColor: msg.avatarColor,
                isSelf: false
            }
        });
        tcpEvents.emit('device:profile_updated', { ip: peerIp, displayName: msg.displayName, avatarColor: msg.avatarColor });
    } catch (err) {
        console.error('Profile update failed:', err.message);
    }
}

/**
 * Broadcast own profile to all connected peers.
 */
async function broadcastProfile(displayName, avatarColor) {
    const self = await getSelfDevice();
    await prisma.device.update({
        where: { id: self.id },
        data: { displayName, avatarColor }
    });
    // Invalidate cache
    cachedSelfDevice = null;

    const payload = JSON.stringify({
        type: 'profile_update',
        displayName,
        avatarColor
    }) + '\n';

    for (const [ip, socket] of connections) {
        try {
            socket.write(payload);
        } catch (err) {
            console.error(`Failed to send profile to ${ip}:`, err.message);
        }
    }
}

function getConnections() {
    return Array.from(connections.keys());
}

// ─── MESSAGE HANDLING (ENCRYPTED) ────────────────────────────────────────────

async function handleIncomingMessage(peerIp, msg) {
    // File packets go straight to file transfer — zero DB hits
    if (msg.type.startsWith('file_')) {
        tcpEvents.emit('file:message', { peerIp, msg });
        // Emit telemetry for file events
        tcpEvents.emit('telemetry:raw', {
            sourceIp: peerIp,
            eventType: msg.type,
            payloadSize: msg.data ? Buffer.byteLength(msg.data, 'base64') : 0,
            fileExtension: msg.filename ? require('path').extname(msg.filename).toLowerCase() : null,
            payload: msg.data
        });
        return; 
    }

    // Decrypt chat/clipboard messages
    if ((msg.type === 'chat' || msg.type === 'clipboard') && msg.encrypted) {
        const key = peerKeys.get(peerIp);
        if (key) {
            try {
                msg.text = decryptText(msg.data, msg.iv, msg.tag, key);
            } catch (err) {
                console.error(`❌ Failed to decrypt message from ${peerIp}:`, err.message);
                return; // Drop corrupted messages
            }
        }
    }

    const [peer, selfDevice] = await Promise.all([
        getOrUpsertPeer(peerIp),
        getSelfDevice()
    ]);

    if (msg.type === 'chat' || msg.type === 'clipboard') {
        const dbMsg = await prisma.message.create({
            data: {
                fromDeviceId: peer.id,
                toDeviceId: selfDevice.id,
                type: msg.type,
                text: msg.text
            }
        });
        
        tcpEvents.emit('chat:message', { 
            from: peerIp, 
            text: msg.text, 
            timestamp: dbMsg.timestamp, 
            type: msg.type,
            dbId: dbMsg.id
        });

        // Emit telemetry for ML
        tcpEvents.emit('telemetry:raw', {
            sourceIp: peerIp,
            destIp: selfDevice.ip,
            eventType: msg.type,
            payloadSize: msg.text ? Buffer.byteLength(msg.text, 'utf-8') : 0,
            payload: msg.text
        });
    }
}

async function sendChat(ip, text, type = 'chat') {
    const socket = connections.get(ip);
    if (!socket) throw new Error('Peer is not connected');

    const [selfDevice, peer] = await Promise.all([
        getSelfDevice(),
        getOrUpsertPeer(ip)
    ]);

    const dbMsg = await prisma.message.create({
        data: {
            fromDeviceId: selfDevice.id,
            toDeviceId: peer.id,
            type: type,
            text: text
        }
    });

    // Encrypt the message using the per-peer ECDH key
    const key = peerKeys.get(ip);
    let payload;
    if (key) {
        const { data, iv, tag } = encryptText(text, key);
        payload = JSON.stringify({ type, encrypted: true, data, iv, tag, sender: selfDevice.hostname }) + '\n';
    } else {
        // Fallback to plaintext if handshake somehow incomplete
        payload = JSON.stringify({ type, text, sender: selfDevice.hostname }) + '\n';
    }

    socket.write(payload);
    
    // Emit to Socket.io so the sender's UI updates immediately
    tcpEvents.emit('chat:message', {
        id: dbMsg.id,
        text: text,
        type: type,
        timestamp: dbMsg.timestamp,
        from: selfDevice.ip, // Current device IP
        isMine: true
    });

    return dbMsg;
}

// ─── BROADCAST ───────────────────────────────────────────────────────────────

/**
 * Send a message to ALL connected peers simultaneously.
 */
async function broadcastChat(text, type = 'chat') {
    const connectedIps = Array.from(connections.keys());
    if (connectedIps.length === 0) throw new Error('No peers connected');

    const results = [];
    const errors = [];

    for (const ip of connectedIps) {
        try {
            const dbMsg = await sendChat(ip, text, type);
            results.push({ ip, success: true, dbId: dbMsg.id });
        } catch (err) {
            errors.push({ ip, error: err.message });
        }
    }

    return { sent: results, failed: errors };
}

async function getChatHistory(ip) {
    const [peer, selfDevice] = await Promise.all([
        prisma.device.findUnique({ where: { ip } }),
        getSelfDevice()
    ]);
    
    if (!peer) return [];

    const history = await prisma.message.findMany({
        where: {
            OR: [
                { fromDeviceId: selfDevice.id, toDeviceId: peer.id },
                { fromDeviceId: peer.id, toDeviceId: selfDevice.id }
            ]
        },
        orderBy: { timestamp: 'asc' }
    });
    return history;
}

function getSocket(ip) {
    return connections.get(ip);
}

function _clearSelfCache() {
    cachedSelfDevice = null;
}

module.exports = {
    startServer,
    connectTo,
    disconnect,
    getConnections,
    sendChat,
    broadcastChat,
    getChatHistory,
    tcpEvents,
    getSocket,
    getSelfDevice,
    getOrUpsertPeer,
    getPeerKey,
    blockIp,
    unblock,
    isBlocked,
    broadcastProfile,
    _clearSelfCache
};
