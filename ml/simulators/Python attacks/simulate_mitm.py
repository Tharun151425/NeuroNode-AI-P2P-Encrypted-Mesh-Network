"""
Virus Simulator 3: MITM — "The Man in the Middle" (v4.0)

Connects as a REAL hacker node with a suspicious human name.
Appears on the network graph. Simulates intercepting and sniffing traffic.
Gets caught by ML and blacklisted — triggering the full blast radius cascade.

Usage:
    python simulate_mitm.py --server http://localhost:3001 --target-user user-edeee8f9 [--duration 15]
"""

import time
import sys
import argparse
import random
import string
import hashlib
import json

try:
    import socketio
except ImportError:
    print("[ERROR] Missing dependency. Run: pip install python-socketio[client] websocket-client")
    sys.exit(1)

HACKER_NAMES = [
    "WireTap", "PacketSniffer", "NetInterceptor", "ProxyG0d", "GhostInTheWire",
    "ManInTheMiddle", "DataThief", "TokenStealer", "SessHijacker", "ARPSp00fer"
]

SPAM_MESSAGES = [
    "sniffing traffic on port 443", "decrypting TLS session...", 
    "downgrading encryption", "injecting malicious script into HTTP response", 
    "capturing session tokens", "redirecting DNS to rogue server",
    "ARP cache poisoning successful", "bypassing HSTS",
    "capturing credentials in plaintext", "intercepting file transfer"
]

def username_to_virtual_ip(username):
    hash_hex = hashlib.md5(username.lower().strip().encode()).hexdigest()
    return f"user-{hash_hex[:8]}"

def run_mitm(server_url, target_user, duration=15):
    hacker_name = random.choice(HACKER_NAMES)
    hacker_ip = username_to_virtual_ip(hacker_name)

    print(f"\n{'='*60}")
    print(f"  🕵️ MITM SIMULATOR v4.0 — 'The Interceptor'")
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
        print(f"[MITM] ✓ Connected to NeuroNode server")
        # Register as a REAL client (visible on graph)
        sio.emit('register', {
            'virtualIp': hacker_ip,
            'displayName': hacker_name,
            'avatarColor': '#8b5cf6'
        })
        print(f"[MITM] ✓ Registered as '{hacker_name}' ({hacker_ip})")

    @sio.event
    def connect_error(data):
        print(f"[MITM] Connection failed: {data}")

    @sio.event
    def disconnect():
        nonlocal connected
        connected = False
        print(f"[MITM] Disconnected")

    @sio.on('enforcement:blacklisted')
    def on_blacklisted(data):
        if data.get('ip') == hacker_ip:
            print(f"\n[MITM] ⚠️  GOT BLACKLISTED BY THE AI! Reason: {data.get('reason')}")

    @sio.on('chat:error')
    def on_chat_error(data):
        if data.get('enforcement') == 'blacklisted':
            print(f"[MITM] 🚫 Action blocked: {data.get('error')}")

    try:
        print(f"[MITM] Connecting to {server_url}...")
        sio.connect(server_url, transports=['websocket', 'polling'], wait_timeout=10)
    except Exception as e:
        print(f"[MITM] Failed to connect: {e}")
        return

    if not connected:
        print(f"[MITM] Could not establish connection")
        return

    time.sleep(1)

    start_time = time.time()
    events_sent = 0

    print(f"[MITM] Starting attack on {target_user}...\n")

    try:
        while (time.time() - start_time) < duration and connected:
            if random.random() < 0.5:
                # Send a chat message
                msg = random.choice(SPAM_MESSAGES) + f" [SessID:{random.randint(1000,9999)}]"
                sio.emit('chat:send', {
                    'virtualIp': hacker_ip,
                    'targetIp': target_user,
                    'text': msg,
                    'type': 'chat'
                })
            else:
                # Simulate MITM interception
                sio.emit('simulator:telemetry', {
                    'sourceId': hacker_ip,
                    'targetUser': target_user,
                    'eventType': 'intercept',
                    'payloadSize': random.randint(1024, 8192),
                    'entropy': round(random.uniform(7.0, 7.9), 2),
                    'attackType': 'mitm_interception',
                    'metadata': {
                        'technique': 'arp_spoofing',
                        'protocol': 'tls_downgrade',
                        'data_captured': True
                    }
                })
            
            events_sent += 1

            if events_sent % 10 == 0:
                elapsed = time.time() - start_time
                rate = events_sent / max(elapsed, 0.1)
                print(f"[MITM] Events: {events_sent} | Rate: {rate:.1f}/sec | Elapsed: {elapsed:.0f}s")

            time.sleep(random.uniform(0.01, 0.05))

    except KeyboardInterrupt:
        print(f"\n[MITM] Stopped by user")
    except Exception as e:
        print(f"[MITM] Error: {e}")
    finally:
        elapsed = time.time() - start_time
        print(f"\n[MITM] Simulation complete:")
        print(f"  Hacker:            {hacker_name} ({hacker_ip})")
        print(f"  Total events:      {events_sent}")
        print(f"  Duration:          {elapsed:.1f}s")
        print(f"  Avg rate:          {events_sent/max(elapsed,1):.1f} events/sec")
        print(f"  Target:            {target_user}")
        print(f"\n  → Watch the Network Graph — the hacker should be BLACKLISTED!")
        print(f"  → The target should be QUARANTINED (red)")
        print(f"  → Contacts should be in SLOW CHAT (yellow)")
        try:
            sio.disconnect()
        except:
            pass

if __name__ == '__main__':
    parser = argparse.ArgumentParser(description='🕵️ MITM Simulator v4.0')
    parser.add_argument('--server', default='http://localhost:3001')
    parser.add_argument('--target-user', required=True)
    parser.add_argument('--duration', type=int, default=15)
    args = parser.parse_args()
    run_mitm(args.server, args.target_user, args.duration)
