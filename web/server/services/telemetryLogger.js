/**
 * Telemetry Logger — Records every network event for ML training & inference.
 * 
 * Hooks into tcpEvents to capture metadata about all traffic:
 * - Message type, payload size, source/dest IP
 * - Shannon entropy of payloads (high entropy = encrypted/obfuscated)
 * - Rolling frequency (messages per second per IP)
 * - File extension risk scoring
 * 
 * Writes to both:
 *   1. SQLite TrafficEvent table (for queries)
 *   2. traffic_log.jsonl file (for ML pipeline ingestion)
 */

const { PrismaClient } = require('@prisma/client');
const prisma = new PrismaClient();
const fs = require('fs');
const path = require('path');
const tcpManager = require('./tcpManager');

// ─── CONFIGURATION ──────────────────────────────────────────────────────────

const LOG_FILE = path.join(__dirname, '..', '..', 'ml', 'data', 'traffic_log.jsonl');
const FREQUENCY_WINDOW_MS = 10000; // 10-second rolling window
const HIGH_RISK_EXTENSIONS = new Set(['.exe', '.bat', '.ps1', '.cmd', '.vbs', '.scr', '.msi', '.dll', '.com', '.pif']);
const MEDIUM_RISK_EXTENSIONS = new Set(['.sh', '.py', '.js', '.jar', '.app', '.deb', '.rpm']);

// ─── ROLLING FREQUENCY TRACKER ──────────────────────────────────────────────

const eventTimestamps = new Map(); // Map<ip, number[]> — timestamps of recent events

function updateFrequency(ip) {
    const now = Date.now();
    if (!eventTimestamps.has(ip)) {
        eventTimestamps.set(ip, []);
    }
    const timestamps = eventTimestamps.get(ip);
    timestamps.push(now);

    // Prune old timestamps outside the window
    while (timestamps.length > 0 && (now - timestamps[0]) > FREQUENCY_WINDOW_MS) {
        timestamps.shift();
    }

    // Frequency = events per second in the window
    const windowSeconds = FREQUENCY_WINDOW_MS / 1000;
    return timestamps.length / windowSeconds;
}

// ─── SHANNON ENTROPY ────────────────────────────────────────────────────────

function calculateEntropy(data) {
    if (!data || data.length === 0) return 0;

    const buffer = Buffer.isBuffer(data) ? data : Buffer.from(data, 'utf-8');
    if (buffer.length === 0) return 0;

    // Count byte frequencies
    const freq = new Array(256).fill(0);
    for (let i = 0; i < buffer.length; i++) {
        freq[buffer[i]]++;
    }

    // Calculate Shannon entropy
    let entropy = 0;
    const len = buffer.length;
    for (let i = 0; i < 256; i++) {
        if (freq[i] > 0) {
            const p = freq[i] / len;
            entropy -= p * Math.log2(p);
        }
    }

    return Math.round(entropy * 1000) / 1000; // 3 decimal places, max ~8.0
}

// ─── FILE EXTENSION ANALYSIS ────────────────────────────────────────────────

function getExtensionRisk(filename) {
    if (!filename) return 'none';
    const ext = path.extname(filename).toLowerCase();
    if (HIGH_RISK_EXTENSIONS.has(ext)) return 'high';
    if (MEDIUM_RISK_EXTENSIONS.has(ext)) return 'medium';
    return 'low';
}

// ─── ENSURE LOG DIRECTORY ───────────────────────────────────────────────────

function ensureLogDir() {
    const dir = path.dirname(LOG_FILE);
    if (!fs.existsSync(dir)) {
        fs.mkdirSync(dir, { recursive: true });
    }
}

// ─── LOG EVENT ──────────────────────────────────────────────────────────────

let writeStream = null;

function getWriteStream() {
    if (!writeStream) {
        ensureLogDir();
        writeStream = fs.createWriteStream(LOG_FILE, { flags: 'a' });
    }
    return writeStream;
}

async function logTrafficEvent(event) {
    const {
        sourceIp,
        destIp = null,
        eventType,
        payloadSize = 0,
        fileExtension = null,
        payload = null,
        isAnomalous = false,
        anomalyType = null
    } = event;

    // Compute derived features
    const entropy = payload ? calculateEntropy(payload) : null;
    const frequency = updateFrequency(sourceIp);

    const record = {
        sourceIp,
        destIp,
        eventType,
        payloadSize,
        fileExtension,
        entropy,
        frequency: Math.round(frequency * 1000) / 1000,
        isAnomalous,
        anomalyType,
        timestamp: new Date().toISOString()
    };

    // 1. Write to JSONL file (non-blocking, for ML pipeline)
    try {
        const stream = getWriteStream();
        stream.write(JSON.stringify(record) + '\n');
    } catch (err) {
        // Don't crash the server for logging failures
        console.error('Telemetry JSONL write failed:', err.message);
    }

    // 2. Write to SQLite (async, best-effort)
    try {
        await prisma.trafficEvent.create({
            data: {
                sourceIp,
                destIp,
                eventType,
                payloadSize,
                fileExtension,
                entropy,
                frequency,
                isAnomalous,
                anomalyType
            }
        });
    } catch (err) {
        // Batch DB errors are expected under high load — don't crash
        if (!err.message.includes('SQLITE_BUSY')) {
            console.error('Telemetry DB write failed:', err.message);
        }
    }
}

// ─── WIRE INTO TCP EVENTS ───────────────────────────────────────────────────

function startTelemetry() {
    console.log('📊 Telemetry Logger started');
    ensureLogDir();

    // Connection events
    tcpManager.tcpEvents.on('connection:status', ({ ip, connected }) => {
        logTrafficEvent({
            sourceIp: ip,
            eventType: connected ? 'connect' : 'disconnect',
            payloadSize: 0
        });
    });

    // Chat/clipboard messages (logged from the incoming message handler)
    tcpManager.tcpEvents.on('chat:message', ({ from, text, type }) => {
        if (from) {
            logTrafficEvent({
                sourceIp: from,
                eventType: type || 'chat',
                payloadSize: text ? Buffer.byteLength(text, 'utf-8') : 0,
                payload: text
            });
        }
    });

    // File transfer events
    tcpManager.tcpEvents.on('transfer:complete', ({ id, direction, filename, size }) => {
        logTrafficEvent({
            sourceIp: direction === 'received' ? 'peer' : 'self',
            eventType: 'file_end',
            payloadSize: size || 0,
            fileExtension: filename ? path.extname(filename).toLowerCase() : null
        });
    });

    // Raw telemetry events (emitted by enhanced tcpManager)
    tcpManager.tcpEvents.on('telemetry:raw', (event) => {
        logTrafficEvent(event);
    });
}

// ─── QUERY HELPERS (for anomalyBridge) ──────────────────────────────────────

/**
 * Get recent traffic events for all active nodes within a time window.
 * Returns data structured for the ML inference server.
 */
async function getTrafficSnapshot(windowMs = 30000) {
    const since = new Date(Date.now() - windowMs);
    
    const events = await prisma.trafficEvent.findMany({
        where: { timestamp: { gte: since } },
        orderBy: { timestamp: 'asc' }
    });

    // Aggregate per-node features
    const nodeFeatures = new Map();
    const edgeFeatures = new Map();

    for (const evt of events) {
        // Node features for source
        if (!nodeFeatures.has(evt.sourceIp)) {
            nodeFeatures.set(evt.sourceIp, {
                ip: evt.sourceIp,
                msgsSent: 0,
                msgsRecv: 0,
                bytesSent: 0,
                bytesRecv: 0,
                uniquePeers: new Set(),
                avgEntropy: [],
                fileTransfers: 0,
                failedConnections: 0
            });
        }

        const src = nodeFeatures.get(evt.sourceIp);
        src.msgsSent++;
        src.bytesSent += evt.payloadSize;
        if (evt.destIp) src.uniquePeers.add(evt.destIp);
        if (evt.entropy !== null) src.avgEntropy.push(evt.entropy);
        if (evt.eventType === 'file_start' || evt.eventType === 'file_end') src.fileTransfers++;
        if (evt.eventType === 'disconnect') src.failedConnections++;

        // Edge features (source → dest)
        if (evt.destIp) {
            const edgeKey = `${evt.sourceIp}->${evt.destIp}`;
            if (!edgeFeatures.has(edgeKey)) {
                edgeFeatures.set(edgeKey, {
                    source: evt.sourceIp,
                    dest: evt.destIp,
                    msgCount: 0,
                    totalBytes: 0,
                    fileSizes: [],
                    dangerousExtCount: 0,
                    totalFileCount: 0,
                    maxEntropy: 0
                });
            }
            const edge = edgeFeatures.get(edgeKey);
            edge.msgCount++;
            edge.totalBytes += evt.payloadSize;
            if (evt.fileExtension) {
                edge.totalFileCount++;
                if (HIGH_RISK_EXTENSIONS.has(evt.fileExtension)) {
                    edge.dangerousExtCount++;
                }
            }
            if (evt.entropy !== null && evt.entropy > edge.maxEntropy) {
                edge.maxEntropy = evt.entropy;
            }
        }
    }

    // Collect raw events per node for advanced ML features
    const nodeRawEvents = new Map();
    for (const evt of events) {
        if (!nodeRawEvents.has(evt.sourceIp)) {
            nodeRawEvents.set(evt.sourceIp, []);
        }
        nodeRawEvents.get(evt.sourceIp).push({
            eventType: evt.eventType,
            payloadSize: evt.payloadSize,
            entropy: evt.entropy,
            fileExtension: evt.fileExtension,
            timestamp: evt.timestamp.toISOString ? evt.timestamp.toISOString() : evt.timestamp
        });
    }

    // Finalize node features
    const nodes = Array.from(nodeFeatures.values()).map(n => ({
        ip: n.ip,
        features: [
            n.msgsSent,
            n.msgsRecv,
            n.bytesSent,
            n.bytesRecv,
            n.uniquePeers.size,
            n.avgEntropy.length > 0 ? n.avgEntropy.reduce((a, b) => a + b) / n.avgEntropy.length : 0,
            n.fileTransfers,
            n.failedConnections
        ],
        raw_events: nodeRawEvents.get(n.ip) || []
    }));

    // Finalize edge features
    const edges = Array.from(edgeFeatures.values()).map(e => ({
        source: e.source,
        dest: e.dest,
        features: [
            e.msgCount,
            e.totalBytes,
            e.fileSizes.length > 0 ? e.fileSizes.reduce((a, b) => a + b) / e.fileSizes.length : 0,
            e.totalFileCount > 0 ? e.dangerousExtCount / e.totalFileCount : 0,
            e.maxEntropy
        ]
    }));

    return { nodes, edges, windowMs, eventCount: events.length };
}

/**
 * Get frequency stats for a specific IP (used by quarantine decisions).
 */
function getFrequencyForIp(ip) {
    const timestamps = eventTimestamps.get(ip);
    if (!timestamps || timestamps.length === 0) return 0;
    return timestamps.length / (FREQUENCY_WINDOW_MS / 1000);
}

module.exports = {
    startTelemetry,
    logTrafficEvent,
    getTrafficSnapshot,
    getFrequencyForIp,
    calculateEntropy
};
