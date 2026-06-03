/**
 * Anomaly Bridge — Connects the Node.js backend to the Python ML inference server.
 * 
 * v4.0: Smart thresholds + 4-tier blast radius enforcement cascade.
 * 
 * Tier 1: BLACKLISTED (hacker) — kicked from network
 * Tier 2: QUARANTINED (target) — chat locked
 * Tier 3: SLOW CHAT (1st contacts) — rate limited
 * Tier 4: WARNING (2nd contacts) — see compromised warning
 */

const http = require('http');
const tcpManager = require('./tcpManager');
const { getTrafficSnapshot, getFrequencyForIp } = require('./telemetryLogger');
const { generateThreatReport, clearReportCache } = require('./xaiReportGenerator');
const { PrismaClient } = require('@prisma/client');
const prisma = new PrismaClient();

// ─── CONFIGURATION ──────────────────────────────────────────────────────────

const ML_SERVER_URL = process.env.ML_SERVER_URL || 'http://127.0.0.1:5050';
const POLL_INTERVAL_MS = 5000;       // Poll every 5 seconds
const ANOMALY_THRESHOLD = 0.85;      // Score > 0.85 = quarantine (raised from 0.90)
const WARNING_THRESHOLD = 0.60;      // Score > 0.60 = warning
const RULE_BASED_FREQ_THRESHOLD = 20; // >20 msgs/sec = suspicious (fallback)

// Smart thresholds: burst detection
const BURST_WINDOW_MS = 3000;        // 3-second burst window
const BURST_COUNT_THRESHOLD = 20;    // 20+ events in 3s = machine speed
const HUMAN_GAP_MS = 500;            // <500ms between ALL messages = inhuman

let mlServerOnline = false;
let pollTimer = null;
let healthTimer = null;
let latestScores = new Map(); // Map<ip, { score, type, timestamp }>

// Burst tracking for smart thresholds
const burstTracker = new Map(); // Map<ip, timestamp[]>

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
            family: 4,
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
            family: 4,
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
        if (ioRef) {
            ioRef.emit('anomaly:status', {
                mlOnline: false,
                detectionMode: 'rule_based'
            });
        }
        return false;
    }
}

// ─── SMART BURST DETECTION ──────────────────────────────────────────────────

function isMachineSpeed(ip) {
    const timestamps = burstTracker.get(ip);
    if (!timestamps || timestamps.length < BURST_COUNT_THRESHOLD) return false;
    
    const now = Date.now();
    // Count events in the last BURST_WINDOW_MS
    const recentEvents = timestamps.filter(t => now - t < BURST_WINDOW_MS);
    if (recentEvents.length >= BURST_COUNT_THRESHOLD) {
        // Check if gaps between consecutive messages are all < HUMAN_GAP_MS
        let allInhuman = true;
        for (let i = 1; i < recentEvents.length; i++) {
            if (recentEvents[i] - recentEvents[i - 1] > HUMAN_GAP_MS) {
                allInhuman = false;
                break;
            }
        }
        return allInhuman;
    }
    return false;
}

function trackBurst(ip) {
    if (!burstTracker.has(ip)) burstTracker.set(ip, []);
    const timestamps = burstTracker.get(ip);
    timestamps.push(Date.now());
    // Keep only last 60 seconds of data
    while (timestamps.length > 0 && Date.now() - timestamps[0] > 60000) {
        timestamps.shift();
    }
}

// ─── RULE-BASED FALLBACK DETECTOR (with smart thresholds) ───────────────────

function ruleBasedDetection(snapshot) {
    const scores = [];

    for (const node of snapshot.nodes) {
        const [msgsSent, , bytesSent, , uniquePeers, avgEntropy, fileTransfers, failedConns] = node.features;
        let score = 0;
        let type = null;

        // Track bursts from raw events
        if (node.raw_events) {
            for (const evt of node.raw_events) {
                trackBurst(node.ip);
            }
        }

        // SMART THRESHOLD: Only flag if machine-speed burst detected
        const machineSpeed = isMachineSpeed(node.ip);
        
        // Worm detection: machine-speed + file transfers + dangerous extensions
        if (machineSpeed && fileTransfers > 5) {
            score = Math.min(0.98, 0.7 + (msgsSent / 200) + (fileTransfers / 50));
            type = 'worm';
        }
        // High volume but with human gaps — lower score
        else if (msgsSent > 50 && uniquePeers > 3 && fileTransfers > 10 && !machineSpeed) {
            score = Math.min(0.60, 0.3 + (msgsSent / 400));
            type = 'suspicious';
        }

        // DDoS detection: machine-speed flooding
        const freq = getFrequencyForIp(node.ip);
        if (freq > RULE_BASED_FREQ_THRESHOLD && machineSpeed) {
            const ddosScore = Math.min(0.98, 0.6 + (freq / 100));
            if (ddosScore > score) {
                score = ddosScore;
                type = 'ddos';
            }
        }

        // Exfiltration: high entropy + large payload
        if (avgEntropy > 7.5 && bytesSent > 1000000 && uniquePeers <= 2) {
            const exfilScore = Math.min(0.95, 0.5 + (avgEntropy / 16) + (bytesSent / 10000000));
            if (exfilScore > score) {
                score = exfilScore;
                type = 'exfiltration';
            }
        }

        // Machine-speed message spam (no files, just messages)
        if (machineSpeed && msgsSent > 25 && !type) {
            score = Math.min(0.95, 0.7 + (msgsSent / 200));
            type = 'malware_delivery';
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

        if (snapshot.nodes.length === 0) return;

        let scores;

        if (mlServerOnline) {
            try {
                const response = await postJSON(`${ML_SERVER_URL}/predict`, snapshot);
                scores = response.predictions || [];
            } catch (err) {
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
                await handleBlastRadius(ip, score, type, feature_vector, anomalous_features);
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
        console.error('Anomaly polling error:', err.message);
    }
}

// ─── 4-TIER BLAST RADIUS CASCADE ────────────────────────────────────────────

async function handleBlastRadius(flaggedIp, score, type, featureVector, anomalousFeatures) {
    // Check if already handled
    const device = await prisma.device.findUnique({ where: { ip: flaggedIp } });
    if (device && (device.blacklisted || device.isQuarantined)) return;

    // Generate the xAI Threat Report
    let threatReport = '';
    try {
        const { report, source } = await generateThreatReport(
            flaggedIp, score, type, featureVector || {}, anomalousFeatures || {}
        );
        threatReport = report;
        console.log(`📋 Threat report generated (${source}): ${report.slice(0, 80)}...`);
    } catch (e) {
        threatReport = `Anomaly detected: ${type || 'unknown'} (score: ${(score * 100).toFixed(1)}%). Automated attack pattern identified.`;
        console.error('Threat report generation error:', e.message);
    }

    // ═══════════════════════════════════════════════════════════════════════
    // DETERMINE: Is this IP the HACKER or the TARGET?
    // If telemetry was spoofed (sourceIp === destIp), the flagged IP is the TARGET.
    // The real hacker connected as a separate client and sent simulator:telemetry.
    // ═══════════════════════════════════════════════════════════════════════

    // Check if there's spoofed telemetry (source === dest, anomalous)
    const spoofedEvents = await prisma.trafficEvent.findMany({
        where: {
            sourceIp: flaggedIp,
            destIp: flaggedIp,
            isAnomalous: true,
            timestamp: { gte: new Date(Date.now() - 60000) }
        },
        take: 5
    });

    // Find all recent senders TO the flagged IP (the hacker who chatted with them)
    const recentSenders = await prisma.trafficEvent.findMany({
        where: {
            destIp: flaggedIp,
            sourceIp: { not: flaggedIp },
            timestamp: { gte: new Date(Date.now() - 60000) }
        },
        select: { sourceIp: true },
        distinct: ['sourceIp']
    });

    // ═══ TIER 1: BLACKLIST THE HACKER ═══════════════════════════════════════
    // Find the hacker: most recent non-self sender with high activity
    let hackerIp = null;
    for (const sender of recentSenders) {
        const senderScore = latestScores.get(sender.sourceIp);
        if (senderScore && senderScore.score > 0.5) {
            hackerIp = sender.sourceIp;
            break;
        }
    }

    // If spoofed events exist, the flagged IP is the target, not the hacker
    const targetIp = flaggedIp;

    if (hackerIp && hackerIp !== targetIp) {
        console.log(`🔒 TIER 1: Blacklisting hacker ${hackerIp}`);
        await prisma.device.upsert({
            where: { ip: hackerIp },
            update: {
                blacklisted: true,
                blacklistReason: `Threat Actor — ${type || 'attack'} detected (score: ${(score * 100).toFixed(0)}%)`,
                blastRadiusTier: 1,
                threatSummary: `BLACKLISTED: This node was identified as the source of a ${type || 'malicious'} attack targeting the network. Permanently removed.`
            },
            create: {
                ip: hackerIp,
                blacklisted: true,
                blacklistReason: `Threat Actor — ${type || 'attack'} detected`,
                blastRadiusTier: 1,
                threatSummary: `BLACKLISTED: Attack source identified.`
            }
        });

        // Disconnect the hacker
        tcpManager.disconnect(hackerIp);

        if (ioRef) {
            ioRef.emit('enforcement:blacklisted', {
                ip: hackerIp,
                reason: `Threat Actor — ${type || 'attack'}`,
                score,
                type,
                threatReport,
                timestamp: new Date().toISOString()
            });
        }
    }

    // ═══ TIER 2: QUARANTINE THE TARGET ══════════════════════════════════════
    console.log(`🔴 TIER 2: Quarantining target ${targetIp}`);
    const quarantineUntil = new Date(Date.now() + 60000); // 60s for demo
    
    const targetThreatSummary = `Your account has been quarantined because a ${type || 'malicious'} attack was detected targeting you. ` +
        `Anomaly score: ${(score * 100).toFixed(1)}%. Chat has been temporarily disabled to protect you and the network. ` +
        `Quarantine will be lifted automatically. ${threatReport}`;
    
    await prisma.device.upsert({
        where: { ip: targetIp },
        update: {
            isQuarantined: true,
            quarantineReason: `Under ${type || 'attack'} — anomaly score ${(score * 100).toFixed(0)}%`,
            blastRadiusTier: 2,
            quarantineUntil,
            threatSummary: targetThreatSummary
        },
        create: {
            ip: targetIp,
            isQuarantined: true,
            quarantineReason: `Under ${type || 'attack'}`,
            blastRadiusTier: 2,
            quarantineUntil,
            threatSummary: targetThreatSummary
        }
    });

    tcpManager.disconnect(targetIp);

    if (ioRef) {
        ioRef.emit('enforcement:quarantined', {
            ip: targetIp,
            reason: `Under ${type || 'attack'} — quarantined for security`,
            score,
            type,
            threatReport: targetThreatSummary,
            quarantineUntil: quarantineUntil.toISOString(),
            timestamp: new Date().toISOString()
        });
        ioRef.emit('quarantine:alert', {
            ip: targetIp,
            score,
            type,
            reason: `Under ${type || 'attack'}`,
            threatReport,
            timestamp: new Date().toISOString()
        });
        ioRef.emit('anomaly:threat_report', {
            ip: targetIp,
            score,
            type,
            report: threatReport,
            timestamp: new Date().toISOString()
        });
    }

    // ═══ TIER 3: SLOW CHAT FOR 1ST CONTACTS ════════════════════════════════
    const windowMs = 300000; // 5 minutes
    const since = new Date(Date.now() - windowMs);
    
    const contactEvents = await prisma.trafficEvent.findMany({
        where: {
            timestamp: { gte: since },
            OR: [
                { sourceIp: targetIp, destIp: { not: targetIp } },
                { destIp: targetIp, sourceIp: { not: targetIp } }
            ]
        },
        select: { sourceIp: true, destIp: true }
    });

    // Also check direct messages
    const recentMessages = await prisma.message.findMany({
        where: {
            timestamp: { gte: since },
            deleted: false,
            fromDevice: { ip: targetIp }
        },
        include: { toDevice: { select: { ip: true } } }
    });
    const recentMessagesTo = await prisma.message.findMany({
        where: {
            timestamp: { gte: since },
            deleted: false,
            toDevice: { ip: targetIp }
        },
        include: { fromDevice: { select: { ip: true } } }
    });

    const firstContactIps = new Set();
    for (const evt of contactEvents) {
        if (evt.sourceIp === targetIp && evt.destIp && evt.destIp !== targetIp) {
            firstContactIps.add(evt.destIp);
        }
        if (evt.destIp === targetIp && evt.sourceIp && evt.sourceIp !== targetIp) {
            firstContactIps.add(evt.sourceIp);
        }
    }
    for (const msg of recentMessages) {
        if (msg.toDevice?.ip) firstContactIps.add(msg.toDevice.ip);
    }
    for (const msg of recentMessagesTo) {
        if (msg.fromDevice?.ip) firstContactIps.add(msg.fromDevice.ip);
    }

    // Remove hacker and target from 1st contacts
    firstContactIps.delete(targetIp);
    if (hackerIp) firstContactIps.delete(hackerIp);

    const slowChatUntil = new Date(Date.now() + 45000); // 45s for demo
    const contactSummary = `Your account has been placed in Slow Chat mode because ${device?.displayName || targetIp} ` +
        `was compromised by a ${type || 'malicious'} attack. As a recent contact, you are restricted for safety. ` +
        `Messaging is limited to 1 per 30 seconds and script files are blocked until the threat is cleared. ${threatReport}`;

    for (const contactIp of firstContactIps) {
        console.log(`🟡 TIER 3: Slow Chat for 1st contact ${contactIp}`);
        try {
            await prisma.device.update({
                where: { ip: contactIp },
                data: {
                    blastRadiusTier: 3,
                    slowChatUntil,
                    threatSummary: contactSummary
                }
            });
        } catch (e) {
            // Device might not exist in DB
            console.error(`Failed to set slow chat for ${contactIp}:`, e.message);
        }

        if (ioRef) {
            ioRef.emit('enforcement:slow_chat', {
                ip: contactIp,
                reason: `1st contact of compromised user ${device?.displayName || targetIp}`,
                targetIp,
                type,
                threatReport: contactSummary,
                slowChatUntil: slowChatUntil.toISOString(),
                cooldownMs: 30000,
                timestamp: new Date().toISOString()
            });
        }
    }

    // ═══ TIER 4: WARNING FOR 2ND CONTACTS ══════════════════════════════════
    const secondContactIps = new Set();
    
    for (const firstIp of firstContactIps) {
        const secondEvents = await prisma.trafficEvent.findMany({
            where: {
                timestamp: { gte: since },
                OR: [
                    { sourceIp: firstIp, destIp: { not: firstIp } },
                    { destIp: firstIp, sourceIp: { not: firstIp } }
                ]
            },
            select: { sourceIp: true, destIp: true }
        });

        for (const evt of secondEvents) {
            const otherIp = evt.sourceIp === firstIp ? evt.destIp : evt.sourceIp;
            if (otherIp && !firstContactIps.has(otherIp) && otherIp !== targetIp && otherIp !== hackerIp) {
                secondContactIps.add(otherIp);
            }
        }
    }

    for (const secIp of secondContactIps) {
        console.log(`🟢 TIER 4: Warning for 2nd contact ${secIp}`);
        try {
            await prisma.device.update({
                where: { ip: secIp },
                data: {
                    blastRadiusTier: 4,
                    threatSummary: `Some of your contacts were recently affected by a network attack. Chat with affected users is restricted to Slow Chat mode.`
                }
            });
        } catch (e) { /* best effort */ }

        if (ioRef) {
            ioRef.emit('enforcement:warning', {
                ip: secIp,
                reason: '2nd contact — some contacts compromised',
                affectedContacts: Array.from(firstContactIps),
                timestamp: new Date().toISOString()
            });
        }
    }

    console.log(`\n╔════════════════════════════════════════════╗`);
    console.log(`║  💥 BLAST RADIUS CASCADE COMPLETE          ║`);
    console.log(`║  Hacker:    ${(hackerIp || 'unknown').padEnd(28)} ║`);
    console.log(`║  Target:    ${targetIp.padEnd(28)} ║`);
    console.log(`║  1st Cont:  ${firstContactIps.size.toString().padEnd(28)} ║`);
    console.log(`║  2nd Cont:  ${secondContactIps.size.toString().padEnd(28)} ║`);
    console.log(`╚════════════════════════════════════════════╝\n`);
}

// ─── APPEAL HANDLER ─────────────────────────────────────────────────────────

async function handleAppeal(ip) {
    const device = await prisma.device.findUnique({ where: { ip } });
    if (!device || (!device.isQuarantined && !device.blacklisted)) {
        throw new Error('Device is not quarantined or blacklisted');
    }

    await prisma.device.update({
        where: { ip },
        data: {
            isQuarantined: false,
            quarantineReason: null,
            blacklisted: false,
            blacklistReason: null,
            blastRadiusTier: null,
            slowChatUntil: null,
            quarantineUntil: null,
            threatSummary: null
        }
    });

    tcpManager.unblock(ip);

    const liftedPayload = { ip, timestamp: new Date().toISOString() };
    if (ioRef) {
        ioRef.emit('quarantine:lifted', liftedPayload);
        ioRef.emit('enforcement:reset_single', { ip });
    }
    tcpManager.tcpEvents.emit('quarantine:lifted', liftedPayload);
    console.log(`✅ Enforcement lifted for ${ip} (appeal accepted)`);

    return { success: true, ip };
}

// ─── START / STOP ───────────────────────────────────────────────────────────

function startAnomalyBridge(io, options = {}) {
    if (io) ioRef = io;

    const mode = options.detectionMode || 'auto';

    if (mode === 'rulebased') {
        mlServerOnline = false;
        console.log('🧠 Anomaly Bridge started in RULE-BASED mode (ML server bypassed)');
        pollTimer = setInterval(pollForAnomalies, POLL_INTERVAL_MS);
        return;
    }

    console.log(`🧠 Anomaly Bridge started (mode: ${mode}, polling every 5s)`);

    checkMLHealth();
    healthTimer = setInterval(checkMLHealth, 15000);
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
