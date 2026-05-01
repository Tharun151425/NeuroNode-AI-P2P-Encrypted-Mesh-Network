# NeuroNode Web Application — Frontend Implementation Plan

Build a modern **React + Vite** frontend that connects to the Node.js backend via REST API and Socket.IO for real-time updates. The UI follows a **WhatsApp-style** split-panel design with dark mode, glassmorphism, and smooth animations.

---

## Status: 📋 PLANNED

Backend is fully complete. This document outlines the frontend implementation.

---

## Technology Stack

| Layer | Choice | Reason |
|---|---|---|
| Framework | **React 19 + Vite** | Fast HMR, modern JSX, lightweight |
| Styling | **Vanilla CSS** | Full control, no framework lock-in |
| Real-time | **Socket.IO Client** | Matches backend Socket.IO server |
| HTTP | **Axios** | Clean API, interceptors for error handling |
| Icons | **Lucide React** | Lightweight, consistent icon set |
| Fonts | **Inter** (Google Fonts) | Modern, highly legible |

---

## Project Structure

```
web/client/
├── index.html
├── vite.config.js
├── package.json
├── public/
│   └── favicon.svg
├── src/
│   ├── main.jsx                  # Entry point
│   ├── App.jsx                   # Root layout + routing
│   ├── App.css                   # Global design system tokens
│   ├── components/
│   │   ├── Sidebar/
│   │   │   ├── Sidebar.jsx       # Device list (Online/Offline)
│   │   │   ├── Sidebar.css
│   │   │   ├── DeviceCard.jsx    # Individual device entry
│   │   │   └── DeviceCard.css
│   │   ├── Chat/
│   │   │   ├── ChatWindow.jsx    # Scrollable message area
│   │   │   ├── ChatWindow.css
│   │   │   ├── MessageBubble.jsx # Text/file/clipboard message
│   │   │   ├── MessageBubble.css
│   │   │   ├── ChatInput.jsx     # Text + attach + clipboard + send
│   │   │   └── ChatInput.css
│   │   ├── Header/
│   │   │   ├── DeviceInfo.jsx    # Connection status + encryption badge
│   │   │   └── DeviceInfo.css
│   │   ├── Transfer/
│   │   │   ├── TransferProgress.jsx  # File transfer progress bar
│   │   │   └── TransferProgress.css
│   │   └── common/
│   │       ├── Badge.jsx         # Status badges (online, encrypted, etc.)
│   │       ├── Spinner.jsx       # Loading spinner
│   │       └── EmptyState.jsx    # "No device selected" / "No messages" 
│   ├── hooks/
│   │   ├── useSocket.js          # Socket.IO connection + event listeners
│   │   ├── useDevices.js         # Device list polling + Socket.IO updates
│   │   ├── useChat.js            # Chat history + real-time messages
│   │   └── useTransfer.js        # File transfer state + progress
│   └── services/
│       └── api.js                # Axios instance + all API calls
```

---

## UI Design

### Conceptual Aesthetic: "Encrypted Cyber-Glass"
**Direction:** A bold, maximalist dark-mode experience that feels like a high-end, futuristic hacker tool. It avoids generic "clean SaaS" aesthetics in favor of deep atmospheres, glowing cyber-accents, and frosted glass interfaces.
**Vibe:** Technical, cinematic, secure, slightly brutalist but refined.

### Layout (Split Panel — Asymmetric Grid)

```
┌──────────────────────────────────────────────────────────────────────┐
│  ⌬ NeuroNode                                           ⟳ Refresh    │
├────────────┬─────────────────────────────────────────────────────────┤
│            │  ┌───────────────────────────────────────────────────┐  │
│ [ 🔍     ] │  │  ⚡ sreenivaas-laptop          [🔒 AES-256-GCM]   │  │
│            │  │     192.168.1.105  •  Connected                   │  │
│ ── ACTIVE  │  └───────────────────────────────────────────────────┘  │
│            │                                                         │
│ ● My Node  │   ┌──────────────────────────┐                          │
│   10.235.  │   │ Initiating secure mesh...│  10:30 AM                │
│   110.112  │   └──────────────────────────┘                          │
│            │                                                         │
│ ● s-laptop │                   ┌──────────────────────────────┐      │
│   192.168. │                   │ 📎 project_payload.tar.gz    │ 10:31│
│   1.105    │                   │ 2.4 MB  [████████--] 80%     │      │
│            │                   │ ✅ SHA-256 Verified           │      │
│ ● new-node │                   └──────────────────────────────┘      │
│   192.168. │                                                         │
│   1.110    │                   ┌──────────────────────────────┐      │
│            │                   │ 📋 Clipboard sequence synced │ 10:32│
│ ── OFFLINE │                   └──────────────────────────────┘      │
│            │                                                         │
│ ○ wrk-desk │                                                         │
│   2h ago   │                                                         │
│            ├─────────────────────────────────────────────────────────┤
│            │  📎  📋  │ Enter command/message...           │  [ ➤ ]  │
└────────────┴─────────────────────────────────────────────────────────┘
```

### Design System (UI/UX Pro Max)

**1. Typography (Anti-Generic)**
- **Heading/Display Font:** `Clash Display` or `Cabinet Grotesk` (Bold, structural, slightly brutalist)
- **Body Font:** `Satoshi` or `Plus Jakarta Sans` (Highly legible, modern geometric)
- **Data/Code Font:** `JetBrains Mono` (For IPs, hashes, and technical data)
- *Note: Avoid Inter/Roboto. Use variable fonts for precise weight control.*

**2. Color Palette (Cyber Glass)**
- **Base Background:** `#05050A` (Deepest void black) with a subtle animated grain overlay.
- **Surface (Glass):** `rgba(255, 255, 255, 0.03)` with `backdrop-filter: blur(16px)`
- **Surface Border:** `rgba(255, 255, 255, 0.08)` (1px solid, sharp edges)
- **Primary Accent:** `#00F0FF` (Electric Cyan) — For active states, progress bars.
- **Secondary Accent:** `#7000FF` (Deep Neon Purple) — For encryption badges and system messages.
- **Text Primary:** `#F8FAFC` (High contrast, crisp white)
- **Text Muted:** `#64748B` (Cool gray for timestamps, IPs)

**3. Spatial Composition & Shapes**
- **Border Radius:** Mixed. Sharp corners (`2px`) for technical containers (chat input, sidebars), mixed with slightly rounded corners (`8px`) for inner content like message bubbles. Avoid bubbly/pill shapes.
- **Spacing:** Strict 8dp grid (8, 16, 24, 32, 48). Generous padding inside glass panels, but tight technical density for data grids.

**4. Motion & Micro-interactions (Remotion Timing Principles)**
- **Separation of Concerns:** Separate timing (duration/easing) from mapping (the visual CSS values being animated). Maintain standardized progress values (0 to 1) for coordinated staggered animations.
- **Enter/Exit Asymmetry:** Elements arrive with momentum and leave with gravity.
  - *Entrance:* Use a crisp ease-out curve (`cubic-bezier(0.16, 1, 0.3, 1)`) for staggered fade-ups with a slight scale (`0.98` -> `1.0`). Starts fast, decelerates into place.
  - *Exit:* Use an ease-in curve (`cubic-bezier(0.5, 0, 1, 1)`) so elements accelerate away smoothly.
- **Hover States:** Instead of just changing color, glow the border (e.g., `box-shadow: 0 0 12px rgba(0, 240, 255, 0.3)`) using a balanced ease-in-out curve (`cubic-bezier(0.45, 0, 0.55, 1)`).
- **Press States:** Subtle scale down (`0.97`) to provide physical feedback without layout shifts.
- **Loading:** Minimalist horizontal scanner lines or shimmering text gradients using linear interpolation over a continuous loop.

**5. Background Textures**
- Base layer: Subtle CSS radial gradient meshes (dark blue to black).
- Mid layer: SVG noise/grain texture (`mix-blend-mode: overlay`, `opacity: 0.15`).
- Top layer: Glassmorphic panels catching the light of the gradients behind them.

### Critical UX Rules
- **Accessibility:** Ensure all electric text against dark backgrounds passes the 4.5:1 WCAG contrast ratio. Use `aria-labels` for icon-only buttons (like attachment).
- **Touch Targets:** Minimum 44x44px for all mobile interaction points (attachment, send button, device list items).
- **Forms & Feedback:** Instantly disable the send button during file selection/upload and show a clear progress bar to prevent double-sends.
- **Performance:** Keep animation heavy-lifting on the GPU using `transform` and `opacity` only. Avoid animating `box-shadow` or `backdrop-filter` excessively if it causes frame drops.

---

## Component Specifications

### Sidebar.jsx
- **Polls `/api/devices` every 15 seconds** for device list
- Listens to `connection:status` Socket.IO events for real-time updates
- Search/filter bar at top
- Sections: **ONLINE** (green dots) and **OFFLINE** (gray dots)
- Selected device highlighted with accent color
- "My Device" always pinned at top of Online section
- New/never-connected devices get a subtle "NEW" badge
- Click a device → loads conversation in ChatWindow

### DeviceCard.jsx
- Shows: hostname, IP, connection status dot
- Online = green dot, Offline = gray dot, Connected = blue dot
- Hover effect with subtle glow
- Click → selects device, triggers connect if not already connected
- Shows "last seen: X ago" for offline devices

### DeviceInfo.jsx (Chat Header)
- Device name + IP address
- Connection status indicator (Connected / Connecting / Disconnected)
- 🔒 Encryption badge (purple, appears after ECDH handshake)
- Disconnect button (right side)
- Subtle glassmorphism background

### ChatWindow.jsx
- **On mount:** fetches history from `GET /api/chat/history/:ip`
- **Real-time:** listens to `chat:message` Socket.IO events
- Auto-scrolls to bottom on new messages
- Groups messages by date (e.g., "Today", "Yesterday")
- Sent messages = right-aligned, accent-colored
- Received messages = left-aligned, darker card
- Empty state: "Select a device to start chatting" illustration

### MessageBubble.jsx
Three variants based on message type:
1. **Chat** — text content, timestamp, sent/received alignment
2. **File** — filename, size, progress bar (during transfer), download button (after complete), SHA-256 badge
3. **Clipboard** — clipboard icon, synced text, timestamp

### ChatInput.jsx
- Text input with auto-resize
- 📎 Attach button → opens file picker (supports multiple files)
- 📋 Clipboard button → sends current clipboard content
- ➤ Send button (or Enter key)
- Drag-and-drop file zone on the entire chat area
- Shows selected files as chips before sending

### TransferProgress.jsx
- Animated progress bar with percentage
- Shows filename, file size, speed estimate
- States: Encrypting → Transferring → Verifying → Complete / Failed
- Reusable in both message bubbles and a potential transfers panel

---

## Custom Hooks

### useSocket.js
```js
// Manages Socket.IO connection lifecycle
// Returns: { socket, isConnected }
// Connects to http://localhost:3001
// Handles reconnection automatically
```

### useDevices.js
```js
// Polls /api/devices every 15 seconds
// Merges with real-time connection:status events
// Returns: { onlineDevices, offlineDevices, isLoading, refresh }
```

### useChat.js
```js
// Loads history from /api/chat/history/:ip
// Appends real-time messages from chat:message events
// Returns: { messages, sendMessage, sendClipboard, isLoading }
```

### useTransfer.js
```js
// Handles file upload via /api/transfer/send or send-multiple
// Tracks progress via transfer:progress events
// Returns: { sendFile, sendFiles, activeTransfers, transferHistory }
```

---

## API Service Layer (`api.js`)

```js
import axios from 'axios';

const api = axios.create({
    baseURL: 'http://localhost:3001/api',
    timeout: 30000
});

// Device discovery
export const getDevices = () => api.get('/devices');

// Connection
export const connectToPeer = (ip) => api.post('/connect', { ip });
export const disconnectPeer = (ip) => api.post('/disconnect', { ip });
export const getConnections = () => api.get('/connections');

// Chat
export const sendChat = (ip, text) => api.post('/chat/send', { ip, text });
export const sendClipboard = (ip, text) => api.post('/clipboard/send', { ip, text });
export const broadcastChat = (text) => api.post('/chat/broadcast', { text });
export const getChatHistory = (ip) => api.get(`/chat/history/${ip}`);

// File transfer
export const sendFile = (targetIp, file) => { /* FormData upload */ };
export const sendMultipleFiles = (targetIp, files) => { /* FormData upload */ };
export const getActiveTransfers = () => api.get('/transfer/active');
export const getReceivedFiles = () => api.get('/transfer/received');
export const downloadFile = (id) => api.get(`/transfer/download/${id}`, { responseType: 'blob' });
export const retryTransfer = (id) => api.post(`/transfer/retry/${id}`);
```

---

## Real-Time Event Flow

```
Backend (Socket.IO)                     Frontend (React)
───────────────────                     ────────────────
connection:status     ──────────►       Update device card dot color
encryption:ready      ──────────►       Show 🔒 badge in DeviceInfo
chat:message          ──────────►       Append to ChatWindow + notification
transfer:progress     ──────────►       Update progress bar in MessageBubble
transfer:complete     ──────────►       Show ✅/❌ + download button
reconnect:failed      ──────────►       Show warning toast
```

---

## Responsive Design

| Breakpoint | Layout |
|---|---|
| Desktop (≥1024px) | Side-by-side: Sidebar (300px) + Chat (fill) |
| Tablet (768–1023px) | Sidebar collapses to icon-only (60px), expandable |
| Mobile (<768px) | Full-screen toggle: Sidebar view ↔ Chat view |

---

## Animations & Micro-Interactions

- **Message appear:** Slide up + fade in (150ms)
- **Device card hover:** Subtle scale(1.02) + glow
- **Connection status change:** Dot color transition (250ms)
- **File progress:** Smooth width transition on progress bar
- **Encryption badge:** Subtle pulse animation on first appear
- **Send button:** Scale bounce on click
- **Sidebar toggle (mobile):** Slide from left (200ms ease-out)

---

## Vite Configuration

```js
// vite.config.js
export default defineConfig({
    plugins: [react()],
    server: {
        port: 5173,
        proxy: {
            '/api': 'http://localhost:3001',
            '/socket.io': {
                target: 'http://localhost:3001',
                ws: true
            }
        }
    }
});
```

---

## NPM Dependencies

```json
{
  "dependencies": {
    "react": "^19.x",
    "react-dom": "^19.x",
    "socket.io-client": "^4.x",
    "axios": "^1.x",
    "lucide-react": "^0.x"
  },
  "devDependencies": {
    "@vitejs/plugin-react": "^4.x",
    "vite": "^6.x"
  }
}
```

---

## Implementation Order

1. **Scaffold** — `npx create-vite@latest client --template react`
2. **Design system** — `App.css` with all CSS custom properties
3. **API layer** — `services/api.js` + `hooks/useSocket.js`
4. **Sidebar** — Device list with polling + real-time updates
5. **Chat window** — Message history + real-time messages
6. **Chat input** — Text + file upload + clipboard
7. **File transfer UI** — Progress bars + integrity badges
8. **Device info header** — Connection status + encryption badge
9. **Responsive layout** — Mobile/tablet breakpoints
10. **Polish** — Animations, empty states, error handling

---

## Verification Plan

### Browser Testing
- Open `http://localhost:5173`
- Verify device list loads (should show "My Device")
- Click a device → connect → verify 🔒 encryption badge appears
- Send a chat message → verify it appears in the conversation
- Attach and send a file → verify progress bar + SHA-256 badge
- Refresh page → verify chat history persists from DB
- Test on mobile viewport → verify responsive layout

### Cross-Device Testing
- Run backend on two machines on same LAN
- Open frontend on both
- Verify bidirectional chat, file transfer, and clipboard sync
