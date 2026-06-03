# NeuroNode Architecture Update 4.0 — Full Overhaul

This plan covers every bug, feature, and UI fix you described. It's organized into 7 work packages executed in dependency order.

---

## User Review Required

> [!IMPORTANT]
> **Admin Route**: The plan moves Network Graph + Admin Dashboard behind `/admin` with a login wall. Regular users will ONLY see Chat + Groups tabs. This means during the demo, you'll need one browser window logged into `/admin` separately.

> [!IMPORTANT]
> **Slow Chat Timers**: The plan uses 30-second slow chat cooldown for demo purposes (not real hours). You can change this before your defense. Quarantine duration for Ross = 60s, 1st contacts = 45s for demo.

> [!WARNING]
> **Database Migration**: Adding new fields (`blastRadiusTier`, `slowChatUntil`, `blacklisted`, `blacklistReason`) to the Prisma schema requires a migration. I'll run `npx prisma db push` which will apply it non-destructively.

---

## Proposed Changes

### Work Package 1 — WebSocket Online/Offline Desync Fix

**Root Cause**: When a user reconnects (page reload, tab switch), the old socket disconnects and emits `device:offline`, but the new socket's `register` event sets them online again. The race condition means other clients sometimes get `offline` AFTER the `online` event, showing users as permanently offline.

#### [MODIFY] [index.js](file:///c:/Users/tharu/Music/Nuclear%20Launch%20Codes/NeuroNode/web/server/index.js)
- Fix `register` handler: Before adding a new socket, if the user already has an entry in `webClients`, disconnect the OLD socket first (don't emit `device:offline` for it — it's a reconnect, not a real disconnect)
- Fix `disconnect` handler: Add a 2-second grace period before broadcasting `device:offline`. If the same virtualIp re-registers within 2s, cancel the offline broadcast
- Add `device:status_sync` event: When a new client connects, send them the full current online user list so they don't rely on incremental events

#### [MODIFY] [useDevices.js](file:///c:/Users/tharu/Music/Nuclear%20Launch%20Codes/NeuroNode/web/client/src/hooks/useDevices.js)
- Listen for new `device:status_sync` event to get authoritative online list on connect
- On receiving `device:online`/`device:offline`, update local state immediately (no race)

---

### Work Package 2 — Group Chat Reactivity

**Problem**: Name changes, new members, invites require page reload. Need real-time socket events.

#### [MODIFY] [index.js](file:///c:/Users/tharu/Music/Nuclear%20Launch%20Codes/NeuroNode/web/server/index.js)
- In `profile:update` handler, also emit `group:member_updated` to all groups the user belongs to
- In group invite acceptance (routes/groups.js), emit `group:member_joined` via io

#### [MODIFY] [groups.js](file:///c:/Users/tharu/Music/Nuclear%20Launch%20Codes/NeuroNode/web/server/routes/groups.js)
- After invite acceptance: emit `group:member_joined` with member details
- After group rename: emit `group:updated` with new name  
- After invite sent: emit `group:invite` to the target user's socket

#### [MODIFY] [useGroups.js](file:///c:/Users/tharu/Music/Nuclear%20Launch%20Codes/NeuroNode/web/client/src/hooks/useGroups.js)
- Add listener for `group:updated` to update group name/description in state without reload
- Add listener for `group:member_updated` to refresh member list

---

### Work Package 3 — Admin Portal & Authentication

**Goal**: Regular users see ONLY Chat + Groups. Network Graph + Admin Dashboard behind protected `/admin` with password auth.

#### [MODIFY] [App.jsx](file:///c:/Users/tharu/Music/Nuclear%20Launch%20Codes/NeuroNode/web/client/src/App.jsx)
- Remove `network` and `admin` tabs for non-admin users entirely (currently `network` is visible to everyone)
- Add new route-based logic: if URL is `/admin`, show `AdminPortal` component with login gate
- Regular users: only `chat` and `groups` tabs visible

#### [NEW] [AdminLogin.jsx](file:///c:/Users/tharu/Music/Nuclear%20Launch%20Codes/NeuroNode/web/client/src/components/Admin/AdminLogin.jsx)
- Full-screen login component for `/admin` route
- Password field with `admin123` hardcoded check
- Recovery hash input: if user enters the recovery hash, bypass password
- Store admin session in `sessionStorage` (not localStorage — clears on tab close)
- Styled with the existing cyber-glass aesthetic

#### [NEW] [AdminPortal.jsx](file:///c:/Users/tharu/Music/Nuclear%20Launch%20Codes/NeuroNode/web/client/src/components/Admin/AdminPortal.jsx)
- Protected wrapper: if not admin-authenticated, show `AdminLogin`
- Contains tabs for: Network Graph, Admin Dashboard
- Separate from the main chat UI

#### [NEW] [.secrets](file:///c:/Users/tharu/Music/Nuclear%20Launch%20Codes/NeuroNode/web/.secrets)
- Contains the recovery hash (e.g., `ADMIN_RECOVERY_HASH=neuronode-recovery-a7f3b2c1d4e5`)

#### [MODIFY] [index.js](file:///c:/Users/tharu/Music/Nuclear%20Launch%20Codes/NeuroNode/web/server/index.js)
- Add `POST /api/admin/login` route: validates password `admin123` or recovery hash
- Add `GET /api/admin/recovery-hash` route: returns hash from `.secrets` file (for server-side validation)
- Serve the admin portal at `/admin` SPA route

---

### Work Package 4 — Simulator Overhaul (Hacker Node)

**Goal**: Simulator connects as a VISIBLE node with a suspicious human name, appears on the graph, sends real messages/files to the target, gets caught by ML and blacklisted.

#### [MODIFY] [simulate_virus_worm.py](file:///c:/Users/tharu/Music/Nuclear%20Launch%20Codes/NeuroNode/ml/simulators/simulate_virus_worm.py)
- Pick random name from list: `["Cipher", "ZeroDay", "Ph4nt0m", "DarkByte", "N3tWr4ith", "ShadowPulse", "V0rt3x", "Gh0stShell", "ByteReaper", "NullPtr"]`
- Generate a proper `virtualIp` using `usernameToVirtualIp()` logic (MD5 hash of name)
- Register as a REAL client (not phantom): emit `register` with the hacker name
- Instead of `simulator:telemetry`, send real `chat:send` messages (spam) AND `file:send` events to the target user
- The hacker node will naturally appear on the network graph as a connected peer
- After ~25 messages at machine speed, the ML engine will flag the hacker

#### [MODIFY] [index.js](file:///c:/Users/tharu/Music/Nuclear%20Launch%20Codes/NeuroNode/web/server/index.js)
- Remove the phantom registration block for the new hacker naming scheme (hacker names won't start with `worm-sim`)
- Keep blocking `worm-sim-*` prefix but allow normal names through

---

### Work Package 5 — 4-Tier Blast Radius & Enforcement (THE CORE FEATURE)

This is the cascading enforcement system. When ML detects the hacker:

```
Tier 1: HACKER (source) → BLACKLISTED (black node, kicked)
Tier 2: TARGET (e.g. Ross) → QUARANTINED (red node, chat locked)
Tier 3: 1st CONTACTS of target → SLOW CHAT (yellow node, rate limited)
Tier 4: 2nd CONTACTS → WARNING (green but sees yellow contacts as compromised)
```

#### [MODIFY] [schema.prisma](file:///c:/Users/tharu/Music/Nuclear%20Launch%20Codes/NeuroNode/web/prisma/schema.prisma)
- Add to `Device` model:
  - `blacklisted Boolean @default(false)`
  - `blacklistReason String?`
  - `blastRadiusTier Int? // 1=blacklisted, 2=quarantined, 3=slowchat, 4=warning`
  - `slowChatUntil DateTime?`
  - `quarantineUntil DateTime?`
  - `threatSummary String? // LLM-generated summary for popups`

#### [MODIFY] [anomalyBridge.js](file:///c:/Users/tharu/Music/Nuclear%20Launch%20Codes/NeuroNode/web/server/services/anomalyBridge.js)
- **Smart Thresholds**: Raise `ANOMALY_THRESHOLD` to 0.85. Add burst detection:
  - Track timestamps per IP. If 20+ events in under 3 seconds = machine speed → flag
  - If 10 events with 1+ second gaps = human speed → don't flag
  - File transfers of scripts (.exe, .bat, .ps1) at high rate → flag immediately
- **Blast Radius Cascade** in `handleQuarantine()`:
  1. **Identify the HACKER** (source of spoofed telemetry): Blacklist them (Tier 1)
     - Set `blacklisted=true`, `blastRadiusTier=1`
     - Emit `enforcement:blacklisted` with pulsing black/red glow data
     - Kick from network
  2. **Identify the TARGET** (Ross): Quarantine them (Tier 2)
     - Set `isQuarantined=true`, `blastRadiusTier=2`, `quarantineUntil=now+12h`
     - Emit `enforcement:quarantined` with chat-lock popup data
     - Generate LLM summary and store in `threatSummary`
  3. **Find 1st CONTACTS** (anyone who chatted with Ross in last 5 min): Slow Chat (Tier 3)
     - Set `blastRadiusTier=3`, `slowChatUntil=now+6h`
     - Emit `enforcement:slow_chat` with rate limit config + LLM summary popup
  4. **Find 2nd CONTACTS** (contacts of 1st contacts): Warning (Tier 4)
     - Set `blastRadiusTier=4`
     - Emit `enforcement:warning` with "this contact was compromised" info

#### [MODIFY] [index.js](file:///c:/Users/tharu/Music/Nuclear%20Launch%20Codes/NeuroNode/web/server/index.js)
- **Chat enforcement**: In `chat:send` handler:
  - If sender is blacklisted → reject message, emit error "BLACKLISTED"
  - If sender is quarantined → reject message, emit error "Your account is quarantined"
  - If sender is in slow chat → rate limit: max 1 message per 30 seconds, block script files
- **File enforcement**: In `file:send` handler:
  - If sender in slow chat → block `.exe`, `.bat`, `.ps1`, `.cmd`, `.js`, `.py`, `.sh` files
  - Allow only safe files: `.pdf`, `.png`, `.jpg`, `.txt`, `.docx`

#### [NEW] [useEnforcement.js](file:///c:/Users/tharu/Music/Nuclear%20Launch%20Codes/NeuroNode/web/client/src/hooks/useEnforcement.js)
- Listen for `enforcement:*` socket events
- Store local enforcement state: `{ tier, slowChatUntil, quarantineUntil, summary }`
- Expose `isBlacklisted`, `isQuarantined`, `isSlowChat`, `enforcementSummary`
- Provide cooldown timer for slow chat (countdown until next message allowed)

#### [NEW] [EnforcementPopup.jsx](file:///c:/Users/tharu/Music/Nuclear%20Launch%20Codes/NeuroNode/web/client/src/components/common/EnforcementPopup.jsx)
- Modal popup that appears based on enforcement tier:
  - **Tier 2 (Quarantined)**: Red overlay — "Your account is quarantined due to a detected attack. Chat disabled for security." + LLM summary
  - **Tier 3 (Slow Chat)**: Yellow banner — "Your account is in Slow Chat mode due to network compromise. Limited to 1 message per 30s. Script files blocked." + LLM summary of what happened
  - **Tier 4 (Warning)**: Small yellow badge on contacts — "This user was recently compromised"

#### [MODIFY] [NetworkGraph.jsx](file:///c:/Users/tharu/Music/Nuclear%20Launch%20Codes/NeuroNode/web/client/src/components/NetworkGraph/NetworkGraph.jsx)
- **Tier 1 visual**: Black node fill with pulsing red/white glow animation. Click shows "BLACKLISTED — Threat Actor"
- **Tier 2 visual**: Bright red node. Click shows "QUARANTINED — Under Attack" + summary
- **Tier 3 visual**: Yellow node with ⚠ exclamation. Click shows "SLOW CHAT — Collateral Damage" + summary
- **Tier 4 visual**: Green node but contacts of Tier 3 shown with yellow border
- Update `getNodeColor()` and legend to include black/blacklisted tier

#### [MODIFY] [NetworkGraph.css](file:///c:/Users/tharu/Music/Nuclear%20Launch%20Codes/NeuroNode/web/client/src/components/NetworkGraph/NetworkGraph.css)
- Add `@keyframes blacklistPulse` — alternating black/red/white glow
- Add `.blacklisted-node` styles with the pulsing animation

---

### Work Package 6 — xAI Pipeline Fix & Anomaly Bar UI

#### [MODIFY] [anomalyBridge.js](file:///c:/Users/tharu/Music/Nuclear%20Launch%20Codes/NeuroNode/web/server/services/anomalyBridge.js)
- Ensure `generateThreatReport()` is called with proper feature vectors (currently may get empty objects)
- Store the generated report in `device.threatSummary` field
- Emit `anomaly:threat_report` with the full LLM text, not just metadata

#### [MODIFY] [xaiReportGenerator.js](file:///c:/Users/tharu/Music/Nuclear%20Launch%20Codes/NeuroNode/web/server/services/xaiReportGenerator.js)
- Add blast-radius-specific templates: one for hacker, one for quarantined target, one for 1st contacts
- Ensure `GEMINI_API_KEY` from `.env` is loaded via `require('dotenv').config()`

#### [MODIFY] [AdminDashboard.jsx](file:///c:/Users/tharu/Music/Nuclear%20Launch%20Codes/NeuroNode/web/client/src/components/Admin/AdminDashboard.jsx)
- Fix threat report rendering: ensure `threatReport` string is always displayed when present
- Add dedicated "Blast Radius" section showing the cascade visually

#### Anomaly Bar Fix
- **Root cause**: The `score-bar` CSS `width` is set correctly but the bar has no visible height or the container is too narrow
- Fix in [NetworkGraph.css](file:///c:/Users/tharu/Music/Nuclear%20Launch%20Codes/NeuroNode/web/client/src/components/NetworkGraph/NetworkGraph.css):
  - Ensure `.score-bar-container` has explicit dimensions and visible background
  - Add color stages: Green (0-30%) → Yellow (31-60%) → Orange (61-89%) → Red (90%+)
- Fix in [AdminDashboard.css](file:///c:/Users/tharu/Music/Nuclear%20Launch%20Codes/NeuroNode/web/client/src/components/Admin/AdminDashboard.css):
  - Same color staging for `.inline-score-bar`

---

### Work Package 7 — Responsive UI for 4-Screen Demo

**Goal**: UI must look clean when tiled in a 2×2 grid on one screen (~960×540 per window).

#### [MODIFY] [App.css](file:///c:/Users/tharu/Music/Nuclear%20Launch%20Codes/NeuroNode/web/client/src/App.css)
- Add breakpoints for small windows:
  - `@media (max-width: 600px)`: Sidebar collapses to icon-only (48px wide)
  - `@media (max-width: 480px)`: Ultra-compact mode
- Tab labels hidden at small widths, only icons shown
- Profile details hidden, only avatar shown
- Unread badge remains visible at all sizes

#### [MODIFY] [Sidebar.css](file:///c:/Users/tharu/Music/Nuclear%20Launch%20Codes/NeuroNode/web/client/src/components/Sidebar/Sidebar.css) + [DeviceCard.css](file:///c:/Users/tharu/Music/Nuclear%20Launch%20Codes/NeuroNode/web/client/src/components/Sidebar/DeviceCard.css)
- Device cards collapse to avatar + unread badge at narrow widths
- Section titles hidden below 600px

#### [MODIFY] [ChatInput.css](file:///c:/Users/tharu/Music/Nuclear%20Launch%20Codes/NeuroNode/web/client/src/components/Chat/ChatInput.css) + [MessageBubble.css](file:///c:/Users/tharu/Music/Nuclear%20Launch%20Codes/NeuroNode/web/client/src/components/Chat/MessageBubble.css)
- Message bubbles: `word-wrap: break-word`, max-width 85%
- Chat input: compact padding at narrow widths
- File attachment button icons only at narrow widths

#### [MODIFY] [NetworkGraph.css](file:///c:/Users/tharu/Music/Nuclear%20Launch%20Codes/NeuroNode/web/client/src/components/NetworkGraph/NetworkGraph.css)
- Status bar: shrink font, tighter padding at narrow widths
- Node info panel: reduce width, smaller text
- Legend: horizontal layout at narrow widths

#### [MODIFY] [AdminDashboard.css](file:///c:/Users/tharu/Music/Nuclear%20Launch%20Codes/NeuroNode/web/client/src/components/Admin/AdminDashboard.css)
- Stat cards: `minmax(120px, 1fr)` for narrower grid
- Charts row: single column at `max-width: 900px`
- Tables: horizontal scroll with sticky first column

---

## Verification Plan

### Automated Tests
1. Start the server: `cd web && npm start`
2. Start the ML inference server: `cd ml && python inference_server.py --port 5050`
3. Open 4 browser windows in a 2×2 grid:
   - **Top-left**: Admin Portal (`/admin`, login with `admin123`)
   - **Top-right**: Ross (target user)
   - **Bottom-left**: Hacker (will appear when simulator runs)
   - **Bottom-right**: Mallory (1st contact of Ross)
4. Send a message from Mallory → Ross (establishes 1st contact)
5. Run the simulator: `python ml/simulators/simulate_virus_worm.py --server http://localhost:3001 --target-user user-edeee8f9 --duration 15`
6. Watch the cascade:
   - Hacker node appears on graph, sends ~25 messages
   - ML flags hacker → blacklisted (black node with red glow)
   - Ross → quarantined (red node, chat locked)
   - Mallory → slow chat (yellow node, rate limited)
   - Admin dashboard shows LLM threat report
   - All popups display with summaries

### Manual Verification
- Verify online/offline status syncs correctly across all 4 windows
- Verify group chat name changes appear without reload
- Verify anomaly bars show correct colors (green/yellow/orange/red)
- Verify responsive layout works in 2×2 tile configuration
- Verify admin login with `admin123` and recovery hash
- Verify regular users cannot see Network or Admin tabs
