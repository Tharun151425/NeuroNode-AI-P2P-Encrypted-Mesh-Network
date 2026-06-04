const express = require('express');
const router = express.Router();
const { PrismaClient } = require('@prisma/client');
const prisma = new PrismaClient();

// Get network communication edges
router.get('/edges', async (req, res) => {
    try {
        // Find recent traffic events to form edges
        const events = await prisma.trafficEvent.groupBy({
            by: ['sourceIp', 'destIp'],
            _count: { sourceIp: true },
            where: {
                timestamp: { gte: new Date(Date.now() - 3600000) } // Last hour
            }
        });
        
        const edges = events.map(e => ({
            source: e.sourceIp,
            target: e.destIp,
            weight: e._count.sourceIp,
            type: 'communication'
        }));
        
        // Add hub edges from server to all online nodes
        const devices = await prisma.device.findMany({ where: { isSelf: false, lastSeen: { gte: new Date(Date.now() - 300000) } } });
        const serverDevice = await prisma.device.findFirst({ where: { isSelf: true } });
        
        if (serverDevice) {
            devices.forEach(d => {
                edges.push({ source: serverDevice.ip, target: d.ip, weight: 1, type: 'hub' });
            });
        }
        
        res.json(edges);
    } catch (err) {
        console.error('Edges error:', err);
        res.status(500).json({ error: err.message });
    }
});

router.get('/blast-radius/:ip', async (req, res) => {
    try {
        const { ip } = req.params;
        const events = await prisma.trafficEvent.findMany({
            where: { 
                OR: [{ sourceIp: ip }, { destIp: ip }],
                timestamp: { gte: new Date(Date.now() - 3600000) }
            }
        });
        const ips = new Set();
        events.forEach(e => {
            if (e.sourceIp !== ip) ips.add(e.sourceIp);
            if (e.destIp !== ip && e.destIp) ips.add(e.destIp);
        });
        res.json({ atRiskIps: Array.from(ips) });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

module.exports = router;
