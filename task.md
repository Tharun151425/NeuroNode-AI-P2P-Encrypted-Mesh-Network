# NeuroNode Implementation Tasks

## Phase 1: Backend — Schema + Telemetry + Groups + Quarantine
- [x] Update Prisma schema (Group, GroupMember, GroupMessage, GroupInvite, TrafficEvent, Device profiles)
- [x] Run prisma db push
- [x] Create telemetryLogger.js (Shannon entropy, rolling frequency, JSONL + DB logging)
- [x] Create groups.js routes (CRUD, invites, admin delete, TCP broadcast)
- [x] Add quarantine logic to tcpManager.js (blocklist, blockIp, unblock, profile updates)
- [x] Create anomalyBridge.js (ML polling + rule-based fallback + quarantine trigger)
- [x] Update index.js (groups routes, profile endpoints, anomaly API, Socket.IO relay)
- [x] Fix route ordering (invites before :id)
- [x] Fix Express v5 wildcard route
- [x] Verify server starts cleanly
- [x] Test all API endpoints (anomaly/status, profile, groups)

## Phase 2: ML Pipeline
- [x] Create ml/ directory structure
- [x] Write requirements.txt
- [x] Write model.py (ST-GNN: 3-layer GraphSAGE + BiLSTM + Multi-Head Attention)
- [x] Write dataset_builder.py (JSONL → normalized graph sequences)
- [x] Write graph_builder.py (traffic events → PyG Data objects)
- [x] Write entropy.py (Shannon entropy calculator)
- [x] Write train.py (weighted BCE, LR scheduling, early stopping, full metrics)
- [x] Write inference_server.py (Flask :5050, model loading, fallback scoring)

## Phase 3: Virus Simulators
- [x] Write simulate_virus_worm.py (rapid .exe/.bat file spam)
- [x] Write simulate_virus_stealth.py (blend-in + large encrypted blob exfiltration)
- [x] Write simulate_virus_ddos.py (multi-threaded connection flood + malformed JSON)
- [x] Write generate_training_data.py (orchestrator: normal clients + attacks)

## Phase 4: Frontend
- [ ] Groups UI (GroupList, GroupChat, CreateGroupModal)
- [ ] Network Graph (D3.js force-directed)
- [ ] Quarantine alerts + badges
- [ ] Tab navigation (Chat | Groups | Network)
- [ ] Minimalist UI polish + animations

## Phase 5: Docs + Setup
- [x] README.md with full instructions, architecture, API reference
- [x] setup_fedora.sh (Node.js + Python + firewall)
- [x] setup_windows.bat (prereq checks + installs + firewall)
- [x] .env / .example.env (fully offline, SQLite)
