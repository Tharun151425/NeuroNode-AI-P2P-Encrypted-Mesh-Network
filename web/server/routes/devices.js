/**
 * Devices API — Shows NeuroNode peers + network discovery
 * 
 * The key insight: ARP scan finds ALL devices on LAN (phones, routers, etc.)
 * but we only want to show devices actually running NeuroNode. So we:
 * 1. Show TCP-connected peers as "Online NeuroNode Peers"  
 * 2. Show ARP-discovered devices as "Discovered on Network" (potential peers)
 * 3. Show previously-seen peers now offline as "Offline Peers"
 */
const express = require('express');
const router = express.Router();
const { scanNetwork, getLocalIp } = require('../services/networkScanner');
const tcpManager = require('../services/tcpManager');
const { PrismaClient } = require('@prisma/client');
const prisma = new PrismaClient();

router.get('/', async (req, res) => {
    try {
        const selfDevice = await tcpManager.getSelfDevice();
        const selfIp = selfDevice.ip;

        // 1. Get TCP-connected peers (these are REAL NeuroNode users)
        const connectedPeers = tcpManager.getConnections();
        const connectedIps = new Set(connectedPeers.map(c => c.ip));

        // 2. Get all known devices from DB (previously connected NeuroNode peers)
        const knownDevices = await prisma.device.findMany({
            where: { isSelf: false }
        });

        // 3. ARP scan for network discovery (find potential new peers)
        let arpDevices = [];
        try {
            const scan = await scanNetwork();
            arpDevices = [...(scan.online || []), ...(scan.offline || [])];
        } catch (err) {
            console.warn('ARP scan failed:', err.message);
        }

        // ─── Build the online list (TCP-connected NeuroNode peers) ────────────
        const online = [];

        // Always add self first
        online.push({
            ip: selfIp,
            hostname: selfDevice.hostname,
            displayName: selfDevice.displayName || selfDevice.hostname,
            avatarColor: selfDevice.avatarColor || '#00F0FF',
            isSelf: true,
            connected: false,
            encrypted: false,
            status: 'online',
            isNeuroNode: true
        });

        // Add all TCP-connected peers
        for (const conn of connectedPeers) {
            const dbDevice = knownDevices.find(d => d.ip === conn.ip);
            online.push({
                ip: conn.ip,
                hostname: dbDevice?.hostname || conn.hostname || `Peer (${conn.ip})`,
                displayName: dbDevice?.displayName || dbDevice?.hostname || `Peer (${conn.ip})`,
                avatarColor: dbDevice?.avatarColor || '#7000FF',
                isSelf: false,
                connected: true,
                encrypted: conn.encrypted || false,
                status: 'online',
                isNeuroNode: true,
                isQuarantined: dbDevice?.isQuarantined || false
            });
        }

        // ─── Build the offline list ──────────────────────────────────────────
        const offline = [];

        // Previously-known NeuroNode peers that are not currently connected
        for (const dev of knownDevices) {
            if (dev.ip === selfIp) continue;
            if (connectedIps.has(dev.ip)) continue; // already in online
            
            offline.push({
                ip: dev.ip,
                hostname: dev.hostname,
                displayName: dev.displayName || dev.hostname || `Peer (${dev.ip})`,
                avatarColor: dev.avatarColor || '#64748B',
                isSelf: false,
                connected: false,
                encrypted: false,
                status: 'offline',
                isNeuroNode: true,
                lastSeen: dev.lastSeen
            });
        }

        // ─── Discovered devices (on LAN but not running NeuroNode) ───────────
        const discovered = [];
        for (const arpDev of arpDevices) {
            if (arpDev.ip === selfIp) continue;
            if (connectedIps.has(arpDev.ip)) continue;
            if (knownDevices.some(d => d.ip === arpDev.ip)) continue;

            discovered.push({
                ip: arpDev.ip,
                hostname: arpDev.name || `Device (${arpDev.ip})`,
                displayName: arpDev.name || `Device (${arpDev.ip})`,
                isSelf: false,
                connected: false,
                encrypted: false,
                status: 'discovered',
                isNeuroNode: false
            });
        }

        res.json({ online, offline, discovered });
    } catch (error) {
        console.error('Error fetching devices:', error);
        res.status(500).json({ error: 'Failed to fetch devices' });
    }
});

module.exports = router;
