# 🧠 NeuroNode — Friend Setup & Testing Guide

Hey! This is the guide for you to get NeuroNode running on your machine so we can test the full P2P mesh network together.

---

## 📋 What is NeuroNode?

NeuroNode is a **local-only encrypted chat platform** (like a "Local Discord") secured by a **Spatio-Temporal Graph Neural Network** that detects malicious network behavior in real-time. It runs entirely on your WiFi — **zero cloud, zero internet needed**.

**Key Features:**
- 🔒 E2E Encryption (AES-256-GCM with ECDH key exchange)
- 🧠 AI-powered anomaly detection (GNN + LSTM)
- 💬 Direct messaging + Group chat rooms
- 📁 Encrypted file transfer
- 🗺️ Live network graph visualization
- 🛡️ Automated quarantine of malicious nodes

---

## 🚀 Quick Setup (Your Machine)

### Prerequisites
- **Node.js** v18+ → https://nodejs.org
- **Python** 3.10+ → https://python.org
- **Git** → https://git-scm.com
- Both machines on the **same WiFi/LAN**

### Step 1: Get the Code
```bash
# Clone or copy the project folder to your machine
git clone <repo-url>
cd "NPS LAB"
```

### Step 2: Install Node.js Dependencies
```bash
cd web
npm install
```

### Step 3: Build the Frontend
```bash
cd client
npm install
npm run build
cd ..
```

### Step 4: Initialize the Database
```bash
npx prisma db push
```

### Step 5: Start the Server
```bash
node server/index.js
```

You should see:
```
╔══════════════════════════════════════════════════════╗
║  NeuroNode Server running on port 3001              ║
║  TCP Mesh on port 5001                              ║
║  Open http://localhost:3001 in your browser          ║
╚══════════════════════════════════════════════════════╝
```

### Step 6: Open in Browser
Go to **http://localhost:3001** in your browser.

You'll see an **onboarding screen** — enter your display name and pick a color. This is how the other person will see you.

---

## 🔗 How to Connect to Each Other

### Finding Your IP
Your IP is shown at the bottom-left of the app (e.g., `192.168.1.64`).

### Connecting
1. Both machines must be running NeuroNode (`node server/index.js`)
2. In the **Chat** tab sidebar, you should see the other person appear under **"On Network"** (discovered via LAN)
3. **Click on their name** — this auto-connects via TCP and starts the ECDH encryption handshake
4. Once connected, you'll see them move to **"NeuroNode Peers"** with a green dot
5. Start chatting! 💬

### If Auto-Discovery Doesn't Work
Manually connect by telling each other your IPs:
- Your IP is shown at the bottom-left of the sidebar
- Use the browser console or just share it via phone/text

---

## 🧪 What to Test Together

### Basic Tests
- [ ] **Direct Chat**: Send messages back and forth
- [ ] **File Transfer**: Attach and send a file (use the 📎 button)
- [ ] **Clipboard Share**: Copy text and use the clipboard button to send
- [ ] **Group Rooms**: Create a room, invite the other person, chat in it
- [ ] **Network Graph**: Check the "Network" tab — you should see both nodes connected with animated lines

### Encryption Verification
- [ ] Check that the "AES-GCM" badge appears on the active chat
- [ ] Messages should be encrypted in transit (the TCP stream is ciphertext)

### Security Tests (Fun Part!)
These simulate attacks to train the AI:

```bash
# Terminal 1: Run the simulated worm attack
cd ml/simulators
python simulate_virus_worm.py --target <OTHER_PERSONS_IP> --port 5001

# Terminal 2: Run the DDoS flood
python simulate_virus_ddos.py --target <OTHER_PERSONS_IP> --port 5001

# Terminal 3: Run stealth exfiltration
python simulate_virus_stealth.py --target <OTHER_PERSONS_IP> --port 5001
```

The other person's network graph should show your node turning **yellow (suspicious)** or **red (quarantined)**.

---

## 🤖 ML Pipeline (Optional but Cool)

If you want to train the neural network:

### Install Python Dependencies
```bash
cd ml
pip install -r requirements.txt
```

### Generate Training Data
```bash
# Start the NeuroNode server first, then:
python generate_training_data.py
```
This runs normal + attack simulations for ~2 minutes.

### Build Dataset
```bash
python dataset_builder.py
```

### Train the Model (needs GPU ideally)
```bash
python train.py --epochs 100
```
Uses CUDA mixed precision if you have an NVIDIA GPU.

### Start Inference Server
```bash
python inference_server.py
```
Now the AI replaces the rule-based fallback with real neural network predictions!

---

## 🗂️ Project Structure (Key Files)
```
NPS LAB/
├── web/
│   ├── server/
│   │   ├── index.js              # Express + Socket.IO server
│   │   ├── services/
│   │   │   ├── tcpManager.js     # TCP mesh + encryption + quarantine
│   │   │   ├── telemetryLogger.js # ML data collection
│   │   │   └── anomalyBridge.js  # Bridges Node.js ↔ Python ML
│   │   └── routes/
│   │       ├── devices.js        # Device discovery API
│   │       └── groups.js         # Chat rooms API
│   ├── client/src/               # React frontend
│   └── prisma/schema.prisma      # Database schema
├── ml/
│   ├── model.py                  # ST-GNN architecture
│   ├── train.py                  # Training script (CUDA parallel)
│   ├── inference_server.py       # Flask prediction API
│   └── simulators/               # Attack simulators
├── setup_windows.bat             # Windows auto-setup
└── setup_fedora.sh               # Linux auto-setup
```

---

## ⚠️ Troubleshooting

| Problem | Fix |
|---------|-----|
| Can't see other person | Make sure both on same WiFi, firewalls allow ports 3001 & 5001 |
| "ECONNREFUSED" | Other person's server isn't running yet |
| Blank page | Run `cd client && npm run build` then restart server |
| Database errors | Run `npx prisma db push` in the `web/` directory |
| Port in use | Kill existing node processes: `taskkill /f /im node.exe` (Windows) |

### Windows Firewall (if needed)
```powershell
netsh advfirewall firewall add rule name="NeuroNode HTTP" dir=in action=allow protocol=TCP localport=3001
netsh advfirewall firewall add rule name="NeuroNode TCP" dir=in action=allow protocol=TCP localport=5001
```

---

## 🎯 What's Left / What You Can Work On

1. **UI Polish**: Add message timestamps, read receipts, typing indicators
2. **File Transfer UI**: Show progress bars, download buttons for received files
3. **Profile Editing**: Let users change their name/color without refreshing
4. **Group Admin Panel**: Kick members, change group settings
5. **Mobile Responsive**: The sidebar collapses but could be better
6. **ML Dashboard**: Show training metrics, live anomaly scores per node

---

**Questions? Just ask! The server auto-discovers peers on the same WiFi, so just start it up and you should see each other. 🚀**
