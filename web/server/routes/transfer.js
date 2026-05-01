const express = require('express');
const router = express.Router();
const multer = require('multer');
const path = require('path');
const fileTransfer = require('../services/fileTransfer');
const { PrismaClient } = require('@prisma/client');
const prisma = new PrismaClient();

const MAX_FILE_SIZE = parseInt(process.env.MAX_FILE_SIZE || 1073741824, 10);
const MAX_FILE_COUNT = 20;

const storage = multer.diskStorage({
    destination: (req, file, cb) => {
        cb(null, fileTransfer.uploadsDir);
    },
    filename: (req, file, cb) => {
        const uniqueSuffix = Date.now() + '-' + Math.round(Math.random() * 1E9);
        cb(null, file.fieldname + '-' + uniqueSuffix + path.extname(file.originalname));
    }
});
const upload = multer({ 
    storage, 
    limits: { fileSize: MAX_FILE_SIZE } 
});

// Single file upload
router.post('/send', upload.single('file'), async (req, res) => {
    const { targetIp } = req.body;
    const file = req.file;

    if (!targetIp || !file) {
        return res.status(400).json({ error: 'targetIp and file are required' });
    }

    try {
        const record = await fileTransfer.sendFile(targetIp, file);
        res.json({ success: true, fileId: record.id });
    } catch (error) {
        console.error('File transfer send error:', error);
        res.status(500).json({ error: error.message });
    }
});

// Multi-file upload
router.post('/send-multiple', upload.array('files', MAX_FILE_COUNT), async (req, res) => {
    const { targetIp } = req.body;
    const files = req.files;

    if (!targetIp || !files || files.length === 0) {
        return res.status(400).json({ error: 'targetIp and at least one file are required' });
    }

    try {
        const records = await fileTransfer.sendMultipleFiles(targetIp, files);
        res.json({ 
            success: true, 
            count: records.length,
            fileIds: records.map(r => r.id)
        });
    } catch (error) {
        console.error('Multi-file transfer error:', error);
        res.status(500).json({ error: error.message });
    }
});

// ─── Active transfers ────────────────────────────────────────────────────────
router.get('/active', (req, res) => {
    const transfers = fileTransfer.getActiveTransfers();
    res.json(transfers);
});

// ─── Retry failed transfer ──────────────────────────────────────────────────
router.post('/retry/:id', async (req, res) => {
    try {
        const record = await fileTransfer.retryTransfer(req.params.id);
        res.json({ 
            success: true, 
            message: `Transfer ${record.id} marked for retry. Re-send the file to complete.`,
            transfer: record
        });
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
});

// Received files
router.get('/received', async (req, res) => {
    try {
        const files = await prisma.fileTransfer.findMany({
            where: { status: 'complete' },
            include: { fromDevice: true, toDevice: true },
            orderBy: { timestamp: 'desc' }
        });
        res.json(files);
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
});

// Download file
router.get('/download/:id', async (req, res) => {
    try {
        const record = await prisma.fileTransfer.findUnique({
            where: { id: req.params.id }
        });
        
        if (!record || !record.filePath) {
            return res.status(404).json({ error: 'File not found on disk' });
        }

        res.download(record.filePath, record.originalName);
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
});

module.exports = router;
