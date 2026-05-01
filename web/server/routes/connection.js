const express = require('express');
const router = express.Router();
const tcpManager = require('../services/tcpManager');

router.post('/connect', async (req, res) => {
    const { ip } = req.body;
    if (!ip) {
        return res.status(400).json({ error: 'IP is required' });
    }
    
    try {
        const socket = await tcpManager.connectTo(ip);
        res.json({ success: true, peerIp: ip });
    } catch (error) {
        console.error(`Failed to connect to ${ip}:`, error);
        res.status(500).json({ error: `Connection failed: ${error.message}` });
    }
});

router.post('/disconnect', (req, res) => {
    const { ip } = req.body;
    if (!ip) return res.status(400).json({ error: 'IP is required' });
    
    tcpManager.disconnect(ip);
    res.json({ success: true });
});

router.get('/connections', (req, res) => {
    res.json(tcpManager.getConnections());
});

router.post('/chat/send', async (req, res) => {
    const { ip, text } = req.body;
    if (!ip || !text) return res.status(400).json({ error: 'IP and text are required' });

    try {
        await tcpManager.sendChat(ip, text, 'chat');
        res.json({ success: true });
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
});

router.post('/clipboard/send', async (req, res) => {
    const { ip, text } = req.body;
    if (!ip || !text) return res.status(400).json({ error: 'IP and text are required' });

    try {
        await tcpManager.sendChat(ip, text, 'clipboard');
        res.json({ success: true });
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
});

// ─── BROADCAST ───────────────────────────────────────────────────────────────
router.post('/chat/broadcast', async (req, res) => {
    const { text } = req.body;
    if (!text) return res.status(400).json({ error: 'text is required' });

    try {
        const result = await tcpManager.broadcastChat(text, 'chat');
        res.json({ success: true, ...result });
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
});

router.get('/chat/history/:ip', async (req, res) => {
    const { ip } = req.params;
    try {
        const history = await tcpManager.getChatHistory(ip);
        res.json(history);
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
});

module.exports = router;
