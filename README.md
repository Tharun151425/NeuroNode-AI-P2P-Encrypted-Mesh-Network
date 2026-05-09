# NeuroNode: AI-Secured Local Mesh Network

> **A secure, offline, local-network communication platform with real-time anomaly detection using Spatio-Temporal Graph Neural Networks.**

NeuroNode is a "Local Discord" — a web-based chat + file transfer system that runs entirely on your local network (WiFi/LAN) with **zero internet dependency**. It features end-to-end encryption (ECDH + AES-256-GCM), group chat rooms, and a novel ML-powered intrusion detection system that monitors network traffic in real-time.

## 🏗️ Architecture

```
┌────────────────────────────────────────────────────────────┐
│  HOST MACHINE (runs the server)                            │
│                                                            │
│  ┌──────────────┐  ┌───────────────┐  ┌──────────────────┐ │
│  │ React Frontend│  │ Node.js API   │  │ Python ML Server │ │
│  │ :5173 (dev)   │  │ :3001 (HTTP)  │  │ :5050 (Flask)    │ │
│  │ or :3001      │  │ :5001 (TCP)   │  │                  │ │
│  │ (production)  │  │               │  │ ST-GNN Model     │ │
│  └──────┬───────┘  └───────┬───────┘  └────────┬─────────┘ │
│         │                  │                    │           │
│         └──────────────────┴────────────────────┘           │
│                    SQLite DB (local)                         │
└───────────────────────────┬────────────────────────────────┘
                            │ WiFi / LAN
    ┌───────────────────────┼───────────────────────┐
    │                       │                       │
┌───┴──────┐         ┌─────┴──────┐          ┌────┴──────┐
│ Laptop 2 │         │ Phone      │          │ Laptop 3  │
│ Browser  │         │ Browser    │          │ Browser   │
│ client   │         │ client     │          │ client    │
└──────────┘         └────────────┘          └───────────┘
```

## ✨ Features

### Communication
- **Direct Messaging** — End-to-end encrypted chat (AES-256-GCM)
- **Group Chat Rooms** — Create rooms, invite members, admin controls
- **File Transfer** — Encrypted + compressed with SHA-256 integrity verification
- **Clipboard Sync** — Share clipboard content across devices

### Security
- **ECDH Key Exchange** — Per-peer ephemeral keys (perfect forward secrecy)
- **ST-GNN Anomaly Detection** — Neural network monitors traffic patterns
- **Quarantine System** — Auto-blocks malicious nodes with appeal workflow
- **Rate Limiting** — Prevents API abuse

### ML Pipeline
- **GraphSAGE + BiLSTM + Multi-Head Attention** — Novel architecture
- **3 Virus Simulators** — Worm, Stealth Exfiltrator, DDoS Flooder
- **Synthetic Training Data** — Automated generation pipeline
- **CUDA Support** — GPU-accelerated training

---

## 🚀 Quick Start

### Prerequisites

| Software | Version | Check |
|----------|---------|-------|
| Node.js | ≥18 | `node --version` |
| Python | ≥3.9 | `python --version` |
| pip | latest | `pip --version` |
| CUDA (optional) | ≥11.8 | `nvidia-smi` |

### 1. Clone & Setup Backend

```bash
cd web
npm install
npx prisma generate
npx prisma db push
```

### 2. Setup ML Pipeline

```bash
cd ml
pip install -r requirements.txt
```

> **Note for CUDA users:** Install PyTorch with CUDA first:
> ```bash
> pip install torch --index-url https://download.pytorch.org/whl/cu118
> ```

### 3. Start the Server

```bash
# Terminal 1: Node.js backend
cd web
npm run dev

# Terminal 2: ML inference server (optional, for AI-based detection)
cd ml
python inference_server.py
```

### 4. Open in Browser

```
http://localhost:3001                    # On the host machine
http://<your-lan-ip>:3001               # On other devices (same network)
```

Find your LAN IP:
- **Windows:** `ipconfig` → look for IPv4 Address
- **Linux/Mac:** `ip addr` or `ifconfig` → look for inet address

### 5. Frontend Development (optional)

```bash
cd web/client
npm install
npm run dev      # Opens on http://localhost:5173 with HMR
```

---

## 🧠 Training the ML Model

### Step 1: Generate Training Data

Start the server, then run the data generator:

```bash
# Terminal 1: Start server
cd web && npm run dev

# Terminal 2: Generate data (runs ~15-20 minutes)
cd ml
python simulators/generate_training_data.py --server-ip 127.0.0.1
```

This creates:
- `ml/data/traffic_log.jsonl` — Raw traffic events
- `ml/data/labels.json` — Ground truth labels

### Step 2: Build Dataset

```bash
cd ml
python dataset_builder.py
```

Output: `ml/data/dataset.pt` — Normalized graph sequences

### Step 3: Train

```bash
cd ml
python train.py --epochs 100 --lr 0.001
```

> **GPU training (~30 min on RTX 3060)**
> **CPU training (~2-4 hours)**

Output: `ml/trained_models/stgnn_best.pt`

### Step 4: Start Inference Server

```bash
cd ml
python inference_server.py
```

The Node.js backend automatically detects the ML server and switches from rule-based to neural network detection.

---

## 🦠 Virus Simulators

### Worm Simulator (The Spreader)
```bash
python ml/simulators/simulate_virus_worm.py --target 127.0.0.1 --duration 30
```
Rapidly sends hundreds of .exe/.bat files.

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

## 📁 Project Structure

```
NPS LAB/
├── web/                          # Main application
│   ├── server/                   # Node.js backend
│   │   ├── index.js              # Express + Socket.IO entry point
│   │   ├── routes/
│   │   │   ├── devices.js        # Device discovery
│   │   │   ├── connection.js     # TCP + chat + clipboard
│   │   │   ├── transfer.js       # File transfer
│   │   │   └── groups.js         # Group chat rooms
│   │   ├── services/
│   │   │   ├── tcpManager.js     # TCP mesh + ECDH + heartbeat + quarantine
│   │   │   ├── cryptoUtils.js    # AES-256-GCM, ECDH, SHA-256, gzip
│   │   │   ├── fileTransfer.js   # Encrypted file streaming
│   │   │   ├── networkScanner.js # ARP device discovery
│   │   │   ├── deviceNamer.js    # DNS reverse lookup
│   │   │   ├── telemetryLogger.js# Traffic logging for ML
│   │   │   └── anomalyBridge.js  # ML server bridge + quarantine
│   │   └── middleware/
│   │       └── rateLimiter.js    # Request rate limiting
│   ├── client/                   # React frontend
│   │   └── src/
│   │       ├── components/       # UI components
│   │       ├── hooks/            # React hooks
│   │       └── services/         # API layer
│   ├── prisma/
│   │   ├── schema.prisma         # Database schema
│   │   └── dev.db                # SQLite database
│   └── package.json
│
├── ml/                           # Machine Learning pipeline
│   ├── model.py                  # ST-GNN architecture
│   ├── train.py                  # Training loop
│   ├── inference_server.py       # Flask API on :5050
│   ├── dataset_builder.py        # Traffic → graph sequences
│   ├── requirements.txt          # Python dependencies
│   ├── utils/
│   │   ├── graph_builder.py      # PyG Data construction
│   │   └── entropy.py            # Shannon entropy calculator
│   ├── simulators/
│   │   ├── simulate_virus_worm.py    # Worm attack
│   │   ├── simulate_virus_stealth.py # Stealth exfiltration
│   │   ├── simulate_virus_ddos.py    # DDoS flood
│   │   └── generate_training_data.py # Data orchestrator
│   ├── data/                     # Generated datasets
│   └── trained_models/           # Saved model checkpoints
│
├── README.md
├── setup_fedora.sh               # Linux setup script
└── setup_windows.bat             # Windows setup script
```

---

## 🔧 Firewall / Network Notes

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

### Linux Firewall (ufw)
```bash
sudo ufw allow 5001/tcp
sudo ufw allow 3001/tcp
```

### Mobile Access
Open `http://<host-laptop-ip>:3001` in your phone's browser. Both devices must be on the **same WiFi network**.

---

## 📄 API Reference

### Devices
| Method | Endpoint | Description |
|--------|----------|-------------|
| GET | `/api/devices` | List online/offline devices |

### Connections
| Method | Endpoint | Description |
|--------|----------|-------------|
| POST | `/api/connect` | Connect to peer (triggers ECDH) |
| POST | `/api/disconnect` | Disconnect from peer |
| GET | `/api/connections` | List active connections |

### Chat
| Method | Endpoint | Description |
|--------|----------|-------------|
| POST | `/api/chat/send` | Send encrypted message |
| POST | `/api/chat/broadcast` | Send to all peers |
| GET | `/api/chat/history/:ip` | Get conversation history |

### Groups
| Method | Endpoint | Description |
|--------|----------|-------------|
| POST | `/api/groups` | Create group |
| GET | `/api/groups` | List my groups |
| POST | `/api/groups/:id/invite` | Invite device |
| POST | `/api/groups/:id/message` | Send group message |
| GET | `/api/groups/:id/messages` | Group message history |

### ML / Anomaly
| Method | Endpoint | Description |
|--------|----------|-------------|
| GET | `/api/anomaly/scores` | Current anomaly scores |
| GET | `/api/anomaly/status` | ML server status |
| POST | `/api/quarantine/appeal` | Appeal quarantine |

---

## 📝 License

Academic project — Network Programming & Security Lab.
