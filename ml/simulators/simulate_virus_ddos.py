"""
Virus Simulator 3: DDoS FLOODER — "The Destroyer"

Simulates a Distributed Denial of Service attack that:
- Connects to the NeuroNode Socket.IO server
- Sends massive volumes of telemetry events targeting a specific user
- Simulates multiple concurrent attack vectors (oversized messages, rapid fire, malformed data)
- Generates extreme traffic that triggers anomaly detection

Usage:
    python simulate_virus_ddos.py --server http://localhost:3001 --target-user user-624c4607 [--duration 60] [--workers 5]

Prerequisites:
    pip install python-socketio[client] websocket-client
"""

import time
import sys
import argparse
import random
import string
import threading
import math

try:
    import socketio
except ImportError:
    print("[ERROR] Missing dependency. Run: pip install python-socketio[client] websocket-client")
    sys.exit(1)


def generate_garbage_payload(size: int = 10240) -> str:
    """Generate a large garbage string."""
    return ''.join(random.choices(string.ascii_letters + string.digits + '!@#$%^&*', k=size))


def compute_entropy(text: str) -> float:
    """Compute Shannon entropy."""
    if not text:
        return 0.0
    freq = {}
    for ch in text:
        freq[ch] = freq.get(ch, 0) + 1
    length = len(text)
    entropy = 0.0
    for count in freq.values():
        p = count / length
        if p > 0:
            entropy -= p * math.log2(p)
    return round(entropy, 2)


class DDoSWorker:
    """Single DDoS attack worker using Socket.IO."""

    def __init__(self, worker_id: int, server_url: str, target_user: str):
        self.id = worker_id
        self.server_url = server_url
        self.target_user = target_user
        self.sio = None
        self.connected = False
        self.messages_sent = 0
        self.bytes_sent = 0
        self.running = False

    def connect(self) -> bool:
        try:
            self.sio = socketio.Client(reconnection=False, logger=False)

            @self.sio.event
            def connect():
                self.connected = True

            @self.sio.event
            def disconnect():
                self.connected = False

            self.sio.connect(self.server_url, transports=['websocket', 'polling'], wait_timeout=5)
            time.sleep(0.5)

            # Register as DDoS simulator
            self.sio.emit('register', {
                'virtualIp': f'ddos-worker-{self.id}-{random.randint(1000,9999)}',
                'displayName': f'💥 DDoS Worker {self.id}',
                'avatarColor': '#ef4444'
            })
            return self.connected
        except Exception:
            return False

    def disconnect(self):
        if self.sio:
            try:
                self.sio.disconnect()
            except:
                pass
        self.connected = False

    def attack_oversized(self):
        """Send massive payload telemetry."""
        for _ in range(random.randint(5, 20)):
            if not self.running or not self.connected:
                break
            payload = generate_garbage_payload(random.randint(5000, 50000))
            self.sio.emit('simulator:telemetry', {
                'sourceId': f'ddos-worker-{self.id}',
                'targetUser': self.target_user,
                'eventType': 'oversized_message',
                'payloadSize': len(payload),
                'entropy': compute_entropy(payload),
                'attackType': 'ddos_oversized'
            })
            self.messages_sent += 1
            self.bytes_sent += len(payload)
            time.sleep(random.uniform(0.01, 0.05))

    def attack_rapid_fire(self):
        """Send rapid small payloads."""
        for _ in range(random.randint(20, 100)):
            if not self.running or not self.connected:
                break
            self.sio.emit('simulator:telemetry', {
                'sourceId': f'ddos-worker-{self.id}',
                'targetUser': self.target_user,
                'eventType': 'rapid_fire',
                'payloadSize': random.randint(100, 500),
                'entropy': random.uniform(3.0, 5.0),
                'attackType': 'ddos_flood'
            })
            self.messages_sent += 1
            self.bytes_sent += 500
            time.sleep(random.uniform(0.001, 0.01))

    def attack_malformed(self):
        """Send malformed data telemetry."""
        for _ in range(random.randint(5, 15)):
            if not self.running or not self.connected:
                break
            self.sio.emit('simulator:telemetry', {
                'sourceId': f'ddos-worker-{self.id}',
                'targetUser': self.target_user,
                'eventType': 'malformed_payload',
                'payloadSize': random.randint(10000, 100000),
                'entropy': random.uniform(1.0, 3.0),
                'attackType': 'ddos_malformed'
            })
            self.messages_sent += 1
            self.bytes_sent += 10000
            time.sleep(random.uniform(0.05, 0.2))

    def run(self, duration: float):
        """Execute a random mix of attack patterns."""
        self.running = True

        if not self.connect():
            print(f"  [Worker {self.id}] Failed to connect")
            return

        print(f"  [Worker {self.id}] Connected, attacking...")

        attacks = [self.attack_oversized, self.attack_rapid_fire, self.attack_malformed]
        start = time.time()

        while (time.time() - start) < duration and self.running:
            attack = random.choice(attacks)
            try:
                attack()
            except Exception:
                if not self.connect():
                    break
            time.sleep(random.uniform(0.1, 0.5))

        self.disconnect()

    def stop(self):
        self.running = False


def run_ddos(server_url: str, target_user: str, duration: int = 60, num_workers: int = 5):
    """
    Execute the DDoS flood simulation with multiple workers.
    """
    print(f"\n{'='*60}")
    print(f"  💥 DDoS FLOODER — 'The Destroyer'")
    print(f"  Server: {server_url}")
    print(f"  Target: {target_user}")
    print(f"  Duration: {duration}s")
    print(f"  Workers: {num_workers}")
    print(f"{'='*60}\n")

    workers = [DDoSWorker(i, server_url, target_user) for i in range(num_workers)]

    print(f"[DDoS] Launching {num_workers} attack workers...")

    start_time = time.time()
    threads = []

    for w in workers:
        t = threading.Thread(target=w.run, args=(duration,), daemon=True)
        t.start()
        threads.append(t)
        time.sleep(0.3)  # Stagger connections

    # Progress monitoring
    try:
        while (time.time() - start_time) < duration:
            time.sleep(5)
            total_msgs = sum(w.messages_sent for w in workers)
            total_bytes = sum(w.bytes_sent for w in workers)
            elapsed = time.time() - start_time
            active = sum(1 for w in workers if w.running and w.connected)
            print(f"[DDoS] {elapsed:.0f}s | Messages: {total_msgs:,} | "
                  f"Data: {total_bytes/1024/1024:.1f} MB | "
                  f"Active: {active}/{num_workers} | "
                  f"Rate: {total_msgs/max(elapsed,1):.0f} msg/s")
    except KeyboardInterrupt:
        print("\n[DDoS] Stopping workers...")
        for w in workers:
            w.stop()

    for t in threads:
        t.join(timeout=3)

    elapsed = time.time() - start_time
    total_msgs = sum(w.messages_sent for w in workers)
    total_bytes = sum(w.bytes_sent for w in workers)

    print(f"\n[DDoS] Simulation complete:")
    print(f"  Total messages:    {total_msgs:,}")
    print(f"  Total data sent:   {total_bytes/1024/1024:.1f} MB")
    print(f"  Duration:          {elapsed:.1f}s")
    print(f"  Avg rate:          {total_msgs/max(elapsed,1):.0f} msg/s")
    print(f"  Target:            {target_user}")
    print(f"\n  → Check the Network Graph to see anomaly score spike!")


if __name__ == '__main__':
    parser = argparse.ArgumentParser(
        description='💥 DDoS Flooder Simulator — floods a target user with massive traffic telemetry',
        formatter_class=argparse.RawDescriptionHelpFormatter,
        epilog="""
Examples:
  python simulate_virus_ddos.py --server http://localhost:3001 --target-user user-624c4607
  python simulate_virus_ddos.py --server http://localhost:3001 --target-user user-abc12345 --duration 30 --workers 10
        """
    )
    parser.add_argument('--server', default='http://localhost:3001',
                        help='NeuroNode server URL (default: http://localhost:3001)')
    parser.add_argument('--target-user', required=True,
                        help='Target user virtual ID (e.g., user-624c4607)')
    parser.add_argument('--duration', type=int, default=60,
                        help='Attack duration in seconds (default: 60)')
    parser.add_argument('--workers', type=int, default=5,
                        help='Number of concurrent attack workers (default: 5)')

    args = parser.parse_args()
    run_ddos(args.server, args.target_user, args.duration, args.workers)
