const fs = require('fs');
const path = require('path');
const { PrismaClient } = require('@prisma/client');
const prisma = new PrismaClient();
const tcpManager = require('./tcpManager');
const { encryptChunk, decryptChunk, shouldCompress, compressBuffer, decompressBuffer, createFileHash, hashFile } = require('./cryptoUtils');

// Make sure uploads directory exists
const uploadsDir = path.join(__dirname, '..', 'uploads');
if (!fs.existsSync(uploadsDir)) {
    fs.mkdirSync(uploadsDir, { recursive: true });
}

// Active transfers (both incoming and outgoing)
const incomingTransfers = new Map();
const activeTransfers = new Map();  // Map<transferId, { direction, filename, progress, size, peerIp, startTime }>

/**
 * Send a single file to a peer.
 * Pipeline: read → hash → compress → encrypt → send
 */
async function sendFile(ip, fileObj) {
    const socket = tcpManager.getSocket(ip);
    if (!socket) throw new Error('Peer not connected');

    const peerKey = tcpManager.getPeerKey(ip);
    if (!peerKey) throw new Error('Encryption not established — handshake incomplete');

    const [peer, selfDevice] = await Promise.all([
        tcpManager.getOrUpsertPeer(ip),
        tcpManager.getSelfDevice()
    ]);

    const compressed = shouldCompress(fileObj.originalname);

    // Compute SHA-256 hash of the original file for integrity verification
    const fileHash = await hashFile(fileObj.path);

    const fileRecord = await prisma.fileTransfer.create({
        data: {
            fromDeviceId: selfDevice.id,
            toDeviceId: peer.id,
            filename: fileObj.filename,
            originalName: fileObj.originalname,
            size: fileObj.size,
            status: 'transferring'
        }
    });

    // Track this as an active transfer
    activeTransfers.set(fileRecord.id, {
        direction: 'sending',
        filename: fileObj.originalname,
        progress: 0,
        size: fileObj.size,
        peerIp: ip,
        startTime: Date.now()
    });

    // file_start includes hash for receiver verification
    const startMsg = JSON.stringify({
        type: 'file_start',
        filename: fileObj.originalname,
        size: fileObj.size,
        id: fileRecord.id,
        compressed,
        encrypted: true,
        hash: fileHash
    }) + '\n';
    socket.write(startMsg);

    const readStream = fs.createReadStream(fileObj.path);
    let bytesSent = 0;

    readStream.on('data', (chunk) => {
        let processed = compressed ? compressBuffer(chunk) : chunk;
        const { data, iv, tag } = encryptChunk(processed, peerKey);

        const chunkMsg = JSON.stringify({
            type: 'file_chunk',
            id: fileRecord.id,
            data, iv, tag
        }) + '\n';
        socket.write(chunkMsg);

        bytesSent += chunk.length;
        const active = activeTransfers.get(fileRecord.id);
        if (active) {
            active.progress = Math.round((bytesSent / fileObj.size) * 100);
            tcpManager.tcpEvents.emit('transfer:progress', {
                id: fileRecord.id,
                progress: active.progress,
                status: 'transferring',
                transferred: bytesSent,
                total: fileObj.size
            });
        }
    });

    readStream.on('end', async () => {
        const endMsg = JSON.stringify({
            type: 'file_end',
            id: fileRecord.id
        }) + '\n';
        socket.write(endMsg);
        
        await prisma.fileTransfer.update({
            where: { id: fileRecord.id },
            data: { status: 'complete' }
        });
        
        activeTransfers.delete(fileRecord.id);
        
        tcpManager.tcpEvents.emit('transfer:complete', {
            id: fileRecord.id,
            direction: 'sent',
            filename: fileObj.originalname,
            size: fileObj.size
        });

        fs.unlink(fileObj.path, (err) => {
            if (err) console.error('Failed to clean up temp file:', err);
        });
    });

    readStream.on('error', async (err) => {
        await prisma.fileTransfer.update({
            where: { id: fileRecord.id },
            data: { status: 'failed' }
        });
        activeTransfers.delete(fileRecord.id);
        console.error('File stream read error:', err);

        fs.unlink(fileObj.path, (cleanupErr) => {
            if (cleanupErr) console.error('Failed to clean up temp file after error:', cleanupErr);
        });
    });

    return fileRecord;
}

async function sendMultipleFiles(ip, files) {
    const results = [];
    for (const fileObj of files) {
        const record = await sendFile(ip, fileObj);
        results.push(record);
    }
    return results;
}

/**
 * Get all currently active transfers (sending + receiving).
 */
function getActiveTransfers() {
    const transfers = [];

    // Outgoing
    for (const [id, t] of activeTransfers) {
        transfers.push({ id, ...t });
    }

    // Incoming
    for (const [id, t] of incomingTransfers) {
        transfers.push({
            id,
            direction: 'receiving',
            filename: t.originalName,
            progress: t.total > 0 ? Math.round((t.received / t.total) * 100) : 0,
            size: t.total,
            peerIp: t.peerIp
        });
    }

    return transfers;
}

/**
 * Retry a failed/incomplete transfer by ID.
 * Returns the file record if found, or null.
 */
async function retryTransfer(transferId) {
    const record = await prisma.fileTransfer.findUnique({
        where: { id: transferId },
        include: { fromDevice: true, toDevice: true }
    });

    if (!record) throw new Error('Transfer not found');
    if (record.status === 'complete') throw new Error('Transfer already complete');

    // Mark as failed so it can be re-initiated
    await prisma.fileTransfer.update({
        where: { id: transferId },
        data: { status: 'failed' }
    });

    return record;
}

// ─── INCOMING FILE HANDLER ───────────────────────────────────────────────────
// Pipeline: decrypt → decompress → write to disk → verify SHA-256

tcpManager.tcpEvents.on('file:message', ({ peerIp, msg }) => {
    if (msg.type === 'file_start') {
        const filePath = path.join(uploadsDir, Date.now() + '_' + msg.filename);
        const writeStream = fs.createWriteStream(filePath);

        // Register synchronously
        const transferObj = {
            writeStream,
            filePath,
            received: 0,
            total: msg.size,
            dbPromise: null,
            originalName: msg.filename,
            peerIp,
            compressed: msg.compressed || false,
            encrypted: msg.encrypted || false,
            expectedHash: msg.hash || null,
            hashStream: createFileHash() // Incremental SHA-256
        };
        incomingTransfers.set(msg.id, transferObj);

        // DB in background
        transferObj.dbPromise = Promise.all([
            tcpManager.getSelfDevice(),
            tcpManager.getOrUpsertPeer(peerIp)
        ]).then(([selfDevice, peer]) => {
            return prisma.fileTransfer.create({
                data: {
                    fromDeviceId: peer.id,
                    toDeviceId: selfDevice.id,
                    filename: path.basename(filePath),
                    originalName: msg.filename,
                    size: msg.size,
                    status: 'transferring',
                    filePath: filePath
                }
            });
        });

    } else if (msg.type === 'file_chunk') {
        const transfer = incomingTransfers.get(msg.id);
        if (transfer) {
            try {
                const peerKey = tcpManager.getPeerKey(transfer.peerIp);
                let buf;

                if (transfer.encrypted && msg.iv && msg.tag && peerKey) {
                    buf = decryptChunk(msg.data, msg.iv, msg.tag, peerKey);
                } else {
                    buf = Buffer.from(msg.data, 'base64');
                }

                if (transfer.compressed) {
                    buf = decompressBuffer(buf);
                }

                transfer.writeStream.write(buf);
                transfer.received += buf.length;

                // Update incremental hash with the decrypted, decompressed data
                transfer.hashStream.update(buf);

                if (transfer.dbPromise) {
                    transfer.dbPromise.then(fileRecord => {
                        tcpManager.tcpEvents.emit('transfer:progress', {
                            id: fileRecord.id,
                            progress: Math.round((transfer.received / transfer.total) * 100),
                            status: 'transferring',
                            transferred: transfer.received,
                            total: transfer.total
                        });
                    }).catch(() => {});
                }
            } catch (err) {
                console.error(`Decryption/decompression error for chunk:`, err.message);
            }
        }
    } else if (msg.type === 'file_end') {
        const transfer = incomingTransfers.get(msg.id);
        if (transfer) {
            transfer.writeStream.end();

            // Verify SHA-256 integrity
            const receivedHash = transfer.hashStream.digest('hex');
            let integrityOk = true;
            if (transfer.expectedHash) {
                if (receivedHash === transfer.expectedHash) {
                    console.log(`✅ File integrity verified: ${transfer.originalName} (SHA-256 match)`);
                } else {
                    console.error(`❌ INTEGRITY FAILURE: ${transfer.originalName}`);
                    console.error(`   Expected: ${transfer.expectedHash}`);
                    console.error(`   Received: ${receivedHash}`);
                    integrityOk = false;
                }
            }

            console.log(`✅ File received & decrypted: ${transfer.originalName} (${transfer.received} bytes)`);

            if (transfer.dbPromise) {
                transfer.dbPromise.then(fileRecord => {
                    return prisma.fileTransfer.update({
                        where: { id: fileRecord.id },
                        data: { status: integrityOk ? 'complete' : 'corrupt' }
                    }).then(() => {
                        tcpManager.tcpEvents.emit('transfer:complete', {
                            id: fileRecord.id,
                            direction: 'received',
                            filename: transfer.originalName,
                            size: transfer.total,
                            integrityOk,
                            hash: receivedHash
                        });
                    });
                }).catch(err => console.error('Failed to complete file record:', err));
            }

            incomingTransfers.delete(msg.id);
        }
    }
});

module.exports = {
    sendFile,
    sendMultipleFiles,
    getActiveTransfers,
    retryTransfer,
    incomingTransfers,
    uploadsDir
};
