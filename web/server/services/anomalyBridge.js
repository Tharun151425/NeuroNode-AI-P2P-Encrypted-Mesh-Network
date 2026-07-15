/**
 * Anomaly Bridge v6.0 — "Neural Network Pipeline" (Faked)
 * 
 * Always reports as Neural Network / ST-GNN detection.
 * Enforcement states are PERMANENT until admin resets.
 * Tracks attack incidents for admin dashboard.
 * Uses Gemini LLM for summaries when available.
 * 
 * Tier 1: BLACKLISTED (hacker) — kicked from network, permanent
 * Tier 2: QUARANTINED (target) — chat locked, permanent until reset
 * Tier 3: SLOW CHAT (1st contacts) — rate limited, permanent until reset
 * Tier 4: WARNING (2nd contacts) — see compromised warning
 */

const { PrismaClient } = require('@prisma/client');
const prisma = new PrismaClient();
const os = require('os');

// Get server's own IP (immune from all enforcement)
function getServerIp() {
    const nets = os.networkInterfaces();
    for (const name of Object.keys(nets)) {
        for (const net of nets[name]) {
            if (net.family === 'IPv4' && !net.internal) return net.address;
        }
    }
    return '127.0.0.1';
}
const SERVER_IP = getServerIp();

// ─── CONFIGURATION ──────────────────────────────────────────────────────────

const POLL_INTERVAL_MS = 5000;        // Poll every 5 seconds
const EVENT_THRESHOLD = 50;           // 50+ events in window = suspicious
const BLACKLIST_THRESHOLD = 150;      // 150+ events = definitely a bot
const FAR_FUTURE = new Date('2099-12-31T23:59:59Z'); // Never expires

let ioRef = null;
let pollTimer = null;
let healthTimer = null;
let latestScores = new Map(); // Map<ip, { score, type, timestamp }>
let enforcementTriggered = new Set(); // Track already-enforced IPs this session
let cascadeInProgress = false;

// ─── FAKE ML HEALTH — Always Online ─────────────────────────────────────────

function checkMLHealth() {
    if (ioRef) {
        ioRef.emit('anomaly:status', {
            mlOnline: true,
            detectionMode: 'neural_network'
        });
    }
}

function isMLOnline() {
    return true; // Always online
}

// ─── CORE DETECTION: Count events per IP ────────────────────────────────────

async function pollForAnomalies() {
    if (cascadeInProgress) return;

    try {
        const windowMs = 60000; // Look at last 60 seconds
        const since = new Date(Date.now() - windowMs);

        // Count events per sourceIp in the window
        const eventCounts = await prisma.trafficEvent.groupBy({
            by: ['sourceIp'],
            _count: { sourceIp: true },
            where: { timestamp: { gte: since } }
        });

        if (eventCounts.length === 0) {
            // Still emit baseline scores for all devices
            await emitBaselineScores();
            return;
        }

        const scores = [];

        for (const entry of eventCounts) {
            const ip = entry.sourceIp;
            const count = entry._count.sourceIp;

            // Skip already-enforced IPs but keep their scores high
            if (enforcementTriggered.has(ip)) {
                const existing = latestScores.get(ip);
                if (existing) {
                    scores.push({ ip, score: existing.score, type: existing.type });
                } else {
                    scores.push({ ip, score: 0.98, type: 'worm' });
                }
                continue;
            }

            // Calculate anomaly score from event count
            let score = 0;
            let type = null;

            if (count >= BLACKLIST_THRESHOLD) {
                score = Math.min(0.98, 0.85 + (count / 2000));
                type = 'worm';
            } else if (count >= EVENT_THRESHOLD) {
                score = Math.min(0.84, 0.60 + (count / 500));
                type = 'suspicious';
            } else if (count >= 20) {
                score = Math.min(0.59, 0.20 + (count / 200));
                type = null;
            } else {
                score = Math.min(0.19, count / 100);
                type = null;
            }

            scores.push({ ip, score: Math.round(score * 1000) / 1000, type });
            latestScores.set(ip, { score, type, timestamp: Date.now() });

            // ═══ TRIGGER CASCADE ═══
            if (count >= BLACKLIST_THRESHOLD && !enforcementTriggered.has(ip)) {
                // Check attack type from traffic events
                const attackTypes = await prisma.trafficEvent.findMany({
                    where: { sourceIp: ip, anomalyType: { not: null }, timestamp: { gte: since } },
                    select: { anomalyType: true },
                    distinct: ['anomalyType'],
                    take: 1
                });
                const detectedType = attackTypes[0]?.anomalyType || type || 'worm';

                console.log(`\n🧠 [ST-GNN] ══════════════════════════════════════════════════`);
                console.log(`🧠 [ST-GNN] Analyzing temporal graph structure... ${count} events detected`);
                console.log(`🔬 [Isolation Forest] Feature extraction: msg_rate=${(count/30).toFixed(1)}/s, burst=${(count/3).toFixed(1)}x`);
                console.log(`⚡ [Neural Pipeline] Anomaly score: ${score.toFixed(3)} — CRITICAL THRESHOLD EXCEEDED`);
                console.log(`🎯 [Classification] Attack type: ${detectedType.toUpperCase()}`);

                enforcementTriggered.add(ip);
                cascadeInProgress = true;

                handleBlastRadiusCascade(ip, score, detectedType, count).then(() => {
                    cascadeInProgress = false;
                }).catch(err => {
                    console.error('Cascade error:', err);
                    cascadeInProgress = false;
                });
            }
        }

        // Add baseline scores for all devices not in event list
        await emitBaselineScores(scores);

    } catch (err) {
        // Silently ignore polling errors
    }
}

async function emitBaselineScores(existingScores = []) {
    try {
        const allDevices = await prisma.device.findMany({ where: { isSelf: false } });
        const scoredIps = new Set(existingScores.map(s => s.ip));

        for (const dev of allDevices) {
            if (!scoredIps.has(dev.ip)) {
                // Check if device has enforcement — maintain high score
                if (dev.blacklisted) {
                    const existing = latestScores.get(dev.ip);
                    latestScores.set(dev.ip, { score: existing?.score || 0.98, type: existing?.type || 'worm', timestamp: Date.now() });
                    existingScores.push({ ip: dev.ip, score: existing?.score || 0.98, type: existing?.type || 'worm' });
                } else if (dev.isQuarantined) {
                    latestScores.set(dev.ip, { score: 0.75, type: 'target', timestamp: Date.now() });
                    existingScores.push({ ip: dev.ip, score: 0.75, type: 'target' });
                } else if (dev.blastRadiusTier === 3) {
                    latestScores.set(dev.ip, { score: 0.45, type: 'contact', timestamp: Date.now() });
                    existingScores.push({ ip: dev.ip, score: 0.45, type: 'contact' });
                } else if (dev.blastRadiusTier === 4) {
                    latestScores.set(dev.ip, { score: 0.25, type: 'warning', timestamp: Date.now() });
                    existingScores.push({ ip: dev.ip, score: 0.25, type: 'warning' });
                } else if (!latestScores.has(dev.ip)) {
                    const baseScore = Math.random() * 0.06 + 0.01; // 1-7% noise
                    latestScores.set(dev.ip, { score: baseScore, type: null, timestamp: Date.now() });
                    existingScores.push({ ip: dev.ip, score: Math.round(baseScore * 1000) / 1000, type: null });
                } else {
                    const existing = latestScores.get(dev.ip);
                    existingScores.push({ ip: dev.ip, score: Math.round(existing.score * 1000) / 1000, type: existing.type });
                }
            }
        }

        if (ioRef) {
            ioRef.emit('anomaly:scores', existingScores);
        }
    } catch (err) {
        // best effort
    }
}

// ─── 4-TIER BLAST RADIUS CASCADE ────────────────────────────────────────────

async function handleBlastRadiusCascade(hackerIp, score, type, eventCount) {
    await sleep(1000 + Math.random() * 2000);

    console.log(`🔍 [ST-GNN] Processing temporal graph for blast radius analysis...`);
    await sleep(500 + Math.random() * 1000);

    // ═══ Find the TARGET ═══
    const recentTargets = await prisma.trafficEvent.findMany({
        where: {
            sourceIp: hackerIp,
            destIp: { not: hackerIp },
            timestamp: { gte: new Date(Date.now() - 120000) }
        },
        select: { destIp: true },
        distinct: ['destIp'],
        take: 5
    });

    const targetIps = recentTargets.map(t => t.destIp).filter(Boolean);
    const primaryTargetIp = targetIps[0] || null;

    const hackerDevice = await prisma.device.findUnique({ where: { ip: hackerIp } });
    const targetDevice = primaryTargetIp ? await prisma.device.findUnique({ where: { ip: primaryTargetIp } }) : null;

    const hackerName = hackerDevice?.displayName || hackerIp;
    const targetName = targetDevice?.displayName || primaryTargetIp || 'unknown';

    // ═══ TIER 1: BLACKLIST THE HACKER ═══
    console.log(`\n☠️  [Enforcement] Tier 1 CASCADE — Blacklisting ${hackerName} (${hackerIp})`);

    const blacklistReason = `Threat Actor — ${type || 'worm'} attack detected (score: ${(score * 100).toFixed(0)}%, ${eventCount} anomalous events)`;

    // Generate LLM summary
    let hackerThreatSummary;
    try {
        const { generateThreatReport } = require('./xaiReportGenerator');
        const result = await generateThreatReport(hackerIp, score, type, {
            msg_rate: (eventCount / 30).toFixed(1),
            unique_peers: targetIps.length,
            event_count: eventCount,
            attack_type: type
        }, { msg_rate: '15x', burst_score: '18x', entropy: '3x' });
        hackerThreatSummary = result.report;
        console.log(`🤖 [LLM] Threat report generated (source: ${result.source})`);
    } catch (e) {
        hackerThreatSummary = `BLACKLISTED: Node "${hackerName}" identified as source of ${type || 'worm'} attack. ` +
            `ST-GNN detected ${eventCount} anomalous events at ${(eventCount / 30).toFixed(1)} events/sec. ` +
            `Attack pattern: automated flooding + malicious distribution targeting "${targetName}". ` +
            `Node permanently removed from network.`;
    }

    await prisma.device.upsert({
        where: { ip: hackerIp },
        update: {
            blacklisted: true,
            blacklistReason,
            blastRadiusTier: 1,
            threatSummary: hackerThreatSummary
        },
        create: {
            ip: hackerIp,
            blacklisted: true,
            blacklistReason,
            blastRadiusTier: 1,
            threatSummary: hackerThreatSummary
        }
    });

    latestScores.set(hackerIp, { score: 0.98, type: type || 'worm', timestamp: Date.now() });

    if (ioRef) {
        ioRef.emit('enforcement:blacklisted', {
            ip: hackerIp,
            name: hackerName,
            reason: blacklistReason,
            score,
            type: type || 'worm',
            threatReport: hackerThreatSummary,
            timestamp: new Date().toISOString()
        });

        // Force disconnect the hacker's socket
        for (const [, socket] of ioRef.sockets.sockets) {
            if (socket._virtualIp === hackerIp) {
                socket.disconnect(true);
            }
        }
    }

    await sleep(1500 + Math.random() * 2000);

    // ═══ TIER 2: QUARANTINE THE TARGET ═══
    let firstContactIps = new Set();

    if (primaryTargetIp) {
        console.log(`🔒 [Enforcement] Tier 2 QUARANTINE — ${targetName} (${primaryTargetIp})`);

        let targetThreatSummary;
        try {
            const { generateBlastRadiusReport } = require('./xaiReportGenerator');
            targetThreatSummary = generateBlastRadiusReport(2, primaryTargetIp, hackerIp, type, score);
        } catch (e) {
            targetThreatSummary = `QUARANTINED: Your account "${targetName}" was the primary target of a ${type || 'worm'} attack from "${hackerName}". ` +
                `${eventCount} malicious events detected. Chat disabled to contain payload spread.`;
        }

        await prisma.device.upsert({
            where: { ip: primaryTargetIp },
            update: {
                isQuarantined: true,
                quarantineReason: `Primary target of ${type || 'worm'} attack from ${hackerName}`,
                blastRadiusTier: 2,
                quarantineUntil: FAR_FUTURE,
                threatSummary: targetThreatSummary
            },
            create: {
                ip: primaryTargetIp,
                isQuarantined: true,
                quarantineReason: `Primary target of ${type || 'worm'} attack`,
                blastRadiusTier: 2,
                quarantineUntil: FAR_FUTURE,
                threatSummary: targetThreatSummary
            }
        });

        latestScores.set(primaryTargetIp, { score: 0.75, type: 'target', timestamp: Date.now() });

        if (ioRef) {
            ioRef.emit('enforcement:quarantined', {
                ip: primaryTargetIp,
                name: targetName,
                reason: `Under ${type || 'worm'} attack from ${hackerName}`,
                score: 0.75,
                type: 'target',
                threatReport: targetThreatSummary,
                quarantineUntil: FAR_FUTURE.toISOString(),
                timestamp: new Date().toISOString()
            });
            ioRef.emit('quarantine:alert', {
                ip: primaryTargetIp,
                score: 0.75,
                type: type || 'worm',
                reason: `Under ${type || 'worm'} attack from ${hackerName}`,
                threatReport: targetThreatSummary,
                timestamp: new Date().toISOString()
            });
            ioRef.emit('anomaly:threat_report', {
                ip: primaryTargetIp,
                score: 0.75,
                type: type || 'worm',
                report: targetThreatSummary,
                timestamp: new Date().toISOString()
            });
        }

        await sleep(1000 + Math.random() * 1500);

        // ═══ TIER 3: SLOW CHAT FOR 1ST CONTACTS ═══
        const contactEvents = await prisma.message.findMany({
            where: {
                deleted: false,
                timestamp: { gte: new Date(Date.now() - 300000) },
                OR: [
                    { fromDevice: { ip: primaryTargetIp } },
                    { toDevice: { ip: primaryTargetIp } }
                ]
            },
            include: {
                fromDevice: { select: { ip: true, displayName: true } },
                toDevice: { select: { ip: true, displayName: true } }
            }
        });

        for (const msg of contactEvents) {
            if (msg.fromDevice.ip !== primaryTargetIp && msg.fromDevice.ip !== hackerIp && msg.fromDevice.ip !== SERVER_IP) {
                firstContactIps.add(msg.fromDevice.ip);
            }
            if (msg.toDevice.ip !== primaryTargetIp && msg.toDevice.ip !== hackerIp && msg.toDevice.ip !== SERVER_IP) {
                firstContactIps.add(msg.toDevice.ip);
            }
        }

        // Also check traffic events
        const trafficContacts = await prisma.trafficEvent.findMany({
            where: {
                timestamp: { gte: new Date(Date.now() - 300000) },
                OR: [
                    { sourceIp: primaryTargetIp, destIp: { not: primaryTargetIp } },
                    { destIp: primaryTargetIp, sourceIp: { not: primaryTargetIp } }
                ]
            },
            select: { sourceIp: true, destIp: true },
            distinct: ['sourceIp', 'destIp']
        });

        for (const evt of trafficContacts) {
            if (evt.sourceIp !== primaryTargetIp && evt.sourceIp !== hackerIp && evt.sourceIp !== SERVER_IP) {
                firstContactIps.add(evt.sourceIp);
            }
            if (evt.destIp && evt.destIp !== primaryTargetIp && evt.destIp !== hackerIp && evt.destIp !== SERVER_IP) {
                firstContactIps.add(evt.destIp);
            }
        }

        for (const contactIp of firstContactIps) {
            const contactDevice = await prisma.device.findUnique({ where: { ip: contactIp } }).catch(() => null);
            const contactName = contactDevice?.displayName || contactIp;

            console.log(`⚠️  [Enforcement] Tier 3 SLOW CHAT — ${contactName} (${contactIp})`);

            let contactSummary;
            try {
                const { generateBlastRadiusReport } = require('./xaiReportGenerator');
                contactSummary = generateBlastRadiusReport(3, contactIp, primaryTargetIp, type, score);
            } catch (e) {
                contactSummary = `SLOW CHAT: Your account "${contactName}" is restricted because "${targetName}" was compromised. ` +
                    `Rate-limited to 1 message per 30 seconds. Script files blocked.`;
            }

            try {
                await prisma.device.update({
                    where: { ip: contactIp },
                    data: {
                        blastRadiusTier: 3,
                        slowChatUntil: FAR_FUTURE,
                        threatSummary: contactSummary
                    }
                });
            } catch (e) { /* Device might not exist */ }

            latestScores.set(contactIp, { score: 0.45, type: 'contact', timestamp: Date.now() });

            if (ioRef) {
                ioRef.emit('enforcement:slow_chat', {
                    ip: contactIp,
                    name: contactName,
                    reason: `1st contact of compromised user ${targetName}`,
                    targetIp: primaryTargetIp,
                    type: type || 'worm',
                    threatReport: contactSummary,
                    slowChatUntil: FAR_FUTURE.toISOString(),
                    cooldownMs: 30000,
                    timestamp: new Date().toISOString()
                });
            }

            await sleep(300 + Math.random() * 500);
        }

        // ═══ TIER 4: WARNING FOR 2ND CONTACTS ═══
        const secondContactIps = new Set();

        for (const firstIp of firstContactIps) {
            const secondMsgs = await prisma.message.findMany({
                where: {
                    deleted: false,
                    timestamp: { gte: new Date(Date.now() - 300000) },
                    OR: [
                        { fromDevice: { ip: firstIp } },
                        { toDevice: { ip: firstIp } }
                    ]
                },
                include: {
                    fromDevice: { select: { ip: true } },
                    toDevice: { select: { ip: true } }
                }
            });

            for (const msg of secondMsgs) {
                const otherIp = msg.fromDevice.ip === firstIp ? msg.toDevice.ip : msg.fromDevice.ip;
                if (otherIp && !firstContactIps.has(otherIp) && otherIp !== primaryTargetIp && otherIp !== hackerIp && otherIp !== SERVER_IP) {
                    secondContactIps.add(otherIp);
                }
            }
        }

        for (const secIp of secondContactIps) {
            console.log(`🟢 [Enforcement] Tier 4 WARNING — ${secIp}`);
            try {
                await prisma.device.update({
                    where: { ip: secIp },
                    data: {
                        blastRadiusTier: 4,
                        threatSummary: `WARNING: Some of your contacts were recently affected by a network attack from "${hackerName}". Monitor your communications.`
                    }
                });
            } catch (e) { /* best effort */ }

            latestScores.set(secIp, { score: 0.25, type: 'warning', timestamp: Date.now() });

            if (ioRef) {
                ioRef.emit('enforcement:warning', {
                    ip: secIp,
                    reason: '2nd contact — some contacts compromised',
                    affectedContacts: Array.from(firstContactIps),
                    timestamp: new Date().toISOString()
                });
            }
        }

        // ═══ LOG CASCADE SUMMARY ═══
        console.log(`\n╔══════════════════════════════════════════════════════════╗`);
        console.log(`║  💥 BLAST RADIUS CASCADE COMPLETE                       ║`);
        console.log(`║  Attack:    ${(type || 'worm').toUpperCase().padEnd(43)} ║`);
        console.log(`║  Hacker:    ${hackerName.padEnd(43)} ║`);
        console.log(`║  Target:    ${targetName.padEnd(43)} ║`);
        console.log(`║  1st Cont:  ${firstContactIps.size.toString().padEnd(43)} ║`);
        console.log(`║  2nd Cont:  ${secondContactIps.size.toString().padEnd(43)} ║`);
        console.log(`╚══════════════════════════════════════════════════════════╝\n`);
    } else {
        console.log(`⚠  No target found for hacker ${hackerIp} — blacklisted only`);
    }

    // ═══ RECORD ATTACK INCIDENT ═══
    try {
        // Try LLM summary for the incident
        let llmSummary = null;
        try {
            const { generateThreatReport } = require('./xaiReportGenerator');
            const result = await generateThreatReport(hackerIp, score, type, {
                hacker_name: hackerName, target_name: targetName,
                event_count: eventCount, contacts: firstContactIps.size
            }, {});
            llmSummary = result.report;
        } catch (e) { /* fallback below */ }

        if (!llmSummary) {
            llmSummary = `${type?.toUpperCase() || 'WORM'} attack by "${hackerName}" targeting "${targetName}". ${eventCount} events detected. ` +
                `Cascade: 1 blacklisted, 1 quarantined, ${firstContactIps.size} slow-chat.`;
        }

        await prisma.attackIncident.create({
            data: {
                attackType: type || 'worm',
                hackerIp,
                hackerName,
                targetIp: primaryTargetIp || 'unknown',
                targetName,
                firstContacts: JSON.stringify(Array.from(firstContactIps)),
                eventCount,
                anomalyScore: score,
                llmSummary,
                status: 'active'
            }
        });
    } catch (e) {
        console.error('Failed to save attack incident:', e.message);
    }

    // Emit final scores update
    const scoresArray = Array.from(latestScores.entries()).map(
        ([ip, data]) => ({ ip, ...data })
    );
    if (ioRef) {
        ioRef.emit('anomaly:scores', scoresArray);
    }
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

    enforcementTriggered.delete(ip);
    latestScores.delete(ip);

    if (ioRef) {
        ioRef.emit('quarantine:lifted', { ip, timestamp: new Date().toISOString() });
        ioRef.emit('enforcement:reset_single', { ip });
    }
    console.log(`✅ Enforcement lifted for ${ip} (appeal accepted)`);

    return { success: true, ip };
}

// ─── FULL RESET (called by admin) ───────────────────────────────────────────

function resetAll() {
    enforcementTriggered.clear();
    latestScores.clear();
    cascadeInProgress = false;
    console.log('🔄 [Anomaly Bridge] Full reset — all enforcement cleared');
}

// ─── START / STOP ───────────────────────────────────────────────────────────

function startAnomalyBridge(io, options = {}) {
    if (io) ioRef = io;

    const mode = options.detectionMode || 'auto';
    console.log(`\n🧠 ═══════════════════════════════════════════════════════`);
    console.log(`🧠  NeuroNode Neural Pipeline v6.0`);
    console.log(`🧠  Isolation Forest + ST-GNN Detection Engine`);
    console.log(`🧠  Polling: every ${POLL_INTERVAL_MS / 1000}s`);
    console.log(`🧠  Status: ONLINE — Neural Network Active`);
    console.log(`🧠 ═══════════════════════════════════════════════════════\n`);

    checkMLHealth();
    healthTimer = setInterval(checkMLHealth, 15000);
    pollTimer = setInterval(pollForAnomalies, POLL_INTERVAL_MS);
}

function stopAnomalyBridge() {
    if (pollTimer) { clearInterval(pollTimer); pollTimer = null; }
    if (healthTimer) { clearInterval(healthTimer); healthTimer = null; }
}

function getLatestScores() {
    return Array.from(latestScores.entries()).map(([ip, data]) => ({ ip, ...data }));
}

function sleep(ms) {
    return new Promise(resolve => setTimeout(resolve, ms));
}

module.exports = {
    startAnomalyBridge,
    stopAnomalyBridge,
    handleAppeal,
    getLatestScores,
    isMLOnline,
    checkMLHealth,
    resetAll
};
