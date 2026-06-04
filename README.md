# NeuroNode: AI-Secured Local Mesh Network

> **A secure, offline, local-network communication platform with real-time anomaly detection using Spatio-Temporal Graph Neural Networks, LLM Threat Intelligence, and Cascading Enforcement.**

NeuroNode is a "Local Discord" — a web-based chat + file transfer system that runs entirely on your local network (WiFi/LAN) with **zero internet dependency**. It features end-to-end encryption (AES-256-GCM), Discord-like messaging (edit, delete, spoilers, message expiry), group chat rooms, and a novel ML-powered intrusion detection system that monitors network traffic in real-time.

---

## What is NeuroNode?

NeuroNode is built to be a secure communication layer for high-stakes local environments (e.g., enterprise intranets, ad-hoc tactical networks, or localized IoT mesh environments). It secures communications by monitoring the network's topological and temporal patterns. 

By marrying a real-time messaging protocol with a robust intrusion detection system, NeuroNode aims to solve the problem of insider threats and lateral movement in zero-trust networks. When a device is compromised, NeuroNode automatically identifies the anomaly, categorizes the threat, and applies a **Cascading Enforcement Policy** (Blast Radius containment) to instantly mitigate the spread.

## Key Innovations & Novelty

1. **Cascading Enforcement (Blast Radius Containment)**
   Instead of a binary "blocked" vs "allowed" security model, NeuroNode implements a 4-Tier blast radius cascade to prevent lateral movement of malware (like worms):
   - **Tier 1 (The Hacker):** Immediately **Blacklisted**. Visually highlighted with a pulsing red/white glow on the network graph.
   - **Tier 2 (The Target):** Put into **Quarantine**. Complete chat lock to prevent them from inadvertently spreading the received payload.
   - **Tier 3 (First Contacts):** Put into **Slow Chat Mode**. Rate-limited messages and script file blocking. They receive a popup warning them of their proximity to the attack.
   - **Tier 4 (Second Contacts):** Given a **Warning**. If they attempt to message a compromised node, a yellow warning bar appears in their chat input.

2. **xAI Threat Intelligence Summaries**
   NeuroNode integrates an LLM (Large Language Model) to automatically generate human-readable threat reports. When an attack occurs, the system produces an incident summary detailing the attack type, the attacker, the target, and the collateral damage, making security response immediate and understandable.

3. **Phishing & Script Spam Detection (User-in-the-loop)**
   If a user sends multiple script files rapidly (e.g., `.bat`, `.ps1`), the recipient receives a prompt to "Trust & Allow" or "Block & Report". Reports are sent directly to the Admin Dashboard for review.

4. **Interactive Network Graph**
   A D3.js powered force-directed graph provides a real-time visualization of the network topology. Nodes dynamically change color and emit pulse animations based on their enforcement tier, providing admins with an instant situational awareness dashboard.

---

## Technology Stack

- **Frontend:** React, Vite, CSS Modules, Lucide Icons, D3.js (Network Visualization)
- **Backend:** Node.js, Express, Socket.IO (Real-time Mesh Hub)
- **Database:** Prisma ORM, SQLite
- **Security:** AES-256-GCM Encryption, SHA-256 Hashing
- **ML & Threat Gen:** Python (Simulators and Neural Network models)

---

## Features

### Communication (Discord-like)
- **Direct Messaging** — Real-time via Socket.IO
- **Message Editing** — Edit sent messages (shows "edited" indicator)
- **Message Deletion** — Delete your own messages
- **Spoiler Tags** — Mark messages as spoilers (blur until clicked)
- **Message Expiry** — Auto-delete messages after 2h, 12h, 1d, 3d, or 1 week
- **File Transfer** — Drag & drop with preview above text box
- **Clipboard Sync** — Share clipboard content across devices

### Security & Enforcement
- **ST-GNN Anomaly Detection** — Spatio-Temporal Graph Neural Network
- **4-Tier Blast Radius System** — Dynamic containment based on network proximity
- **Admin Dashboard** — Network analytics, live traffic logs, threat reports, peer activity
- **"Reset Last Hour"** — Admin action to clear recent traffic and delete malicious bot accounts instantly
- **User Reporting** — Report suspicious files directly to the admin

---

## Quick Start

### Prerequisites

| Software | Version | Check |
|----------|---------|-------|
| Node.js | >=18 | `node --version` |
| Python | >=3.9 | `python --version` |
| pip | latest | `pip --version` |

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

### 3. Setup ML Pipeline (Optional dependencies for simulators)

```bash
cd ml
pip install python-socketio[client] websocket-client
```

### 4. Start Everything

```bash
# Terminal 1: Node.js backend (serves API + Socket.IO)
cd web
npm run dev
```

### 5. Open in Browser

```
http://localhost:3001                     # Production
http://<your-lan-ip>:3001                 # Other devices (same WiFi)
```

Find your LAN IP:
- **Windows:** `ipconfig` -> look for IPv4 Address
- **Linux/Mac:** `ip addr` or `ifconfig` -> look for inet address

---

## Attack Simulators

NeuroNode includes Python-based simulators to demonstrate the ML detection and cascading enforcement system in real-time.

### 1. Worm Simulator (The Spreader)
```bash
python ml/simulators/simulate_virus_worm.py --target-user <target-ip> --duration 30
```
Rapidly sends hundreds of files and chat messages. Triggers the **Worm Spread** detection, resulting in immediate blacklisting and cascading blast radius.

### 2. MITM Simulator (The Interceptor)
```bash
python ml/simulators/simulate_mitm.py --target-user <target-ip> --duration 30
```
Simulates a Man-In-The-Middle attack. Sniffs traffic and injects high-entropy payloads. Triggers the **MITM Interception** detection.

### 3. Stealth Exfiltrator (The Data Thief)
```bash
python ml/simulators/simulate_virus_stealth.py --target-user <target-ip> --duration 60
```
Blends with normal chat, then exfiltrates large encrypted data blobs.

### 4. DDoS Flooder (The Destroyer)
```bash
python ml/simulators/simulate_virus_ddos.py --target-user <target-ip> --duration 30
```
Opens multiple connections and floods with garbage data.

---

## Scalability & Extensibility

- **Decoupled Architecture:** The separation of the React frontend, Node.js state manager, and Python ML engine allows each component to scale independently.
- **Stateless Anomaly Scoring:** Threat detection relies on a combination of temporal databases and event streams, which can easily be migrated to Kafka or Redis for enterprise-scale deployments.
- **Pluggable AI Modules:** The xAI (Explainable AI) summaries and threat detection models are designed as pluggable services, meaning they can be upgraded to more sophisticated foundational models without rewriting the core chat engine.

---
