const crypto = require('crypto');
const zlib = require('zlib');
const path = require('path');

// ─── ECDH KEY EXCHANGE ───────────────────────────────────────────────────────

const CURVE = 'secp256k1';

function generateKeyPair() {
    const ecdh = crypto.createECDH(CURVE);
    ecdh.generateKeys();
    return ecdh;
}

function deriveSharedKey(ecdh, peerPublicKeyHex) {
    const peerPublicKey = Buffer.from(peerPublicKeyHex, 'hex');
    const rawSecret = ecdh.computeSecret(peerPublicKey);
    return crypto.createHash('sha256').update(rawSecret).digest();
}

// ─── ENCRYPTION (AES-256-GCM) ────────────────────────────────────────────────

const ALGORITHM = 'aes-256-gcm';
const IV_LENGTH = 12;
const TAG_LENGTH = 16;

function encryptChunk(buffer, key) {
    const iv = crypto.randomBytes(IV_LENGTH);
    const cipher = crypto.createCipheriv(ALGORITHM, key, iv, { authTagLength: TAG_LENGTH });

    const encrypted = Buffer.concat([cipher.update(buffer), cipher.final()]);
    const tag = cipher.getAuthTag();

    return {
        data: encrypted.toString('base64'),
        iv: iv.toString('hex'),
        tag: tag.toString('hex')
    };
}

function decryptChunk(encryptedData, ivHex, tagHex, key) {
    const iv = Buffer.from(ivHex, 'hex');
    const tag = Buffer.from(tagHex, 'hex');
    const encrypted = Buffer.from(encryptedData, 'base64');

    const decipher = crypto.createDecipheriv(ALGORITHM, key, iv, { authTagLength: TAG_LENGTH });
    decipher.setAuthTag(tag);

    return Buffer.concat([decipher.update(encrypted), decipher.final()]);
}

// ─── TEXT ENCRYPTION (for chat/clipboard) ────────────────────────────────────

/**
 * Encrypt a plaintext string using the peer's ECDH-derived key.
 * Returns { data, iv, tag } — same format as file chunks.
 */
function encryptText(text, key) {
    return encryptChunk(Buffer.from(text, 'utf8'), key);
}

/**
 * Decrypt an encrypted text payload back to a string.
 */
function decryptText(encryptedData, ivHex, tagHex, key) {
    return decryptChunk(encryptedData, ivHex, tagHex, key).toString('utf8');
}

// ─── SHA-256 FILE INTEGRITY ──────────────────────────────────────────────────

/**
 * Create an incremental SHA-256 hash object.
 * Call .update(chunk) for each chunk, then .digest('hex') at the end.
 */
function createFileHash() {
    return crypto.createHash('sha256');
}

/**
 * Compute SHA-256 hash of a complete file (for verification on receive).
 */
function hashFile(filePath) {
    const fs = require('fs');
    return new Promise((resolve, reject) => {
        const hash = crypto.createHash('sha256');
        const stream = fs.createReadStream(filePath);
        stream.on('data', (chunk) => hash.update(chunk));
        stream.on('end', () => resolve(hash.digest('hex')));
        stream.on('error', reject);
    });
}

// ─── COMPRESSION (GZIP) ──────────────────────────────────────────────────────

const SKIP_COMPRESSION_EXTS = new Set([
    '.jpg', '.jpeg', '.png', '.gif', '.webp', '.bmp', '.ico', '.svg',
    '.mp4', '.mkv', '.avi', '.mov', '.wmv', '.flv', '.webm',
    '.mp3', '.aac', '.flac', '.ogg', '.wma', '.m4a', '.opus',
    '.zip', '.gz', '.bz2', '.xz', '.7z', '.rar', '.tar.gz', '.tgz', '.zst',
    '.pdf', '.docx', '.xlsx', '.pptx',
    '.exe', '.dll', '.so', '.deb', '.rpm', '.apk', '.dmg', '.iso'
]);

function shouldCompress(filename) {
    const ext = path.extname(filename).toLowerCase();
    return !SKIP_COMPRESSION_EXTS.has(ext);
}

function compressBuffer(buffer) {
    return zlib.gzipSync(buffer);
}

function decompressBuffer(buffer) {
    return zlib.gunzipSync(buffer);
}

module.exports = {
    generateKeyPair,
    deriveSharedKey,
    encryptChunk,
    decryptChunk,
    encryptText,
    decryptText,
    createFileHash,
    hashFile,
    shouldCompress,
    compressBuffer,
    decompressBuffer
};
