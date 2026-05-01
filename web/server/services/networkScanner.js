const findLocalDevices = require('local-devices');
const { PrismaClient } = require('@prisma/client');
const prisma = new PrismaClient();
const os = require('os');
const { resolveHostname } = require('./deviceNamer');

let cachedScan = null;
let lastScanTime = 0;
const CACHE_TTL = 10000; // 10 seconds

async function getLocalIp() {
    const interfaces = os.networkInterfaces();
    for (const name of Object.keys(interfaces)) {
        for (const iface of interfaces[name]) {
            if (iface.family === 'IPv4' && !iface.internal) {
                return iface.address;
            }
        }
    }
    return '127.0.0.1';
}

async function getSelfMac() {
    const interfaces = os.networkInterfaces();
    for (const name of Object.keys(interfaces)) {
        for (const iface of interfaces[name]) {
            if (iface.family === 'IPv4' && !iface.internal) {
                return iface.mac;
            }
        }
    }
    return '00:00:00:00:00:00';
}

async function scanNetwork() {
    const now = Date.now();
    if (cachedScan && (now - lastScanTime < CACHE_TTL)) {
        return cachedScan;
    }

    // 1. Perform ARP scan. Might not have perfect coverage, but local-devices works without sudo.
    let devices = [];
    try {
        // By omitting skipIpCheck, the library will actively ping the subnet
        // to forcefully populate the system's ARP cache before reading it!
        devices = await findLocalDevices();
    } catch (error) {
        console.warn('Network scan failed, falling back to empty list:', error.message);
    }

    const selfIp = await getLocalIp();
    const selfMac = await getSelfMac();
    console.log(`Scan completed. Found ${devices.length} devices. Self IP: ${selfIp}`);

    // Clean up format
    const onlineDevicesMap = new Map();
    onlineDevicesMap.set(selfIp, {
        ip: selfIp,
        mac: selfMac,
        name: 'My Device',
        connected: false,
        isSelf: true
    });

    for (const dev of devices) {
        // Skip self (identification by IP is usually sufficient)
        if (dev.ip === selfIp) continue;

        const hostname = await resolveHostname(dev.ip);
        onlineDevicesMap.set(dev.ip, {
            ip: dev.ip,
            mac: dev.mac,
            name: hostname || (dev.name && dev.name !== '?' ? dev.name : `Device (${dev.ip})`),
            connected: false,
            isSelf: false
        });
    }

    const onlineDevices = Array.from(onlineDevicesMap.values());
    const onlineIps = onlineDevices.map(d => d.ip);

    // 2. Cross reference with DB to find Offline devices
    let offlineDevices = [];
    try {
        const allKnownDevices = await prisma.device.findMany({
            where: { isSelf: false }
        });

        for (const known of allKnownDevices) {
            // Ensure we don't show the current self IP or loopback as an offline peer
            if (known.ip === selfIp || known.ip === '127.0.0.1' || known.ip === '::1') continue;

            if (!onlineIps.includes(known.ip)) {
                offlineDevices.push({
                    ip: known.ip,
                    mac: known.mac,
                    name: known.hostname || `Device (${known.ip})`,
                    connected: false,
                    isSelf: false,
                    lastSeen: known.lastSeen
                });
            } else {
                // If known and online, maybe update DB name if it was missing?
                const onlineIndex = onlineDevices.findIndex(d => d.ip === known.ip);
                if (onlineIndex !== -1 && known.hostname) {
                    // Ensure consistent naming from historic connection if available
                    onlineDevices[onlineIndex].name = known.hostname;
                    onlineDevices[onlineIndex].isNew = false;
                }
            }
        }

        // Mark brand new devices
        for (const dev of onlineDevices) {
            if (!dev.isSelf) {
                const isKnown = allKnownDevices.some(d => d.ip === dev.ip);
                dev.isNew = !isKnown;
            }
        }
    } catch (dbError) {
        console.error('Database unreachable during scan, returning online devices only:', dbError.message);
        // Fallback: offlineDevices remains empty, which is better than a 500 error
    }

    cachedScan = { online: onlineDevices, offline: offlineDevices };
    lastScanTime = Date.now();

    return cachedScan;
}

module.exports = { scanNetwork, getLocalIp };
