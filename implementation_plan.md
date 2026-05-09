# NeuroNode: AI-Secured Local Mesh Network with ST-GNN Anomaly Detection

## Problem Statement

Build a **local-network-only** (no internet required) secure communication platform — a "Local Discord" — with integrated **Spatio-Temporal Graph Neural Network** anomaly detection. The system must detect and quarantine malicious network behaviour in real-time, be cross-platform (Windows + Fedora/Linux), and be complex enough for academic publication.

---

## Current State Assessment

### ✅ What Already Works
| Component | Status | Details |
|---|---|---|
| **Node.js Backend** | ✅ Complete | Express + Socket.IO + TCP server on port 5001 |
| **ECDH Key Exchange** | ✅ Complete | secp256k1 curve, per-peer ephemeral keys |
| **AES-256-GCM Encryption** | ✅ Complete | All chat + file chunks encrypted |
| **Gzip Compression** | ✅ Complete | Smart extension-based skipping |
| **SHA-256 Integrity** | ✅ Complete | Per-file hash verification |
| **Heartbeat/Keepalive** | ✅ Complete | 10s ping/pong, auto-cleanup |
| **Auto-Reconnect** | ✅ Complete | 3 attempts, 5s delay |
| **ARP Network Scanner** | ✅ Complete | `local-devices` package, 10s cache |
| **Prisma + SQLite DB** | ✅ Complete | Device, Message, FileTransfer models |
| **React Frontend** | ✅ Scaffolded | Components exist but need wiring |
| **Rate Limiting** | ✅ Complete | 100/min API, 20/min uploads |

### ❌ What's Missing (Our Task)
| Component | Status | Priority |
|---|---|---|
| **Groups/Channels** | ❌ Not started | P1 — Core Discord-like feature |
| **Traffic Telemetry Logger** | ❌ Not started | P1 — Feeds the ML model |
| **ST-GNN Model (GraphSAGE + LSTM)** | ❌ Not started | P1 — Core novel contribution |
| **Virus Simulators (×3)** | ❌ Not started | P1 — Training data generation |
| **Quarantine System** | ❌ Not started | P1 — Enforcement layer |
| **Network Graph Visualization** | ❌ Not started | P2 — Visual selling point |
| **Frontend Groups UI** | ❌ Not started | P2 — Discord-like channels |
| **Cross-platform Setup Docs** | ❌ Not started | P2 — Linux/Fedora support |

---

## Architecture Overview

```mermaid
graph TB
    subgraph "Each Machine (Node)"
        FE["React Frontend<br>:5173"] --> BE["Node.js Backend<br>:3001"]
        BE --> TCP["TCP Server<br>:5001"]
        BE --> DB["SQLite DB<br>(Prisma)"]
        BE --> TEL["Telemetry Logger"]
        TEL --> DB
    end

    subgraph "ML Pipeline (Python)"
        TEL -->|"traffic_log.jsonl"| DS["Dataset Builder"]
        DS --> TRAIN["ST-GNN Trainer<br>(PyTorch Geometric)"]
        TRAIN --> MODEL["Trained Model<br>(.pt file)"]
        MODEL --> INFER["Inference Server<br>:5050 (Flask)"]
        INFER -->|"anomaly scores"| BE
    end

    subgraph "Virus Simulators (Python)"
        V1["Worm Simulator"] -->|"rapid file spam"| TCP
        V2["Stealth Exfiltrator"] -->|"encrypted blobs"| TCP
        V3["DDoS Flooder"] -->|"connection flood"| TCP
    end

    TCP <-->|"Encrypted P2P"| TCP2["Other Nodes"]
```

> [!IMPORTANT]
> **Key Design Decision — Hybrid Architecture:** The Node.js backend handles all networking + chat. The Python ML pipeline runs as a sidecar Flask server on port 5050. The backend polls it every 5 seconds for anomaly scores. This keeps the existing codebase intact while adding real ML.

> [!IMPORTANT]
> **Fully Offline:** SQLite replaces Supabase PostgreSQL. The Prisma schema already uses `file:./dev.db`. No internet needed. ARP scanning + UDP broadcast discovery works on any LAN/hotspot.

---

## Open Questions

> [!IMPORTANT]
> **Q1: Group System Scope** — Do you want full Discord-like groups (multiple channels, admin roles, permissions), or simpler "chat rooms" where any user can create a room and others join? I'll default to **simpler chat rooms** unless you say otherwise — it's more achievable and still looks impressive.

> [!IMPORTANT]  
> **Q2: Phone Support** — You mentioned phone users. The web UI already works on phone browsers over the same WiFi. But phones can't run the Node.js server natively. Options:
> - **(A) Phone as client only:** Phone opens `http://<laptop-ip>:5173` in browser — chat/file works, but the laptop runs the server.
> - **(B) Full phone node:** Requires wrapping in a React Native or Capacitor shell — adds weeks of work.
> I'll default to **(A)** since it works today with zero extra code.

> [!IMPORTANT]
> **Q3: Model Training Duration** — The ST-GNN needs ~1-2 hours of training on a decent GPU (or 4-6 hours CPU-only). Are you OK with CPU-only training, or do you have a CUDA GPU available?

---

## Proposed Changes

### Phase 1: Backend — Groups & Telemetry

---

#### [MODIFY] [schema.prisma](file:///c:/Users/tharu/Music/Nuclear%20Launch%20Codes/NPS%20LAB/web/prisma/schema.prisma)

Add `Group`, `GroupMember`, and `TrafficEvent` models:

```prisma
model Group {
  id          String         @id @default(uuid())
  name        String         @unique
  createdBy   String         // Device ID of creator
  createdAt   DateTime       @default(now())
  members     GroupMember[]
  messages    GroupMessage[]
}

model GroupMember {
  id        String   @id @default(uuid())
  groupId   String
  deviceId  String
  group     Group    @relation(fields: [groupId], references: [id])
  device    Device   @relation(fields: [deviceId], references: [id])
  joinedAt  DateTime @default(now())
  @@unique([groupId, deviceId])
}

model GroupMessage {
  id           String   @id @default(uuid())
  groupId      String
  fromDeviceId String
  group        Group    @relation(fields: [groupId], references: [id])
  fromDevice   Device   @relation(fields: [fromDeviceId], references: [id])
  type         String   // "chat" | "file" | "system"
  text         String
  timestamp    DateTime @default(now())
}

model TrafficEvent {
  id            String   @id @default(uuid())
  sourceIp      String
  destIp        String
  eventType     String   // "chat" | "file_start" | "file_chunk" | "connect" | "disconnect"
  payloadSize   Int      @default(0)
  fileExtension String?
  entropy       Float?   // Shannon entropy of payload (high = encrypted/obfuscated)
  frequency     Float?   // Messages per second from this source in last window
  timestamp     DateTime @default(now())
  flagged       Boolean  @default(false)
  anomalyScore  Float?   // 0.0 - 1.0, set by ML inference
}
```

#### [NEW] [groups.js](file:///c:/Users/tharu/Music/Nuclear%20Launch%20Codes/NPS%20LAB/web/server/routes/groups.js)

REST API for group management:
- `POST /api/groups` — Create group
- `GET /api/groups` — List all groups
- `POST /api/groups/:id/join` — Join group
- `POST /api/groups/:id/leave` — Leave group
- `POST /api/groups/:id/message` — Send message to group (broadcasts to all members)
- `GET /api/groups/:id/messages` — Get group message history

#### [NEW] [telemetryLogger.js](file:///c:/Users/tharu/Music/Nuclear%20Launch%20Codes/NPS%20LAB/web/server/services/telemetryLogger.js)

Hooks into `tcpEvents` to log every network event into `TrafficEvent` table + append to `traffic_log.jsonl` file. Computes:
- **Payload entropy** (Shannon entropy of raw bytes — high entropy = encrypted/obfuscated malware)
- **Frequency** (rolling window: messages per second from each IP)
- **File extension risk score** (`.exe`/`.bat`/`.ps1` = high risk)

#### [MODIFY] [tcpManager.js](file:///c:/Users/tharu/Music/Nuclear%20Launch%20Codes/NPS%20LAB/web/server/services/tcpManager.js)

- Emit `telemetry:event` on every message send/receive with metadata (type, size, source IP, dest IP)
- Add group message broadcast support (fan-out to all group members' TCP connections)
- Add `quarantine(ip)` function: drops TCP connection, adds IP to blocklist, rejects future connection attempts

#### [NEW] [anomalyBridge.js](file:///c:/Users/tharu/Music/Nuclear%20Launch%20Codes/NPS%20LAB/web/server/services/anomalyBridge.js)

Polls the Python inference server (`http://localhost:5050/predict`) every 5 seconds with latest traffic snapshot. Receives anomaly scores per node. If score > 0.9 → triggers quarantine.

#### [MODIFY] [index.js](file:///c:/Users/tharu/Music/Nuclear%20Launch%20Codes/NPS%20LAB/web/server/index.js)

- Mount `/api/groups` routes
- Wire up `telemetryLogger` event listeners
- Start `anomalyBridge` polling loop
- Add Socket.IO events: `quarantine:alert`, `group:message`, `group:update`

---

### Phase 2: ML Pipeline (Python)

---

#### [NEW] `ml/` directory structure

```
ml/
├── requirements.txt          # torch, torch-geometric, flask, numpy, pandas, scikit-learn
├── dataset_builder.py        # Reads traffic_log.jsonl → graph snapshots
├── model.py                  # ST-GNN architecture (GraphSAGE + LSTM + Classifier)
├── train.py                  # Training loop with metrics logging
├── inference_server.py       # Flask server on :5050
├── utils/
│   ├── graph_builder.py      # Converts traffic events → PyG Data objects
│   └── entropy.py            # Shannon entropy calculator
└── trained_models/           # Saved .pt files after training
```

#### [NEW] [model.py](file:///c:/Users/tharu/Music/Nuclear%20Launch%20Codes/NPS%20LAB/ml/model.py)

The core ST-GNN model:

```python
class SpatioTemporalGNN(nn.Module):
    """
    Spatio-Temporal Graph Neural Network for network anomaly detection.
    
    Architecture:
    1. GraphSAGE layers — aggregate neighbor features (spatial)
    2. LSTM layer — capture temporal patterns across graph snapshots
    3. Attention layer — weight important time steps
    4. Classifier — binary anomaly score per node
    """
    def __init__(self, node_feat_dim=8, edge_feat_dim=5, hidden_dim=64, 
                 lstm_hidden=32, num_heads=4, num_classes=1):
        # GraphSAGE (2 layers)
        self.conv1 = SAGEConv(node_feat_dim, hidden_dim)
        self.conv2 = SAGEConv(hidden_dim, hidden_dim)
        
        # Temporal: LSTM over T graph snapshots  
        self.lstm = nn.LSTM(hidden_dim, lstm_hidden, batch_first=True, num_layers=2)
        
        # Multi-head attention for temporal weighting
        self.attention = nn.MultiheadAttention(lstm_hidden, num_heads)
        
        # Classifier head
        self.classifier = nn.Sequential(
            nn.Linear(lstm_hidden, 16),
            nn.ReLU(),
            nn.Dropout(0.3),
            nn.Linear(16, num_classes),
            nn.Sigmoid()
        )
```

**Node Features (8 dims):**
1. Messages sent (count in window)
2. Messages received (count in window)  
3. Bytes sent (total in window)
4. Bytes received (total in window)
5. Unique peers contacted
6. Average payload entropy
7. File transfer count
8. Failed connection attempts

**Edge Features (5 dims):**
1. Message count between nodes
2. Total bytes transferred
3. Average file size
4. Dangerous extension ratio (`.exe`/`.bat`/`.ps1` as fraction)
5. Max payload entropy

#### [NEW] [dataset_builder.py](file:///c:/Users/tharu/Music/Nuclear%20Launch%20Codes/NPS%20LAB/ml/dataset_builder.py)

Reads `traffic_log.jsonl`, creates sliding-window graph snapshots (30-second windows, 5-second stride). Each snapshot becomes a PyG `Data` object with node features, edge features, edge indices, and labels.

#### [NEW] [train.py](file:///c:/Users/tharu/Music/Nuclear%20Launch%20Codes/NPS%20LAB/ml/train.py)

Training loop:
- Binary cross-entropy loss with class weighting (malicious events are rare)
- Adam optimizer, lr=0.001 with ReduceLROnPlateau
- 80/20 train/val split
- Logs accuracy, precision, recall, F1 per epoch
- Saves best model to `trained_models/stgnn_best.pt`
- Targets: **≥95% F1** on validation set

#### [NEW] [inference_server.py](file:///c:/Users/tharu/Music/Nuclear%20Launch%20Codes/NPS%20LAB/ml/inference_server.py)

Flask API on `:5050`:
- `POST /predict` — accepts JSON traffic snapshot, returns per-node anomaly scores
- `GET /health` — model loaded status
- `GET /model-info` — architecture summary, training metrics
- Loads `stgnn_best.pt` on startup

---

### Phase 3: Virus Simulators

---

#### [NEW] [simulate_virus_worm.py](file:///c:/Users/tharu/Music/Nuclear%20Launch%20Codes/NPS%20LAB/ml/simulators/simulate_virus_worm.py)

**"The Spreader"** — Simulates a worm that:
- Connects to the Node.js TCP server via raw socket
- Performs ECDH handshake (to bypass encryption check)
- Rapidly sends hundreds of small `.bat`/`.exe`/`.ps1` files to all connected peers
- Generates random binary payloads with artificially low entropy (mimicking packed executables)
- Rate: 50+ file_start messages per second (extremely abnormal)

#### [NEW] [simulate_virus_stealth.py](file:///c:/Users/tharu/Music/Nuclear%20Launch%20Codes/NPS%20LAB/ml/simulators/simulate_virus_stealth.py)

**"The Exfiltrator"** — Simulates advanced persistent threat:
- Connects normally, sends legitimate-looking chat messages for 60 seconds
- Then sends very large (5-50MB) encrypted blob files at irregular intervals
- High Shannon entropy payloads (mimicking encrypted stolen data)
- Sends only to one specific "drop server" IP
- Low frequency but massive payload — designed to evade simple rate-based detection

#### [NEW] [simulate_virus_ddos.py](file:///c:/Users/tharu/Music/Nuclear%20Launch%20Codes/NPS%20LAB/ml/simulators/simulate_virus_ddos.py)

**"The Flooder"** — Simulates DDoS attack:
- Opens 50+ simultaneous TCP connections
- Sends malformed/garbage JSON payloads
- Rapid connect/disconnect cycles
- Sends oversized chat messages (10KB+ per message)
- Goal: overwhelm the server's event loop

#### [NEW] [generate_training_data.py](file:///c:/Users/tharu/Music/Nuclear%20Launch%20Codes/NPS%20LAB/ml/simulators/generate_training_data.py)

Orchestrates data collection:
1. Runs the Node.js server
2. Starts 3-5 "normal" client simulators (send chat every 5-15 seconds, occasional small files)
3. After 5 minutes of normal traffic, launches each virus simulator for 2 minutes each
4. Labels the resulting `traffic_log.jsonl` with ground truth (which IPs were attackers)
5. Repeats for multiple sessions to build a robust dataset (~10,000+ traffic events)

---

### Phase 4: Frontend — Groups + Network Graph + Quarantine UI

---

> [!NOTE]
> I will **NOT** redesign the existing frontend components (Sidebar, Chat, DeviceInfo, etc.). I'll add new components alongside them and integrate into the existing App layout.

#### [NEW] `src/components/Groups/` 

- **GroupList.jsx** — Left sidebar section showing available groups with member count
- **GroupChat.jsx** — Group chat window (reuses MessageBubble)
- **CreateGroupModal.jsx** — Modal to create new group

#### [NEW] `src/components/NetworkGraph/`

- **NetworkGraph.jsx** — Full-screen live network topology visualization using **D3.js force-directed graph**
  - Nodes = devices (color-coded: green=normal, yellow=suspicious, red=quarantined)
  - Edges = active connections (thickness = traffic volume)
  - Animated particle flow along edges showing data transfer
  - Click a node → see its anomaly score, traffic stats
  - Quarantined nodes pulse with red glow

#### [NEW] `src/components/Quarantine/`

- **QuarantineAlert.jsx** — Full-width alert banner when a node is quarantined
- **QuarantineBadge.jsx** — Red badge on quarantined device cards
- **AppealButton.jsx** — "False Positive? Appeal to Admin" button for quarantined users

#### [MODIFY] [App.jsx](file:///c:/Users/tharu/Music/Nuclear%20Launch%20Codes/NPS%20LAB/web/client/src/App.jsx)

- Add tab navigation: **Chat** | **Groups** | **Network** (graph view)
- Wire quarantine alerts from Socket.IO
- Add network graph view as a full page

#### [MODIFY] [Sidebar.jsx](file:///c:/Users/tharu/Music/Nuclear%20Launch%20Codes/NPS%20LAB/web/client/src/components/Sidebar/Sidebar.jsx)

- Add "Groups" section below devices
- Show quarantine status on device cards (red border + ⚠️ icon)

---

### Phase 5: Cross-Platform & Documentation

---

#### [NEW] [README.md](file:///c:/Users/tharu/Music/Nuclear%20Launch%20Codes/NPS%20LAB/README.md)

Comprehensive setup guide:

```markdown
## Quick Start (Any OS)

### Prerequisites
- Node.js ≥18
- Python ≥3.9
- pip

### 1. Backend Setup
cd web
npm install
npx prisma generate
npx prisma db push
npm run dev

### 2. ML Pipeline Setup
cd ml
pip install -r requirements.txt
python inference_server.py    # Starts on :5050

### 3. Frontend Setup  
cd web/client
npm install
npm run dev                   # Opens on :5173

### 4. Open in browser
http://localhost:5173          # Your machine
http://<your-lan-ip>:5173     # Other devices on same network

### Training the Model
# Step 1: Generate training data (run server first)
python ml/simulators/generate_training_data.py

# Step 2: Train the ST-GNN
python ml/train.py

# Step 3: Restart inference server to load new model
python ml/inference_server.py
```

#### [NEW] [setup_fedora.sh](file:///c:/Users/tharu/Music/Nuclear%20Launch%20Codes/NPS%20LAB/setup_fedora.sh)

One-command setup script for Fedora/Linux:
```bash
#!/bin/bash
# Install Node.js, Python, pip
sudo dnf install -y nodejs python3 python3-pip
npm install --prefix web
pip3 install -r ml/requirements.txt
cd web && npx prisma generate && npx prisma db push
echo "✅ Setup complete! Run: npm run dev (in web/) and python ml/inference_server.py"
```

#### [NEW] [setup_windows.bat](file:///c:/Users/tharu/Music/Nuclear%20Launch%20Codes/NPS%20LAB/setup_windows.bat)

Equivalent for Windows.

---

## File Change Summary

| Action | File | Component |
|---|---|---|
| MODIFY | `prisma/schema.prisma` | Add Group, GroupMember, GroupMessage, TrafficEvent |
| MODIFY | `server/index.js` | Mount groups routes, telemetry, anomaly bridge |
| MODIFY | `server/services/tcpManager.js` | Telemetry events, quarantine, group broadcast |
| NEW | `server/routes/groups.js` | Group CRUD + messaging API |
| NEW | `server/services/telemetryLogger.js` | Traffic event logging + entropy |
| NEW | `server/services/anomalyBridge.js` | Python ML server bridge |
| NEW | `ml/model.py` | ST-GNN (GraphSAGE + LSTM + Attention) |
| NEW | `ml/dataset_builder.py` | Traffic → graph snapshots |
| NEW | `ml/train.py` | Training loop |
| NEW | `ml/inference_server.py` | Flask :5050 API |
| NEW | `ml/requirements.txt` | Python dependencies |
| NEW | `ml/utils/graph_builder.py` | PyG Data construction |
| NEW | `ml/utils/entropy.py` | Shannon entropy calc |
| NEW | `ml/simulators/simulate_virus_worm.py` | Worm attack simulator |
| NEW | `ml/simulators/simulate_virus_stealth.py` | Stealth exfiltration simulator |
| NEW | `ml/simulators/simulate_virus_ddos.py` | DDoS flood simulator |
| NEW | `ml/simulators/generate_training_data.py` | Orchestrated data generation |
| MODIFY | `client/src/App.jsx` | Add tabs, quarantine wiring |
| MODIFY | `client/src/components/Sidebar/Sidebar.jsx` | Groups section, quarantine badges |
| NEW | `client/src/components/Groups/*` | Group UI components |
| NEW | `client/src/components/NetworkGraph/*` | D3.js live topology |
| NEW | `client/src/components/Quarantine/*` | Alert + appeal UI |
| NEW | `README.md` | Full setup documentation |
| NEW | `setup_fedora.sh` | Linux one-click setup |
| NEW | `setup_windows.bat` | Windows one-click setup |

---

## Why This Is Novel (Paper Selling Points)

1. **Spatio-Temporal GNN on Live Local Network** — Not just static graph analysis. The LSTM captures temporal attack patterns that static models miss (e.g., slow exfiltration vs. sudden worm outbreaks).

2. **Real Adversarial Training** — The 3 virus simulators generate realistic attack traffic on a real TCP mesh network, not synthetic CSV files. The model trains on actual network behavior.

3. **Zero-Internet Architecture** — Everything runs on a local network with no cloud dependency. SQLite, LAN discovery, TCP mesh. This is rare in published systems.

4. **Integrated Quarantine with Human-in-the-Loop** — The appeal system creates a feedback loop where false positives improve the model — a form of online learning rarely seen in anomaly detection papers.

5. **Multi-Head Attention on Temporal Sequences** — Beyond basic LSTM, the attention mechanism lets the model learn which time windows matter most for detecting different attack types.

---

## Verification Plan

### Automated Tests
```bash
# 1. Backend starts without errors
cd web && npm run dev

# 2. Prisma schema pushes cleanly
npx prisma db push

# 3. ML model trains to completion
cd ml && python train.py  # Should reach >95% F1

# 4. Inference server responds
curl http://localhost:5050/health

# 5. Virus simulators connect and generate traffic
python ml/simulators/simulate_virus_worm.py --target 127.0.0.1 --duration 30

# 6. Frontend loads and shows network graph
# → Browser test at http://localhost:5173
```

### Manual Verification
1. Open 2 browser tabs on same machine → both see each other as devices
2. Create a group → send messages → verify they appear in both tabs
3. Run a virus simulator → verify:
   - Red node appears in Network Graph
   - Quarantine alert banner shows
   - Quarantined device disconnected from TCP
4. Click "Appeal" → verify admin notification
5. Share project folder with Linux friend → run `setup_fedora.sh` → verify it works

---

## Execution Order

I'll implement in this order to keep things working at each step:

1. **Phase 1A** — Schema + Telemetry Logger (backend foundation)
2. **Phase 1B** — Groups API + quarantine logic
3. **Phase 2** — ML pipeline (model + training + inference server)
4. **Phase 3** — Virus simulators + training data generation
5. **Phase 4** — Frontend (network graph, groups UI, quarantine alerts)
6. **Phase 5** — Cross-platform docs + setup scripts
