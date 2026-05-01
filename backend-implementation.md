# NeuroNode Web Application — Backend Implementation

Convert the existing Python/CustomTkinter P2P file-transfer desktop app into a **React (frontend) + Node.js/Express (backend)** web application. This document covers the **backend** — all phases are implemented and tested.

---

## Status: ✅ COMPLETE

All backend phases have been implemented, tested, and verified via loopback (`127.0.0.1`).

---

## Existing Codebase (Reference Only)

| File | Purpose |
|---|---|
| `server.py` | TCP host — listens on port 5001, receives/sends files via `customtkinter` GUI |
| `client.py` | TCP client — connects to host IP, receives/sends files via `customtkinter` GUI |
| `p2p_app.py` | Unified P2P app — UDP broadcast discovery, TCP chat + file transfer, LSTM anomaly mock |
| `p2p2.py` | Enhanced P2P — Fernet encryption, mDNS-style peer discovery, chat + clipboard sync |
| `lab_test.py` | Network topology visualizer using NetworkX + Docker |

> [!NOTE]
> The Python files are **reference only** — they are not modified or run alongside the web app. Port `5001` (TCP) is reused.

---

## Architecture

```
┌──────────────────────────────────────────────────────────┐
│              Node.js Process (server/index.js)           │
│                                                          │
│  ┌─────────────┐    ┌──────────────────────────────┐     │
│  │ TCP Server  │    │   TCP Client Pool            │     │
│  │ (port 5001) │    │   (connects to multiple      │     │
│  │             │    │    peers simultaneously)      │     │
│  └──────┬──────┘    └──────────┬───────────────────┘     │
│         │                      │                         │
│         └──── Shared ──────────┘                         │
│          connections Map<ip, socket>                      │
│          + ECDH per-peer encryption                      │
│          + Heartbeat keepalive                           │
│          + Auto-reconnect                                │
│                                                          │
│  ┌────────────────────────────────────────────────────┐  │
│  │  Express + Socket.IO + Prisma + Rate Limiter       │  │
│  │  (REST API on :3001, real-time events via WS)      │  │
│  └────────────────────────────────────────────────────┘  │
└──────────────────────────────────────────────────────────┘
```

---

## Project Structure

```
web/
├── package.json
├── .env                              # DATABASE_URL, ports (gitignored)
├── .example.env                      # Template for new users
├── prisma/
│   └── schema.prisma                 # Device, Message, FileTransfer models
├── server/
│   ├── index.js                      # Express + Socket.IO + TCP entry point
│   ├── routes/
│   │   ├── devices.js                # GET /api/devices
│   │   ├── connection.js             # connect, disconnect, chat, clipboard, broadcast
│   │   └── transfer.js               # send, send-multiple, active, retry, received, download
│   ├── services/
│   │   ├── networkScanner.js         # ARP-based device discovery
│   │   ├── deviceNamer.js            # DNS reverse lookup with 500ms timeout + cache
│   │   ├── tcpManager.js             # TCP pool + ECDH handshake + heartbeat + auto-reconnect
│   │   ├── fileTransfer.js           # Encrypted/compressed file streaming + SHA-256 integrity
│   │   └── cryptoUtils.js            # AES-256-GCM, ECDH, gzip, SHA-256 utilities
│   ├── middleware/
│   │   └── rateLimiter.js            # In-memory rate limiter (zero deps)
│   └── uploads/                      # Received files (gitignored)
```

---

## Database Schema (Prisma + Supabase PostgreSQL)

```prisma
model Device {
  id            String    @id @default(uuid())
  ip            String    @unique
  mac           String?
  hostname      String?
  isSelf        Boolean   @default(false)
  lastSeen      DateTime  @default(now())
  firstSeen     DateTime  @default(now())
  sentMessages  Message[]        @relation("MessageFrom")
  recvMessages  Message[]        @relation("MessageTo")
  sentFiles     FileTransfer[]   @relation("FileFrom")
  recvFiles     FileTransfer[]   @relation("FileTo")
}

model Message {
  id             String    @id @default(uuid())
  fromDeviceId   String
  toDeviceId     String
  fromDevice     Device    @relation("MessageFrom", ...)
  toDevice       Device    @relation("MessageTo", ...)
  type           String    // "chat" | "clipboard"
  text           String
  timestamp      DateTime  @default(now())
}

model FileTransfer {
  id             String    @id @default(uuid())
  fromDeviceId   String
  toDeviceId     String
  fromDevice     Device    @relation("FileFrom", ...)
  toDevice       Device    @relation("FileTo", ...)
  filename       String
  originalName   String
  size           Int
  status         String    // "transferring" | "complete" | "failed" | "corrupt"
  filePath       String?
  timestamp      DateTime  @default(now())
}
```

---

## Implemented Features

### Phase 1 — Network Discovery (`networkScanner.js`)
- ARP-based scan via `local-devices` (no sudo required)
- 10-second result caching
- Cross-references DB for Online/Offline grouping
- Always includes "My Device" entry

### Phase 2 — Device Name Resolution (`deviceNamer.js`)
- DNS reverse lookup with **500ms timeout** (prevents 5s hangs on hotspots)
- Per-IP DNS cache (misses cached as `null` to avoid retries)
- Falls back to DB hostname → raw IP

### Phase 3 — TCP Connection Pool (`tcpManager.js`)
- Native `net` module for raw TCP sockets
- Multi-peer connection pool (`Map<ip, Socket>`)
- IPv6 loopback normalization (`::1` → `127.0.0.1`)
- Session-level caching for `getSelfDevice()` and `getOrUpsertPeer()`
- `Promise.all()` parallel DB lookups (halves latency)

### Phase 4 — Encrypted Communication
#### ECDH Key Exchange
- `secp256k1` curve (same as Bitcoin)
- Ephemeral keypair generated per connection
- Shared secret derived via Diffie-Hellman
- Key exists only in RAM — **perfect forward secrecy**
- Messages queued during handshake, flushed after

#### AES-256-GCM Encryption
- Per-chunk encryption with random 12-byte IV
- Authentication tag prevents tampering
- Applied to **both** chat messages and file chunks

#### Gzip Compression
- Smart extension-based skip list (jpg, mp4, zip, etc.)
- Text files compressed ~70-90%
- Already-compressed formats pass through unchanged

#### SHA-256 File Integrity
- Sender hashes original file before transfer
- Receiver incrementally hashes decrypted chunks
- Hash compared on `file_end` — mismatches marked as `corrupt`

### Phase 5 — Reliability & Operations
#### Heartbeat / Keepalive
- 10-second ping/pong interval
- 5-second response timeout
- Dead connections automatically cleaned up

#### Auto-Reconnect
- 3 attempts with 5-second delay between retries
- Skips manually disconnected peers
- Emits `reconnect:failed` after max attempts

#### Multi-File Upload
- `POST /api/transfer/send-multiple` (up to 20 files per batch)
- Sequential processing with per-file DB records

#### Broadcast Messaging
- `POST /api/chat/broadcast` sends to all connected peers
- Returns success/failure status per peer

#### Rate Limiting
- 100 requests/minute general API limit
- 20 requests/minute for file uploads
- Zero dependencies — in-memory implementation
- Standard `X-RateLimit-*` headers

---

## API Reference

### Device Discovery
| Method | Endpoint | Description |
|---|---|---|
| GET | `/api/devices` | List online/offline devices |

### Connection Management
| Method | Endpoint | Description |
|---|---|---|
| POST | `/api/connect` | Initiate TCP + ECDH handshake |
| POST | `/api/disconnect` | Tear down connection |
| GET | `/api/connections` | List active connections |

### Chat & Clipboard
| Method | Endpoint | Description |
|---|---|---|
| POST | `/api/chat/send` | Send encrypted chat message |
| POST | `/api/clipboard/send` | Send encrypted clipboard content |
| POST | `/api/chat/broadcast` | Send to all connected peers |
| GET | `/api/chat/history/:ip` | Get conversation history |

### File Transfer
| Method | Endpoint | Description |
|---|---|---|
| POST | `/api/transfer/send` | Send single file (encrypted + compressed) |
| POST | `/api/transfer/send-multiple` | Send up to 20 files |
| GET | `/api/transfer/active` | List in-progress transfers |
| POST | `/api/transfer/retry/:id` | Retry a failed transfer |
| GET | `/api/transfer/received` | List completed received files |
| GET | `/api/transfer/download/:id` | Download a received file |

---

## Socket.IO Events (Backend → Frontend)

| Event | Data | Description |
|---|---|---|
| `connection:status` | `{ ip, connected }` | Peer connected/disconnected |
| `encryption:ready` | `{ ip }` | ECDH handshake complete |
| `chat:message` | `{ from, text, timestamp, type }` | Incoming chat/clipboard |
| `transfer:progress` | `{ fileId, percent }` | File transfer progress |
| `transfer:complete` | `{ id, direction, filename, size, integrityOk, hash }` | Transfer finished |
| `reconnect:failed` | `{ ip, attempts }` | Auto-reconnect gave up |

---

## NPM Dependencies

```json
{
  "dependencies": {
    "@prisma/client": "^6.x",
    "cors": "^2.x",
    "dotenv": "^17.x",
    "express": "^5.x",
    "local-devices": "^4.x",
    "multer": "^2.x",
    "socket.io": "^4.x"
  },
  "devDependencies": {
    "nodemon": "^3.x",
    "prisma": "^6.x"
  }
}
```

> [!NOTE]
> Zero crypto dependencies — all encryption (AES-256-GCM, ECDH, SHA-256) and compression (gzip) use Node.js built-in `crypto` and `zlib` modules.

---

## Quick Start

```bash
cd web
cp .example.env .env        # Edit with your Supabase credentials
npm install
npx prisma db push          # Sync schema to database
npm run dev                 # Start with nodemon
```

## Verification (Tested ✅)

```bash
# Connect (triggers ECDH handshake)
curl -X POST http://localhost:3001/api/connect \
  -H "Content-Type: application/json" \
  -d '{"ip":"127.0.0.1"}'

# Encrypted chat
curl -X POST http://localhost:3001/api/chat/send \
  -H "Content-Type: application/json" \
  -d '{"ip":"127.0.0.1", "text":"Encrypted message!"}'

# Encrypted + compressed file transfer with SHA-256 verification
curl -X POST http://localhost:3001/api/transfer/send \
  -F "file=@sample.txt" -F "targetIp=127.0.0.1"

# Multi-file transfer
curl -X POST http://localhost:3001/api/transfer/send-multiple \
  -F "files=@file1.txt" -F "files=@file2.txt" -F "targetIp=127.0.0.1"
```
