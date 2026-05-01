const express = require('express');
const router = express.Router();
const { scanNetwork } = require('../services/networkScanner');

router.get('/', async (req, res) => {
    try {
        const payload = await scanNetwork();
        // Since active connections are managed in tcpManager, 
        // we map the `connected` status here if tcpManager is provided.
        // We will inject connected state dynamically in tcpManager if necessary,
        // but for now we return the payload directly and let the user fetch connections state via another endpoint or emit via websocket.
        res.json(payload);
    } catch (error) {
        console.error('Error fetching devices:', error);
        res.status(500).json({ error: 'Failed to scan network' });
    }
});

module.exports = router;
