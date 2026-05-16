# NeuroNode: AI-Secured Local Mesh Network

> **A secure, offline, local-network communication platform with real-time anomaly detection using Spatio-Temporal Graph Neural Networks.**

NeuroNode is a "Local Discord" — a web-based chat + file transfer system that runs entirely on your local network (WiFi/LAN) with **zero internet dependency**. It features end-to-end encryption (AES-256-GCM), Discord-like messaging (edit, delete, spoilers, message expiry), group chat rooms, and a novel ML-powered intrusion detection system that monitors network traffic in real-time.

## Architecture

```
+--------------------------------------------------------------+
|  HOST MACHINE (runs the server)                               |
|                                                               |
|  +--------------+  +---------------+  +-----------------+     |
|  | React + Vite |  | Node.js API   |  | Python ML       |     |
|  | :5173 (dev)  |  | :3001 (HTTP)  |  | :5050 (Flask)   |     |
|  | or :3001     |  | Socket.IO     |  |                 |     |
|  | (production) |  | UUID Registry |  | ST-GNN Model    |     |
|  +------+-------+  +-------+-------+  +--------+--------+     |
|         |                  |                    |              |
|         +------------------+--------------------+              |
|                    SQLite DB (Prisma ORM)                      |
+-----------------------------+--------------------------------+
                              | WiFi / LAN
    +-------------------------+-------------------------+
    |                         |                         |
+---+-------+         +------+-----+          +--------+---+
| Laptop 2  |         | Phone      |          | Laptop 3   |
| Browser   |         | Browser    |          | Browser    |
| (UUID-A)  |         | (UUID-B)   |          | (UUID-C)   |
+-----------+         +------------+          +------------+
```

## Features

### Communication (Discord-like)
- **Direct Messaging** — Real-time via Socket.IO
- **Message Editing** — Edit sent messages (shows "edited" indicator)
- **Message Deletion** — Delete your own messages
- **Spoiler Tags** — Mark messages as spoilers (blur until clicked)
- **Message Expiry** — Auto-delete messages after 2h, 12h, 1d, 3d, or 1 week
- **File Transfer** — Drag & drop with preview above text box
- **Clipboard Sync** — Share clipboard content across devices
- **Group Chat Rooms** — Create rooms, invite members

### Identity & Auth
- **UUID-Based Identity** — Each browser tab is a unique peer
- **Password Authentication** — Register with name + password
- **Cross-Device Login** — Same password works from phone/laptop
- **Persistent Profiles** — Avatar color, display name stored in DB

### Security & ML
- **ST-GNN Anomaly Detection** — Spatio-Temporal Graph Neural Network
- **3 Attack Detectors** — Worm propagation, stealth exfiltration, DDoS
- **Quarantine System** — Auto-blocks malicious nodes with appeal
- **Admin Dashboard** — Network analytics, traffic logs, peer activity

### ML Pipeline
- **GraphSAGE + BiLSTM + Multi-Head Attention** — Novel architecture
- **Synthetic Data Generator** — No server needed, generates 3500+ events
- **88K Trainable Parameters** — Lightweight model, trains in < 1 minute
- **AUC-ROC: 0.67** — Detects anomalies with explainable outputs

---

## Quick Start

### Prerequisites

| Software | Version | Check |
|----------|---------|-------|
| Node.js | >=18 | `node --version` |
| Python | >=3.9 | `python --version` |
| pip | latest | `pip --version` |
| CUDA (optional) | >=11.8 | `nvidia-smi` |

### 1. Clone & Setup Backend

```bash
cd web
npm install
npx prisma generate
npx prisma db push
```

### 2. Setup Frontend

```bash
cd web/client
npm install
```

### 3. Setup ML Pipeline

```bash
cd ml
pip install torch torch-geometric scikit-learn tqdm flask
```

> **Note for CUDA users:** Install PyTorch with CUDA first:
> ```bash
> pip install torch --index-url https://download.pytorch.org/whl/cu118
> ```

### 4. Start Everything

```bash
# Terminal 1: Node.js backend (serves API + Socket.IO)
cd web
node server/index.js

# Terminal 2: React frontend (dev mode with HMR)
cd web/client
npm run dev

# Terminal 3 (optional): ML inference server
cd ml
python inference_server.py
```

### 5. Open in Browser

```
http://localhost:5173                     # Dev mode (with HMR)
http://localhost:3001                     # Production (after build)
http://<your-lan-ip>:5173                # Other devices (same WiFi)
```

Find your LAN IP:
- **Windows:** `ipconfig` -> look for IPv4 Address
- **Linux/Mac:** `ip addr` or `ifconfig` -> look for inet address

---

## Training the ML Model

### Step 1: Generate Synthetic Training Data

No server needed! The synthetic generator creates realistic multi-IP traffic:

```bash
cd ml
python generate_synthetic_data.py --duration 600 --nodes 8
```

Output:
- `ml/data/traffic_log.jsonl` — 3,530 events across 8 unique IPs
- `ml/data/labels.json` — Ground truth (worm, exfiltration, DDoS)

### Step 2: Build Graph Dataset

```bash
cd ml
python dataset_builder.py
```

Output: `ml/data/dataset.pt` — 115 graph snapshots, 111 temporal sequences

### Step 3: Train the ST-GNN

```bash
cd ml
python train.py --epochs 50 --patience 15
```

Output:
- Model: `ml/trained_models/stgnn_best.pt`
- History: `ml/trained_models/training_history.json`
- Best F1: ~0.62 | AUC-ROC: ~0.67

### Step 4: Start Inference Server

```bash
cd ml
python inference_server.py
```

The Node.js backend automatically detects the ML server and switches from rule-based to neural network detection.

---

## Virus Simulators

### Worm Simulator (The Spreader)
```bash
python ml/simulators/simulate_virus_worm.py --target 127.0.0.1 --duration 30
```
Rapidly sends hundreds of .exe/.bat files to ALL peers.

### Stealth Exfiltrator (The Data Thief)
```bash
python ml/simulators/simulate_virus_stealth.py --target 127.0.0.1 --duration 60
```
Blends with normal chat, then exfiltrates large encrypted data blobs.

### DDoS Flooder (The Destroyer)
```bash
python ml/simulators/simulate_virus_ddos.py --target 127.0.0.1 --duration 30 --connections 10
```
Opens multiple connections and floods with garbage data.

---

## Project Structure

```
NPS LAB/
├── web/                          # Main application
│   ├── server/                   # Node.js backend
│   │   ├── index.js              # Express + Socket.IO + UUID auth
│   │   ├── routes/
│   │   │   ├── devices.js        # Device discovery
│   │   │   ├── connection.js     # Chat routing
│   │   │   ├── transfer.js       # File transfer
│   │   │   └── groups.js         # Group chat rooms
│   │   ├── services/
│   │   │   ├── tcpManager.js     # TCP mesh + ECDH
│   │   │   ├── cryptoUtils.js    # AES-256-GCM, SHA-256
│   │   │   ├── fileTransfer.js   # Encrypted file streaming
│   │   │   ├── networkScanner.js # ARP device discovery
│   │   │   ├── telemetryLogger.js# Traffic logging for ML
│   │   │   └── anomalyBridge.js  # ML server bridge
│   │   └── middleware/
│   │       └── rateLimiter.js    # Request rate limiting
│   ├── client/                   # React frontend
│   │   └── src/
│   │       ├── components/
│   │       │   ├── Chat/         # ChatWindow, ChatInput, MessageBubble
│   │       │   ├── Admin/        # AdminDashboard (analytics)
│   │       │   ├── NetworkGraph/ # D3.js force-directed graph
│   │       │   ├── Groups/       # GroupList, GroupChat
│   │       │   ├── Onboarding/   # Login/Register flow
│   │       │   ├── Sidebar/      # Peer list
│   │       │   └── common/       # EmptyState, Spinner
│   │       ├── hooks/            # useSocket, useChat, useDevices, etc.
│   │       └── services/api.js   # Axios API layer
│   ├── prisma/
│   │   ├── schema.prisma         # Database schema
│   │   └── dev.db                # SQLite database
│   └── package.json
│
├── ml/                           # Machine Learning pipeline
│   ├── model.py                  # ST-GNN architecture (88K params)
│   ├── train.py                  # Training loop (CUDA + AMP)
│   ├── inference_server.py       # Flask API on :5050
│   ├── dataset_builder.py        # Traffic -> graph sequences
│   ├── generate_synthetic_data.py# Standalone synthetic data gen
│   ├── utils/
│   │   ├── graph_builder.py      # PyG Data construction
│   │   └── entropy.py            # Shannon entropy calculator
│   ├── simulators/
│   │   ├── simulate_virus_worm.py    # Worm attack
│   │   ├── simulate_virus_stealth.py # Stealth exfiltration
│   │   ├── simulate_virus_ddos.py    # DDoS flood
│   │   └── generate_training_data.py # Live data orchestrator
│   ├── data/                     # Generated datasets
│   └── trained_models/           # Saved model checkpoints
│
├── README.md                     # This file
├── setup_fedora.sh               # Linux setup script
└── setup_windows.bat             # Windows setup script
```

---

## API Reference

### Auth
| Method | Endpoint | Description |
|--------|----------|-------------|
| POST | `/api/auth/register` | Register (clientId, name, color, password) |
| POST | `/api/auth/login` | Login (clientId, password) |

### Devices
| Method | Endpoint | Description |
|--------|----------|-------------|
| GET | `/api/devices?clientId=` | List online/offline peers |
| GET | `/api/profile?clientId=` | Get own profile |
| POST | `/api/profile` | Update display name/color |

### Chat
| Method | Endpoint | Description |
|--------|----------|-------------|
| GET | `/api/chat/history/:ip` | Get conversation (with expiry filter) |
| PUT | `/api/chat/message/:id` | Edit a message |
| DELETE | `/api/chat/message/:id` | Soft-delete a message |

### Socket.IO Events
| Event | Direction | Description |
|-------|-----------|-------------|
| `register` | Client->Server | Register UUID identity |
| `chat:send` | Client->Server | Send message (supports spoiler, expiry) |
| `chat:message` | Server->Client | New message received |
| `chat:edited` | Server->Client | Message was edited |
| `chat:deleted` | Server->Client | Message was deleted |
| `device:online` | Server->All | Peer came online |
| `device:offline` | Server->All | Peer went offline |

### Admin
| Method | Endpoint | Description |
|--------|----------|-------------|
| GET | `/api/admin/stats` | Full dashboard stats |
| GET | `/api/admin/traffic?limit=` | Traffic event log |

### ML / Anomaly
| Method | Endpoint | Description |
|--------|----------|-------------|
| GET | `/api/anomaly/scores` | Current anomaly scores |
| GET | `/api/anomaly/status` | ML server status |
| POST | `/api/quarantine/appeal` | Appeal quarantine |

---

## Firewall / Network Notes

### Windows Firewall
If other devices can't connect, allow Node.js through the firewall:
```powershell
# Run as Administrator
netsh advfirewall firewall add rule name="NeuroNode TCP" dir=in action=allow protocol=TCP localport=5001
netsh advfirewall firewall add rule name="NeuroNode HTTP" dir=in action=allow protocol=TCP localport=3001
```

### Linux Firewall (firewalld)
```bash
sudo firewall-cmd --add-port=5001/tcp --permanent
sudo firewall-cmd --add-port=3001/tcp --permanent
sudo firewall-cmd --reload
```

### Mobile Access
Open `http://<host-laptop-ip>:3001` in your phone's browser. Both devices must be on the **same WiFi network**.

---

## Technical Highlights (for Teacher Demo)

1. **UUID Identity System** — Each browser tab gets a crypto-random UUID stored in localStorage. Multiple tabs on the same machine are treated as distinct peers. This solves the IP-collision problem on localhost.

2. **Socket.IO Real-Time Hub** — All chat goes through WebSocket, not HTTP POST. This eliminates race conditions, enables instant delivery, and supports features like typing indicators (future).

3. **Prisma ORM + SQLite** — Zero-config database. Schema supports message editing, soft-delete, spoiler flags, and TTL-based auto-expiry.

4. **ST-GNN Architecture** — 3-layer GraphSAGE (spatial) + 2-layer BiLSTM (temporal) + 4-head attention. Processes sequences of 5 graph snapshots to detect temporal attack patterns.

5. **Synthetic Data Pipeline** — Generates realistic multi-IP traffic with 3 attack types (worm, stealth exfiltration, DDoS) mixed into normal traffic. Produces 3,530 events across 8 distinct IPs.

6. **Admin Dashboard** — Real-time analytics: hourly message distribution, per-peer activity, message type breakdown, traffic event log with anomaly flags.

---

## License

Academic project — Network Programming & Security Lab.
