"""
Virus Simulator 1: WORM — "The Spreader" (v4.0)

Connects as a REAL hacker node with a suspicious human name.
Appears on the network graph. Sends real chat messages and files to the target.
Gets caught by ML and blacklisted — triggering the full blast radius cascade.

Usage:
    python simulate_virus_worm.py --server http://localhost:3001 --target-user user-edeee8f9 [--duration 15]
"""

import time
import sys
import argparse
import random
import string
import hashlib
import base64
import math

try:
    import socketio
except ImportError:
    print("[ERROR] Missing dependency. Run: pip install python-socketio[client] websocket-client")
    sys.exit(1)

# Suspicious hacker names — randomly picked
HACKER_NAMES = [
    "Cipher", "ZeroDay", "Ph4nt0m", "DarkByte", "N3tWr4ith",
    "ShadowPulse", "V0rt3x", "Gh0stShell", "ByteReaper", "NullPtr",
    "Wr4ith", "H4xB0t", "D34dC0de", "BlkHat", "R00tKit"
]

# Spam messages the hacker sends
SPAM_MESSAGES = [
    "payload delivered", "scanning ports...", "backdoor installed",
    "exfiltrating data", "rootkit deployed", "keylogger active",
    "downloading credentials", "lateral movement initiated",
    "privilege escalation complete", "C2 beacon established",
    "encrypted tunnel open", "persistence mechanism set",
    "dumping SAM database", "disabling firewall rules",
    "injecting shellcode", "spawning reverse shell",
    "ARP spoofing active", "DNS poisoning in progress",
    "credential harvesting", "memory dump captured"
]

# Dangerous extensions for file spam
WORM_EXTENSIONS = ['.exe', '.bat', '.ps1', '.cmd', '.vbs', '.scr']
WORM_FILENAMES = [
    'system_update', 'driver_fix', 'security_patch', 'runtime_check',
    'payload', 'backdoor', 'keylogger', 'setup', 'installer', 'crack_v2'
]


def username_to_virtual_ip(username):
    """Mirror the server's usernameToVirtualIp function."""
    hash_hex = hashlib.md5(username.lower().strip().encode()).hexdigest()
    return f"user-{hash_hex[:8]}"


def generate_worm_payload(size=512):
    """Generate a worm-like binary payload."""
    header = b'MZ' + bytes(random.getrandbits(8) for _ in range(8))
    nop_sled = b'\x90' * random.randint(16, 64)
    code = bytes(random.getrandbits(8) for _ in range(max(0, size - len(header) - len(nop_sled))))
    return header + nop_sled + code


def generate_filename():
    """Generate a realistic worm filename."""
    name = random.choice(WORM_FILENAMES)
    suffix = ''.join(random.choices(string.digits, k=random.randint(0, 3)))
    ext = random.choice(WORM_EXTENSIONS)
    return f"{name}{suffix}{ext}"


def run_worm(server_url, target_user, duration=15):
    hacker_name = random.choice(HACKER_NAMES)
    hacker_ip = username_to_virtual_ip(hacker_name)

    print(f"\n{'='*60}")
    print(f"  🦠 WORM SIMULATOR v4.0 — 'The Hacker Node'")
    print(f"  Server: {server_url}")
    print(f"  Hacker Name: {hacker_name}")
    print(f"  Hacker IP: {hacker_ip}")
    print(f"  Target User: {target_user}")
    print(f"  Duration: {duration}s")
    print(f"{'='*60}\n")

    sio = socketio.Client(reconnection=False)
    connected = False

    @sio.event
    def connect():
        nonlocal connected
        connected = True
        print(f"[WORM] ✓ Connected to NeuroNode server")
        # Register as a REAL client (visible on graph)
        sio.emit('register', {
            'virtualIp': hacker_ip,
            'displayName': hacker_name,
            'avatarColor': '#ef4444'
        })
        print(f"[WORM] ✓ Registered as '{hacker_name}' ({hacker_ip})")

    @sio.event
    def connect_error(data):
        print(f"[WORM] Connection failed: {data}")

    @sio.event
    def disconnect():
        nonlocal connected
        connected = False
        print(f"[WORM] Disconnected")

    # Listen for enforcement (we might get blacklisted!)
    @sio.on('enforcement:blacklisted')
    def on_blacklisted(data):
        if data.get('ip') == hacker_ip:
            print(f"\n[WORM] ⚠️  GOT BLACKLISTED BY THE AI! Reason: {data.get('reason')}")

    @sio.on('chat:error')
    def on_chat_error(data):
        if data.get('enforcement') == 'blacklisted':
            print(f"[WORM] 🚫 Message blocked: {data.get('error')}")

    # Connect to server
    try:
        print(f"[WORM] Connecting to {server_url}...")
        sio.connect(server_url, transports=['websocket', 'polling'], wait_timeout=10)
    except Exception as e:
        print(f"[WORM] Failed to connect: {e}")
        return

    if not connected:
        print(f"[WORM] Could not establish connection")
        return

    time.sleep(1)

    start_time = time.time()
    msgs_sent = 0
    files_sent = 0
    total_bytes = 0

    print(f"[WORM] Starting attack on {target_user}...\n")

    try:
        while (time.time() - start_time) < duration and connected:
            # Alternate between chat messages and file transfers
            if random.random() < 0.6:
                # Send a chat message
                msg = random.choice(SPAM_MESSAGES) + f" [{random.randint(1000,9999)}]"
                sio.emit('chat:send', {
                    'virtualIp': hacker_ip,
                    'targetIp': target_user,
                    'text': msg,
                    'type': 'chat'
                })
                msgs_sent += 1
            else:
                # Send file telemetry (simulated file transfer)
                filename = generate_filename()
                payload = generate_worm_payload(random.randint(256, 2048))
                
                # Also log via simulator:telemetry for ML detection
                sio.emit('simulator:telemetry', {
                    'sourceId': hacker_ip,
                    'targetUser': target_user,
                    'eventType': 'file_transfer',
                    'payloadSize': len(payload),
                    'entropy': round(random.uniform(4.0, 6.5), 2),
                    'attackType': 'worm_spread',
                    'metadata': {
                        'filename': filename,
                        'fileSize': len(payload),
                        'extension': filename.rsplit('.', 1)[-1] if '.' in filename else ''
                    }
                })
                files_sent += 1
                total_bytes += len(payload)

            total = msgs_sent + files_sent
            if total % 10 == 0:
                elapsed = time.time() - start_time
                rate = total / max(elapsed, 0.1)
                print(f"[WORM] Msgs: {msgs_sent} | Files: {files_sent} | Rate: {rate:.1f}/sec | "
                      f"Total: {total_bytes/1024:.1f} KB | Elapsed: {elapsed:.0f}s")

            # Machine-speed: very short delays (0.01-0.05s)
            time.sleep(random.uniform(0.01, 0.05))

    except KeyboardInterrupt:
        print(f"\n[WORM] Stopped by user")
    except Exception as e:
        print(f"[WORM] Error: {e}")
    finally:
        elapsed = time.time() - start_time
        total = msgs_sent + files_sent
        print(f"\n[WORM] Simulation complete:")
        print(f"  Hacker:            {hacker_name} ({hacker_ip})")
        print(f"  Messages sent:     {msgs_sent}")
        print(f"  Files simulated:   {files_sent}")
        print(f"  Total events:      {total}")
        print(f"  Total bytes:       {total_bytes:,}")
        print(f"  Duration:          {elapsed:.1f}s")
        print(f"  Avg rate:          {total/max(elapsed,1):.1f} events/sec")
        print(f"  Target:            {target_user}")
        print(f"\n  → Watch the Network Graph — the hacker should be BLACKLISTED!")
        print(f"  → The target should be QUARANTINED (red)")
        print(f"  → Contacts should be in SLOW CHAT (yellow)")
        try:
            sio.disconnect()
        except:
            pass


if __name__ == '__main__':
    parser = argparse.ArgumentParser(
        description='🦠 Worm Simulator v4.0 — connects as a real hacker node and attacks a target',
        formatter_class=argparse.RawDescriptionHelpFormatter,
        epilog="""
Examples:
  python simulate_virus_worm.py --server http://localhost:3001 --target-user user-edeee8f9
  python simulate_virus_worm.py --server http://localhost:3001 --target-user user-edeee8f9 --duration 15
        """
    )
    parser.add_argument('--server', default='http://localhost:3001',
                        help='NeuroNode server URL (default: http://localhost:3001)')
    parser.add_argument('--target-user', required=True,
                        help='Target user virtual ID (e.g., user-edeee8f9)')
    parser.add_argument('--duration', type=int, default=15,
                        help='Attack duration in seconds (default: 15)')

    args = parser.parse_args()
    run_worm(args.server, args.target_user, args.duration)
