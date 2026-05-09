/**
 * Anomaly Bridge — Connects the Node.js backend to the Python ML inference server.
 * 
 * Polls the inference server every 5 seconds with a traffic snapshot.
 * If any node's anomaly score exceeds the threshold, triggers quarantine.
 * 
 * Also provides a fallback rule-based detector for when the ML server is offline.
 */

const http = require('http');
const tcpManager = require('./tcpManager');
const { getTrafficSnapshot, getFrequencyForIp } = require('./telemetryLogger');
const { PrismaClient } = require('@prisma/client');
const prisma = new PrismaClient();

// ─── CONFIGURATION ──────────────────────────────────────────────────────────

const ML_SERVER_URL = process.env.ML_SERVER_URL || 'http://localhost:5050';
const POLL_INTERVAL_MS = 5000;       // Poll every 5 seconds
const ANOMALY_THRESHOLD = 0.90;      // Score > 0.90 = quarantine
const WARNING_THRESHOLD = 0.70;      // Score > 0.70 = warning
const RULE_BASED_FREQ_THRESHOLD = 20; // >20 msgs/sec = suspicious (fallback)

let mlServerOnline = false;
let pollTimer = null;
let latestScores = new Map(); // Map<ip, { score, type, timestamp }>

// ─── ML SERVER COMMUNICATION ────────────────────────────────────────────────

function postJSON(url, data) {
    return new Promise((resolve, reject) => {
        const urlObj = new URL(url);
        const payload = JSON.stringify(data);

        const options = {
            hostname: urlObj.hostname,
            port: urlObj.port,
            path: urlObj.pathname,
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'Content-Length': Buffer.byteLength(payload)
            },
            timeout: 3000
        };

        const req = http.request(options, (res) => {
            let body = '';
            res.on('data', chunk => body += chunk);
            res.on('end', () => {
                try {
                    resolve(JSON.parse(body));
                } catch {
                    reject(new Error('Invalid JSON from ML server'));
                }
            });
        });

        req.on('error', reject);
        req.on('timeout', () => {
            req.destroy();
            reject(new Error('ML server timeout'));
        });

        req.write(payload);
        req.end();
    });
}

function getJSON(url) {
    return new Promise((resolve, reject) => {
        const urlObj = new URL(url);
        const options = {
            hostname: urlObj.hostname,
            port: urlObj.port,
            path: urlObj.pathname,
            method: 'GET',
            timeout: 2000
        };

        const req = http.request(options, (res) => {
            let body = '';
            res.on('data', chunk => body += chunk);
            res.on('end', () => {
                try {
                    resolve(JSON.parse(body));
                } catch {
                    reject(new Error('Invalid JSON'));
                }
            });
        });

        req.on('error', reject);
        req.on('timeout', () => {
            req.destroy();
            reject(new Error('Timeout'));
        });

        req.end();
    });
}

// ─── HEALTH CHECK ───────────────────────────────────────────────────────────

async function checkMLHealth() {
    try {
        const res = await getJSON(`${ML_SERVER_URL}/health`);
        const wasOffline = !mlServerOnline;
        mlServerOnline = res.status === 'ok' && res.model_loaded === true;
        if (wasOffline && mlServerOnline) {
            console.log('🧠 ML Inference Server is ONLINE — using neural network predictions');
        }
        return mlServerOnline;
    } catch {
        if (mlServerOnline) {
            console.log('🧠 ML Inference Server went offline — falling back to rule-based detection');
        }
        mlServerOnline = false;
        return false;
    }
}

// ─── RULE-BASED FALLBACK DETECTOR ───────────────────────────────────────────

function ruleBasedDetection(snapshot) {
    const scores = [];

    for (const node of snapshot.nodes) {
        const [msgsSent, , bytesSent, , uniquePeers, avgEntropy, fileTransfers, failedConns] = node.features;
        let score = 0;
        let type = null;

        // Worm detection: high message rate + many peers + file transfers
        if (msgsSent > 50 && uniquePeers > 3 && fileTransfers > 10) {
            score = Math.min(0.95, 0.5 + (msgsSent / 200) + (fileTransfers / 50));
            type = 'worm';
        }

        // DDoS detection: very high frequency + many failed connections
        const freq = getFrequencyForIp(node.ip);
        if (freq > RULE_BASED_FREQ_THRESHOLD) {
            const ddosScore = Math.min(0.95, 0.4 + (freq / 100));
            if (ddosScore > score) {
                score = ddosScore;
                type = 'ddos';
            }
        }

        // Exfiltration: high entropy + large payload to single peer
        if (avgEntropy > 7.5 && bytesSent > 1000000 && uniquePeers <= 2) {
            const exfilScore = Math.min(0.95, 0.5 + (avgEntropy / 16) + (bytesSent / 10000000));
            if (exfilScore > score) {
                score = exfilScore;
                type = 'exfiltration';
            }
        }

        scores.push({
            ip: node.ip,
            score: Math.round(score * 1000) / 1000,
            type
        });
    }

    return scores;
}

// ─── MAIN POLLING LOOP ──────────────────────────────────────────────────────

async function pollForAnomalies() {
    try {
        const snapshot = await getTrafficSnapshot(30000); // Last 30 seconds

        if (snapshot.nodes.length === 0) return; // No traffic yet

        let scores;

        if (mlServerOnline) {
            try {
                const response = await postJSON(`${ML_SERVER_URL}/predict`, snapshot);
                scores = response.predictions || [];
            } catch (err) {
                // ML server failed mid-request, fall back
                mlServerOnline = false;
                scores = ruleBasedDetection(snapshot);
            }
        } else {
            scores = ruleBasedDetection(snapshot);
        }

        // Process scores
        for (const { ip, score, type } of scores) {
            latestScores.set(ip, { score, type, timestamp: Date.now() });

            if (score >= ANOMALY_THRESHOLD) {
                console.log(`🚨 ANOMALY DETECTED: ${ip} (score: ${score}, type: ${type})`);
                await handleQuarantine(ip, score, type);
            } else if (score >= WARNING_THRESHOLD) {
                tcpManager.tcpEvents.emit('anomaly:warning', { ip, score, type });
            }
        }

        // Emit scores for frontend consumption
        tcpManager.tcpEvents.emit('anomaly:scores', Array.from(latestScores.entries()).map(
            ([ip, data]) => ({ ip, ...data })
        ));

    } catch (err) {
        // Don't crash the polling loop
        console.error('Anomaly polling error:', err.message);
    }
}

// ─── QUARANTINE HANDLER ─────────────────────────────────────────────────────

async function handleQuarantine(ip, score, type) {
    // Check if already quarantined
    const device = await prisma.device.findUnique({ where: { ip } });
    if (device && device.isQuarantined) return; // Already handled

    // Mark in DB
    await prisma.device.upsert({
        where: { ip },
        update: {
            isQuarantined: true,
            quarantineReason: `Anomaly detected: ${type || 'unknown'} (score: ${score})`
        },
        create: {
            ip,
            isQuarantined: true,
            quarantineReason: `Anomaly detected: ${type || 'unknown'} (score: ${score})`
        }
    });

    // Disconnect the peer
    tcpManager.disconnect(ip);

    // Emit quarantine alert
    tcpManager.tcpEvents.emit('quarantine:alert', {
        ip,
        score,
        type,
        reason: `Anomaly detected: ${type || 'unknown'} (score: ${score})`,
        timestamp: new Date().toISOString()
    });

    console.log(`🔒 Node ${ip} has been QUARANTINED (${type}, score: ${score})`);
}

// ─── APPEAL HANDLER ─────────────────────────────────────────────────────────

async function handleAppeal(ip) {
    const device = await prisma.device.findUnique({ where: { ip } });
    if (!device || !device.isQuarantined) {
        throw new Error('Device is not quarantined');
    }

    // Unquarantine
    await prisma.device.update({
        where: { ip },
        data: {
            isQuarantined: false,
            quarantineReason: null
        }
    });

    // Remove from blocklist so they can reconnect
    tcpManager.unblock(ip);

    tcpManager.tcpEvents.emit('quarantine:lifted', { ip, timestamp: new Date().toISOString() });
    console.log(`✅ Quarantine lifted for ${ip} (appeal accepted)`);

    return { success: true, ip };
}

// ─── START / STOP ───────────────────────────────────────────────────────────

function startAnomalyBridge() {
    console.log('🧠 Anomaly Bridge started (polling every 5s)');

    // Initial health check
    checkMLHealth();

    // Periodic health check (every 30s)
    setInterval(checkMLHealth, 30000);

    // Main polling loop
    pollTimer = setInterval(pollForAnomalies, POLL_INTERVAL_MS);
}

function stopAnomalyBridge() {
    if (pollTimer) {
        clearInterval(pollTimer);
        pollTimer = null;
    }
}

function getLatestScores() {
    return Array.from(latestScores.entries()).map(([ip, data]) => ({ ip, ...data }));
}

function isMLOnline() {
    return mlServerOnline;
}

module.exports = {
    startAnomalyBridge,
    stopAnomalyBridge,
    handleAppeal,
    getLatestScores,
    isMLOnline,
    checkMLHealth
};
