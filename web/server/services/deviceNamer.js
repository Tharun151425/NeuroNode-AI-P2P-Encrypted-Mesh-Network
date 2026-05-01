const dns = require('dns').promises;
const os = require('os');

// In-memory cache to prevent blocking lookups for the same IP
const dnsCache = new Map();

// DNS timeout — on hotspot networks without PTR records, dns.reverse() hangs
// for the full OS timeout (~5s). This caps it at 500ms.
const DNS_TIMEOUT_MS = 500;

function withTimeout(promise, ms) {
    return Promise.race([
        promise,
        new Promise((_, reject) => setTimeout(() => reject(new Error('DNS timeout')), ms))
    ]);
}

async function resolveHostname(ip) {
    // Check if it's the local machine
    const interfaces = os.networkInterfaces();
    for (const name of Object.keys(interfaces)) {
        for (const iface of interfaces[name]) {
            if (iface.address === ip) {
                return `${os.hostname()}`;
            }
        }
    }

    if (ip === '127.0.0.1') {
        return `${os.hostname()} (My Device)`;
    }

    if (dnsCache.has(ip)) {
        return dnsCache.get(ip);
    }

    try {
        const hostnames = await withTimeout(dns.reverse(ip), DNS_TIMEOUT_MS);
        if (hostnames && hostnames.length > 0) {
            const hostname = hostnames[0].split('.')[0]; // basic cleanup
            dnsCache.set(ip, hostname);
            return hostname;
        }
    } catch (err) {
        // ENOTFOUND or timeout — both are expected on LAN/hotspot networks.
    }

    // Cache the miss so we never retry this IP
    dnsCache.set(ip, null);
    return null;
}

module.exports = { resolveHostname };
