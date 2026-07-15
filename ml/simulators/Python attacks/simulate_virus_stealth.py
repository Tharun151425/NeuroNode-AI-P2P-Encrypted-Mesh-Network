"""
Virus Simulator 2: STEALTH EXFILTRATOR — "The Data Thief"

Simulates an Advanced Persistent Threat (APT) that:
- Connects normally and sends legitimate-looking chat messages
- After a "blending in" period, starts exfiltrating large data blobs
- Sends very large high-entropy payloads at irregular intervals
- Targets a specific virtual user UUID (e.g., user-624c4607)
- Designed to evade rate-based detection while triggering entropy-based detection

Usage:
    python simulate_virus_stealth.py --server http://localhost:3001 --target-user user-624c4607 [--duration 120]

Prerequisites:
    pip install python-socketio[client] websocket-client
"""

import time
import sys
import argparse
import random
import os
import math

try:
    import socketio
except ImportError:
    print("[ERROR] Missing dependency. Run: pip install python-socketio[client] websocket-client")
    sys.exit(1)

# Normal-looking chat messages for the "blending in" phase
NORMAL_MESSAGES = [
    "hey, how's it going?",
    "did you finish the project?",
    "meeting at 3pm today",
    "can you share the notes?",
    "sounds good, let me check",
    "yeah I'll be there",
    "let me look into that",
    "sure, one moment",
    "thanks for the update",
    "got it, will do",
    "hey are you available?",
    "can we discuss the presentation?",
    "I'll send the files later",
    "no worries, take your time",
    "great work on that report"
]

# Disguised filenames for exfiltration
EXFIL_FILENAMES = [
    'backup_2024_Q4.dat',
    'database_export.sql.gz',
    'user_records_encrypted.bin',
    'financial_report_final.xlsx.enc',
    'credentials_dump.aes',
    'network_config_backup.tar.enc'
]


def compute_entropy(data: bytes) -> float:
    """Compute Shannon entropy of byte data."""
    if not data:
        return 0.0
    freq = {}
    for b in data:
        freq[b] = freq.get(b, 0) + 1
    length = len(data)
    entropy = 0.0
    for count in freq.values():
        p = count / length
        if p > 0:
            entropy -= p * math.log2(p)
    return round(entropy, 2)


def run_stealth(server_url: str, target_user: str, duration: int = 120):
    """
    Execute the stealth exfiltration simulation.

    Behavior:
    1. Connect normally
    2. Phase 1 (30s): Send normal chat-like telemetry every 5-15 seconds
    3. Phase 2 (remaining): Alternate between normal and large exfiltration telemetry
    """
    blend_duration = min(30, duration // 4)

    print(f"\n{'='*60}")
    print(f"  🕵️  STEALTH EXFILTRATOR — 'The Data Thief'")
    print(f"  Server: {server_url}")
    print(f"  Target: {target_user}")
    print(f"  Duration: {duration}s")
    print(f"  Blend-in period: {blend_duration}s")
    print(f"{'='*60}\n")

    sio = socketio.Client(reconnection=False)
    connected = False

    @sio.event
    def connect():
        nonlocal connected
        connected = True
        print(f"[STEALTH] ✓ Connected to NeuroNode server")

    @sio.event
    def disconnect():
        nonlocal connected
        connected = False
        print(f"[STEALTH] Disconnected")

    try:
        print(f"[STEALTH] Connecting to {server_url}...")
        sio.connect(server_url, transports=['websocket', 'polling'], wait_timeout=10)
    except Exception as e:
        print(f"[STEALTH] Failed to connect: {e}")
        return

    if not connected:
        print(f"[STEALTH] Could not establish connection")
        return

    # Register as a stealth simulator
    sio.emit('register', {
        'virtualIp': f'stealth-sim-{random.randint(1000,9999)}',
        'displayName': '🕵️ Stealth Agent',
        'avatarColor': '#8b5cf6'
    })

    time.sleep(1)

    start_time = time.time()
    chat_count = 0
    exfil_count = 0
    total_exfil_bytes = 0

    # Phase 1: Blend in with normal traffic
    print(f"[STEALTH] Phase 1: Blending in with normal traffic...")

    try:
        while (time.time() - start_time) < blend_duration and connected:
            msg = random.choice(NORMAL_MESSAGES)
            sio.emit('simulator:telemetry', {
                'sourceId': 'stealth-sim',
                'targetUser': target_user,
                'eventType': 'chat',
                'payloadSize': len(msg),
                'entropy': 3.5,  # Normal entropy for text
                'attackType': 'normal_chat'  # Looks innocent
            })
            chat_count += 1
            print(f"[STEALTH] Chat ({chat_count}): '{msg}'")
            time.sleep(random.uniform(3, 8))

        # Phase 2: Start exfiltration
        print(f"\n[STEALTH] Phase 2: Starting data exfiltration...")

        next_exfil_time = time.time() + random.uniform(5, 15)

        while (time.time() - start_time) < duration and connected:
            now = time.time()

            if now >= next_exfil_time:
                # Exfiltrate — send large high-entropy payload
                size_bytes = int(random.uniform(0.5, 3.0) * 1024 * 1024)
                fake_data = os.urandom(min(1024, size_bytes))  # Just compute entropy on sample
                entropy = compute_entropy(fake_data)
                filename = random.choice(EXFIL_FILENAMES)

                sio.emit('simulator:telemetry', {
                    'sourceId': 'stealth-sim',
                    'targetUser': target_user,
                    'eventType': 'file_transfer',
                    'payloadSize': size_bytes,
                    'entropy': entropy,
                    'attackType': 'stealth_exfil',
                    'metadata': {
                        'filename': filename,
                        'encrypted': True
                    }
                })

                exfil_count += 1
                total_exfil_bytes += size_bytes
                print(f"[STEALTH] 📤 Exfiltrated: {filename} ({size_bytes/1024/1024:.1f} MB, entropy: {entropy:.2f})")

                # Schedule next at irregular interval (stealthy)
                next_exfil_time = now + random.uniform(15, 40)
            else:
                # Send normal chat to maintain cover
                msg = random.choice(NORMAL_MESSAGES)
                sio.emit('simulator:telemetry', {
                    'sourceId': 'stealth-sim',
                    'targetUser': target_user,
                    'eventType': 'chat',
                    'payloadSize': len(msg),
                    'entropy': 3.5,
                    'attackType': 'normal_chat'
                })
                chat_count += 1
                time.sleep(random.uniform(3, 8))

    except KeyboardInterrupt:
        print(f"\n[STEALTH] Stopped by user")
    except Exception as e:
        print(f"[STEALTH] Error: {e}")
    finally:
        elapsed = time.time() - start_time
        print(f"\n[STEALTH] Simulation complete:")
        print(f"  Chat messages:     {chat_count}")
        print(f"  Files exfiltrated: {exfil_count}")
        print(f"  Total exfil data:  {total_exfil_bytes/1024/1024:.1f} MB")
        print(f"  Duration:          {elapsed:.1f}s")
        print(f"  Target:            {target_user}")
        print(f"\n  → The ST-GNN should detect the high-entropy anomaly in the Network Graph!")
        try:
            sio.disconnect()
        except:
            pass


if __name__ == '__main__':
    parser = argparse.ArgumentParser(
        description='🕵️ Stealth Exfiltrator Simulator — simulates APT data exfiltration targeting a user',
        formatter_class=argparse.RawDescriptionHelpFormatter,
        epilog="""
Examples:
  python simulate_virus_stealth.py --server http://localhost:3001 --target-user user-624c4607
  python simulate_virus_stealth.py --server http://localhost:3001 --target-user user-abc12345 --duration 180
        """
    )
    parser.add_argument('--server', default='http://localhost:3001',
                        help='NeuroNode server URL (default: http://localhost:3001)')
    parser.add_argument('--target-user', required=True,
                        help='Target user virtual ID (e.g., user-624c4607)')
    parser.add_argument('--duration', type=int, default=120,
                        help='Attack duration in seconds (default: 120)')

    args = parser.parse_args()
    run_stealth(args.server, args.target_user, args.duration)
