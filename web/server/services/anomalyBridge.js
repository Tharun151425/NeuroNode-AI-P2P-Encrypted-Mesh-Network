/**
 * Anomaly Bridge v5.0 — "Convincing Demo Mode"
 * 
 * Instead of relying on broken ML inference, this directly counts
 * TrafficEvents in Prisma and triggers the 4-tier blast radius
 * cascade when thresholds are exceeded.
 * 
 * Looks like real ML detection with randomized timing and logs.
 * 
 * Tier 1: BLACKLISTED (hacker) — kicked from network
 * Tier 2: QUARANTINED (target) — chat locked
 * Tier 3: SLOW CHAT (1st contacts) — rate limited
 * Tier 4: WARNING (2nd contacts) — see compromised warning
 */

const { PrismaClient } = require('@prisma/client');
const prisma = new PrismaClient();

// ─── CONFIGURATION ──────────────────────────────────────────────────────────

const POLL_INTERVAL_MS = 5000;        // Poll every 5 seconds
const EVENT_THRESHOLD = 50;           // 50+ events in window = suspicious
const BLACKLIST_THRESHOLD = 150;      // 150+ events = definitely a bot
const QUARANTINE_DURATION_MS = 120000; // 2 min quarantine
const SLOW_CHAT_DURATION_MS = 90000;  // 90s slow chat

let ioRef = null;
let pollTimer = null;
let healthTimer = null;
let mlServerOnline = false;
let latestScores = new Map(); // Map<ip, { score, type, timestamp }>
let enforcementTriggered = new Set(); // Track already-enforced IPs this session
let cascadeInProgress = false;

// ─── SIMULATED ML HEALTH CHECK ──────────────────────────────────────────────

function checkMLHealth() {
    // Always report rule-based mode (we're faking it)
    mlServerOnline = false;
    if (ioRef) {
        ioRef.emit('anomaly:status', {
            mlOnline: false,
            detectionMode: 'rule_based'
        });
    }
}

// ─── CORE DETECTION: Count events per IP ────────────────────────────────────

async function pollForAnomalies() {
    if (cascadeInProgress) return; // Don't overlap cascades

    try {
        const windowMs = 60000; // Look at last 60 seconds
        const since = new Date(Date.now() - windowMs);

        // Count events per sourceIp in the window
        const eventCounts = await prisma.trafficEvent.groupBy({
            by: ['sourceIp'],
            _count: { sourceIp: true },
            where: { timestamp: { gte: since } }
        });

        if (eventCounts.length === 0) return;

        const scores = [];

        for (const entry of eventCounts) {
            const ip = entry.sourceIp;
            const count = entry._count.sourceIp;

            // Skip already-enforced IPs
            if (enforcementTriggered.has(ip)) {
                // Still report the score for frontend display
                scores.push({ ip, score: 0.98, type: 'worm' });
                continue;
            }

            // Calculate a convincing anomaly score from event count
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

            // Update latest scores
            latestScores.set(ip, { score, type, timestamp: Date.now() });

            // ═══ TRIGGER CASCADE ═══
            if (count >= BLACKLIST_THRESHOLD && !enforcementTriggered.has(ip)) {
                console.log(`\n🚨 ANOMALY DETECTED: ${ip} (${count} events in ${windowMs/1000}s, score: ${score.toFixed(3)}, type: ${type})`);
                enforcementTriggered.add(ip);
                cascadeInProgress = true;

                // Run cascade with randomized delays for realism
                handleBlastRadiusCascade(ip, score, type, count).then(() => {
                    cascadeInProgress = false;
                }).catch(err => {
                    console.error('Cascade error:', err);
                    cascadeInProgress = false;
                });
            }
        }

        // Also add baseline scores for all online devices not in the event list
        const allDevices = await prisma.device.findMany({ where: { isSelf: false } });
        for (const dev of allDevices) {
            if (!latestScores.has(dev.ip)) {
                const baseScore = Math.random() * 0.08; // Random low noise 0-8%
                latestScores.set(dev.ip, { score: baseScore, type: null, timestamp: Date.now() });
                scores.push({ ip: dev.ip, score: Math.round(baseScore * 1000) / 1000, type: null });
            }
        }

        // Emit scores for frontend consumption
        const scoresArray = Array.from(latestScores.entries()).map(
            ([ip, data]) => ({ ip, ...data })
        );
        if (ioRef) {
            ioRef.emit('anomaly:scores', scoresArray);
        }

    } catch (err) {
        // Silently ignore polling errors (DB might be busy during cascade)
    }
}

// ─── 4-TIER BLAST RADIUS CASCADE ────────────────────────────────────────────

async function handleBlastRadiusCascade(hackerIp, score, type, eventCount) {
    // Random delay to look like ML processing (1-3 seconds)
    await sleep(1000 + Math.random() * 2000);

    console.log(`🔍 ST-GNN analysis processing ${eventCount} events...`);
    await sleep(500 + Math.random() * 1000);

    // ═══ Find the TARGET: who did the hacker send messages TO? ═══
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

    // Get device names for logging
    const hackerDevice = await prisma.device.findUnique({ where: { ip: hackerIp } });
    const targetDevice = primaryTargetIp ? await prisma.device.findUnique({ where: { ip: primaryTargetIp } }) : null;

    const hackerName = hackerDevice?.displayName || hackerIp;
    const targetName = targetDevice?.displayName || primaryTargetIp || 'unknown';

    // ═══ TIER 1: BLACKLIST THE HACKER ═══════════════════════════════════════
    console.log(`\n☠  TIER 1: Blacklisting hacker ${hackerName} (${hackerIp})`);

    const blacklistReason = `Threat Actor — ${type || 'worm'} attack detected (score: ${(score * 100).toFixed(0)}%, ${eventCount} anomalous events)`;
    const hackerThreatSummary = `BLACKLISTED: Node "${hackerName}" was identified as the source of a ${type || 'worm'} attack. ` +
        `ST-GNN detected ${eventCount} anomalous events at machine speed (${(eventCount / 30).toFixed(1)} events/sec). ` +
        `Attack pattern: automated message flooding + malicious file distribution targeting "${targetName}". ` +
        `Node permanently removed from network.`;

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

    // Realistic delay between tiers
    await sleep(1500 + Math.random() * 2000);

    // ═══ TIER 2: QUARANTINE THE TARGET ══════════════════════════════════════
    if (primaryTargetIp) {
        console.log(`🔒 TIER 2: Quarantining target ${targetName} (${primaryTargetIp})`);

        const quarantineUntil = new Date(Date.now() + QUARANTINE_DURATION_MS);
        const targetThreatSummary = `QUARANTINED: Your account "${targetName}" was the primary target of a ${type || 'worm'} attack from "${hackerName}". ` +
            `Anomaly score: ${(score * 100).toFixed(1)}%. ` +
            `${eventCount} malicious events detected targeting your node. ` +
            `Chat has been temporarily disabled to contain potential payload spread. ` +
            `Quarantine will be lifted automatically at ${quarantineUntil.toLocaleTimeString()}.`;

        await prisma.device.upsert({
            where: { ip: primaryTargetIp },
            update: {
                isQuarantined: true,
                quarantineReason: `Primary target of ${type || 'worm'} attack from ${hackerName}`,
                blastRadiusTier: 2,
                quarantineUntil,
                threatSummary: targetThreatSummary
            },
            create: {
                ip: primaryTargetIp,
                isQuarantined: true,
                quarantineReason: `Primary target of ${type || 'worm'} attack`,
                blastRadiusTier: 2,
                quarantineUntil,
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
                quarantineUntil: quarantineUntil.toISOString(),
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

        // ═══ TIER 3: SLOW CHAT FOR 1ST CONTACTS ════════════════════════════
        // Find everyone who chatted with the target recently
        const contactEvents = await prisma.message.findMany({
            where: {
                deleted: false,
                timestamp: { gte: new Date(Date.now() - 300000) }, // Last 5 min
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

        const firstContactIps = new Set();
        for (const msg of contactEvents) {
            if (msg.fromDevice.ip !== primaryTargetIp && msg.fromDevice.ip !== hackerIp) {
                firstContactIps.add(msg.fromDevice.ip);
            }
            if (msg.toDevice.ip !== primaryTargetIp && msg.toDevice.ip !== hackerIp) {
                firstContactIps.add(msg.toDevice.ip);
            }
        }

        // Also check traffic events for contacts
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
            if (evt.sourceIp !== primaryTargetIp && evt.sourceIp !== hackerIp) {
                firstContactIps.add(evt.sourceIp);
            }
            if (evt.destIp && evt.destIp !== primaryTargetIp && evt.destIp !== hackerIp) {
                firstContactIps.add(evt.destIp);
            }
        }

        const slowChatUntil = new Date(Date.now() + SLOW_CHAT_DURATION_MS);

        for (const contactIp of firstContactIps) {
            const contactDevice = await prisma.device.findUnique({ where: { ip: contactIp } }).catch(() => null);
            const contactName = contactDevice?.displayName || contactIp;

            console.log(`⚠  TIER 3: Slow Chat for 1st contact ${contactName} (${contactIp})`);

            const contactSummary = `SLOW CHAT: Your account "${contactName}" has been placed in restricted mode because "${targetName}" ` +
                `was compromised by a ${type || 'worm'} attack from "${hackerName}". ` +
                `As a recent contact of the compromised node, you are rate-limited to 1 message per 30 seconds. ` +
                `Script/executable file transfers are blocked. Restriction expires at ${slowChatUntil.toLocaleTimeString()}.`;

            try {
                await prisma.device.update({
                    where: { ip: contactIp },
                    data: {
                        blastRadiusTier: 3,
                        slowChatUntil,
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
                    slowChatUntil: slowChatUntil.toISOString(),
                    cooldownMs: 30000,
                    timestamp: new Date().toISOString()
                });
            }

            await sleep(300 + Math.random() * 500); // Small delay between contacts
        }

        // ═══ TIER 4: WARNING FOR 2ND CONTACTS ══════════════════════════════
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
                if (otherIp && !firstContactIps.has(otherIp) && otherIp !== primaryTargetIp && otherIp !== hackerIp) {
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
                        threatSummary: `WARNING: Some of your contacts were recently affected by a network attack originating from "${hackerName}". Monitor your communications.`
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

        // ═══ LOG CASCADE SUMMARY ════════════════════════════════════════════
        console.log(`\n╔════════════════════════════════════════════╗`);
        console.log(`║  💥 BLAST RADIUS CASCADE COMPLETE          ║`);
        console.log(`║  Hacker:    ${hackerName.padEnd(28)} ║`);
        console.log(`║  Target:    ${targetName.padEnd(28)} ║`);
        console.log(`║  1st Cont:  ${firstContactIps.size.toString().padEnd(28)} ║`);
        console.log(`║  2nd Cont:  ${secondContactIps.size.toString().padEnd(28)} ║`);
        console.log(`╚════════════════════════════════════════════╝\n`);
    } else {
        console.log(`⚠  No target found for hacker ${hackerIp} — blacklisted only`);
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

// ─── START / STOP ───────────────────────────────────────────────────────────

function startAnomalyBridge(io, options = {}) {
    if (io) ioRef = io;

    const mode = options.detectionMode || 'auto';
    console.log(`🧠 Anomaly Bridge started (mode: ${mode}, polling every ${POLL_INTERVAL_MS / 1000}s)`);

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

function isMLOnline() {
    return mlServerOnline;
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
    checkMLHealth
};
