"""
Virus Simulator 1: WORM — "The Spreader"

Simulates a network worm that:
- Connects to the NeuroNode Socket.IO server
- Rapidly sends hundreds of malicious file transfer telemetry events
- Targets a specific virtual user UUID (e.g., user-624c4607)
- Generates random binary payloads with low entropy (mimicking packed executables)
- Rate: 50+ events per second (extremely abnormal)

Usage:
    python simulate_virus_worm.py --server localhost:3001 --target-user user-624c4607 [--duration 60]

Prerequisites:
    pip install python-socketio[client] websocket-client
"""

import time
import sys
import argparse
import random
import string
import struct
import base64
import math

try:
    import socketio
except ImportError:
    print("[ERROR] Missing dependency. Run: pip install python-socketio[client] websocket-client")
    sys.exit(1)

# Dangerous extensions the worm uses
WORM_EXTENSIONS = ['.exe', '.bat', '.ps1', '.cmd', '.vbs', '.scr', '.msi', '.com']

# Fake filenames
WORM_FILENAMES = [
    'system_update', 'driver_fix', 'security_patch', 'runtime_check',
    'windows_activator', 'crack_v2', 'keygen', 'setup', 'installer',
    'payload', 'backdoor', 'trojan', 'rootkit', 'keylogger'
]


def generate_worm_payload(size: int = 512) -> bytes:
    """
    Generate a worm-like payload with distinctive byte patterns.
    Real worms have moderate entropy (4.0-6.0).
    """
    header = b'MZ' + struct.pack('<H', random.randint(0, 65535)) * 4
    nop_sled = b'\x90' * random.randint(16, 64)
    code = bytes(random.getrandbits(8) for _ in range(max(0, size - len(header) - len(nop_sled))))
    return header + nop_sled + code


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


def generate_filename() -> str:
    """Generate a realistic worm filename."""
    name = random.choice(WORM_FILENAMES)
    suffix = ''.join(random.choices(string.digits, k=random.randint(0, 3)))
    ext = random.choice(WORM_EXTENSIONS)
    return f"{name}{suffix}{ext}"


def run_worm(server_url: str, target_user: str, duration: int = 60):
    """
    Execute the worm simulation via Socket.IO.

    Behavior:
    1. Connect to the NeuroNode server
    2. Register as a simulated worm client
    3. Flood the server with rapid malicious telemetry events targeting a specific user
    """
    print(f"\n{'='*60}")
    print(f"  🦠 WORM SIMULATOR — 'The Spreader'")
    print(f"  Server: {server_url}")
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
        # Register as a simulator
        sio.emit('register', {
            'virtualIp': f'worm-sim-{random.randint(1000,9999)}',
            'displayName': '🦠 Worm Simulator',
            'avatarColor': '#ef4444'
        })

    @sio.event
    def connect_error(data):
        print(f"[WORM] Connection failed: {data}")

    @sio.event
    def disconnect():
        nonlocal connected
        connected = False
        print(f"[WORM] Disconnected")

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
    files_sent = 0
    bytes_sent = 0

    print(f"[WORM] Starting rapid file spam targeting {target_user}...")

    try:
        while (time.time() - start_time) < duration and connected:
            filename = generate_filename()
            payload = generate_worm_payload(random.randint(256, 2048))
            entropy = compute_entropy(payload)

            # Send malicious telemetry to the server
            sio.emit('simulator:telemetry', {
                'sourceId': f'worm-sim',
                'targetUser': target_user,
                'eventType': 'file_transfer',
                'payloadSize': len(payload),
                'entropy': entropy,
                'attackType': 'worm_spread',
                'metadata': {
                    'filename': filename,
                    'fileSize': len(payload),
                    'extension': filename.rsplit('.', 1)[-1] if '.' in filename else '',
                }
            })

            files_sent += 1
            bytes_sent += len(payload)

            if files_sent % 10 == 0:
                elapsed = time.time() - start_time
                rate = files_sent / max(elapsed, 0.1)
                print(f"[WORM] Files: {files_sent} | Rate: {rate:.1f}/sec | "
                      f"Total: {bytes_sent/1024:.1f} KB | Elapsed: {elapsed:.0f}s")

            # Very short delay to simulate rapid spreading
            time.sleep(random.uniform(0.01, 0.05))

    except KeyboardInterrupt:
        print(f"\n[WORM] Stopped by user")
    except Exception as e:
        print(f"[WORM] Error: {e}")
    finally:
        elapsed = time.time() - start_time
        print(f"\n[WORM] Simulation complete:")
        print(f"  Files simulated:   {files_sent}")
        print(f"  Total bytes:       {bytes_sent:,}")
        print(f"  Duration:          {elapsed:.1f}s")
        print(f"  Avg rate:          {files_sent/max(elapsed,1):.1f} files/sec")
        print(f"  Target:            {target_user}")
        print(f"\n  → Check the Network Graph in NeuroNode UI to see the anomaly score rise!")
        try:
            sio.disconnect()
        except:
            pass


if __name__ == '__main__':
    parser = argparse.ArgumentParser(
        description='🦠 Worm Virus Simulator — sends rapid malicious file telemetry to a target user',
        formatter_class=argparse.RawDescriptionHelpFormatter,
        epilog="""
Examples:
  python simulate_virus_worm.py --server http://localhost:3001 --target-user user-624c4607
  python simulate_virus_worm.py --server http://192.168.1.5:3001 --target-user user-abc12345 --duration 30
        """
    )
    parser.add_argument('--server', default='http://localhost:3001',
                        help='NeuroNode server URL (default: http://localhost:3001)')
    parser.add_argument('--target-user', required=True,
                        help='Target user virtual ID (e.g., user-624c4607). Find it in the sidebar or Network Graph.')
    parser.add_argument('--duration', type=int, default=60,
                        help='Attack duration in seconds (default: 60)')

    args = parser.parse_args()
    run_worm(args.server, args.target_user, args.duration)
