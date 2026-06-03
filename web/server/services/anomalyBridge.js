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
const { generateThreatReport, clearReportCache } = require('./xaiReportGenerator');
const { PrismaClient } = require('@prisma/client');
const prisma = new PrismaClient();

// ─── CONFIGURATION ──────────────────────────────────────────────────────────

// CRITICAL FIX: Use 127.0.0.1 instead of localhost to avoid IPv6 resolution
// On Windows, Node.js often resolves "localhost" to ::1 (IPv6) while Flask
// binds to 0.0.0.0 on IPv4 only — causing ECONNREFUSED.
const ML_SERVER_URL = process.env.ML_SERVER_URL || 'http://127.0.0.1:5050';
const POLL_INTERVAL_MS = 5000;       // Poll every 5 seconds
const ANOMALY_THRESHOLD = 0.90;      // Score > 0.90 = quarantine
const WARNING_THRESHOLD = 0.70;      // Score > 0.70 = warning
const RULE_BASED_FREQ_THRESHOLD = 20; // >20 msgs/sec = suspicious (fallback)

let mlServerOnline = false;
let pollTimer = null;
let healthTimer = null;
let latestScores = new Map(); // Map<ip, { score, type, timestamp }>

// Reference to Socket.IO (set via init)
let ioRef = null;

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
            family: 4, // Force IPv4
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
            family: 4, // Force IPv4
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
        // Emit status update to all connected clients via Socket.IO
        if (ioRef) {
            ioRef.emit('anomaly:status', {
                mlOnline: mlServerOnline,
                detectionMode: mlServerOnline ? 'neural_network' : 'rule_based'
            });
        }
        return mlServerOnline;
    } catch {
        if (mlServerOnline) {
            console.log('🧠 ML Inference Server went offline — falling back to rule-based detection');
        }
        mlServerOnline = false;
        // Emit offline status
        if (ioRef) {
            ioRef.emit('anomaly:status', {
                mlOnline: false,
                detectionMode: 'rule_based'
            });
        }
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
        for (const { ip, score, type, feature_vector, anomalous_features } of scores) {
            latestScores.set(ip, { score, type, timestamp: Date.now(), feature_vector, anomalous_features });

            if (score >= ANOMALY_THRESHOLD) {
                console.log(`🚨 ANOMALY DETECTED: ${ip} (score: ${score}, type: ${type})`);
                await handleQuarantine(ip, score, type, feature_vector, anomalous_features);
            } else if (score >= WARNING_THRESHOLD) {
                if (ioRef) {
                    ioRef.emit('anomaly:warning', { ip, score, type });
                }
                tcpManager.tcpEvents.emit('anomaly:warning', { ip, score, type });
            }
        }

        // Emit scores for frontend consumption
        const scoresArray = Array.from(latestScores.entries()).map(
            ([ip, data]) => ({ ip, ...data })
        );
        if (ioRef) {
            ioRef.emit('anomaly:scores', scoresArray);
        }
        tcpManager.tcpEvents.emit('anomaly:scores', scoresArray);

    } catch (err) {
        // Don't crash the polling loop
        console.error('Anomaly polling error:', err.message);
    }
}

// ─── QUARANTINE HANDLER ─────────────────────────────────────────────────────

async function handleQuarantine(ip, score, type, featureVector, anomalousFeatures) {
    // Check if already quarantined
    const device = await prisma.device.findUnique({ where: { ip } });
    if (device && device.isQuarantined) return; // Already handled

    // Generate xAI Threat Intelligence Report
    let threatReport = '';
    try {
        const { report, source } = await generateThreatReport(
            ip, score, type, featureVector || {}, anomalousFeatures || {}
        );
        threatReport = report;
        console.log(`📋 Threat report generated (${source}): ${report.slice(0, 80)}...`);
    } catch (e) {
        threatReport = `Anomaly detected: ${type || 'unknown'} (score: ${score}). Report generation failed.`;
        console.error('Threat report generation error:', e.message);
    }

    const quarantineReason = `Anomaly detected: ${type || 'unknown'} (score: ${score})`;

    // Mark in DB
    await prisma.device.upsert({
        where: { ip },
        update: {
            isQuarantined: true,
            quarantineReason
        },
        create: {
            ip,
            isQuarantined: true,
            quarantineReason
        }
    });

    // Disconnect the peer
    tcpManager.disconnect(ip);

    const alertPayload = {
        ip,
        score,
        type,
        reason: quarantineReason,
        threatReport,
        timestamp: new Date().toISOString()
    };

    // Emit quarantine alert via Socket.IO
    if (ioRef) {
        ioRef.emit('quarantine:alert', alertPayload);
        // Emit the xAI threat report separately for the admin dashboard
        ioRef.emit('anomaly:threat_report', {
            ip,
            score,
            type,
            report: threatReport,
            timestamp: new Date().toISOString()
        });
    }
    tcpManager.tcpEvents.emit('quarantine:alert', alertPayload);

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

    const liftedPayload = { ip, timestamp: new Date().toISOString() };
    if (ioRef) {
        ioRef.emit('quarantine:lifted', liftedPayload);
    }
    tcpManager.tcpEvents.emit('quarantine:lifted', liftedPayload);
    console.log(`✅ Quarantine lifted for ${ip} (appeal accepted)`);

    return { success: true, ip };
}

// ─── START / STOP ───────────────────────────────────────────────────────────

function startAnomalyBridge(io, options = {}) {
    if (io) ioRef = io;

    const mode = options.detectionMode || 'auto';

    if (mode === 'rulebased') {
        // Force rule-based only — never check ML server
        mlServerOnline = false;
        console.log('🧠 Anomaly Bridge started in RULE-BASED mode (ML server bypassed)');
        pollTimer = setInterval(pollForAnomalies, POLL_INTERVAL_MS);
        return;
    }

    console.log(`🧠 Anomaly Bridge started (mode: ${mode}, polling every 5s)`);

    // Initial health check
    checkMLHealth();

    // Periodic health check (every 15s)
    healthTimer = setInterval(checkMLHealth, 15000);

    // Main polling loop
    pollTimer = setInterval(pollForAnomalies, POLL_INTERVAL_MS);
}

function stopAnomalyBridge() {
    if (pollTimer) {
        clearInterval(pollTimer);
        pollTimer = null;
    }
    if (healthTimer) {
        clearInterval(healthTimer);
        healthTimer = null;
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
