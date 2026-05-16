"""
Synthetic Training Data Generator for NeuroNode ST-GNN

Generates realistic multi-IP network traffic data directly as JSONL,
without needing the live server. This produces proper graph-ready data
with distinct source/destination IPs for the ST-GNN anomaly detector.

Usage:
    python generate_synthetic_data.py [--output data/traffic_log.jsonl]
    python generate_synthetic_data.py --duration 300 --nodes 8
"""

import json
import os
import random
import math
import argparse
from datetime import datetime, timedelta

# ─── SIMULATED NETWORK ──────────────────────────────────────────────────────

DEFAULT_NODES = [
    "192.168.1.10",  # Server/hub
    "192.168.1.20",  # Laptop A
    "192.168.1.30",  # Laptop B
    "192.168.1.40",  # Phone A
    "192.168.1.50",  # Phone B
    "192.168.1.60",  # Desktop
    "192.168.1.70",  # Tablet
    "192.168.1.80",  # Laptop C
]

NORMAL_EVENT_TYPES = ["chat", "clipboard", "ping", "connect", "disconnect"]
FILE_EXTENSIONS_SAFE = [".pdf", ".png", ".jpg", ".docx", ".txt", ".mp3", ".zip"]
FILE_EXTENSIONS_DANGEROUS = [".exe", ".bat", ".ps1", ".cmd", ".vbs", ".scr", ".msi"]

# ─── ENTROPY CALCULATOR ─────────────────────────────────────────────────────

def compute_entropy(size, is_encrypted=False):
    """Simulate Shannon entropy based on payload characteristics."""
    if size == 0:
        return 0.0
    if is_encrypted:
        return round(random.uniform(7.5, 8.0), 2)  # High entropy = encrypted/random
    return round(random.uniform(1.5, 5.0), 2)  # Normal text entropy


# ─── NORMAL TRAFFIC GENERATOR ───────────────────────────────────────────────

def generate_normal_traffic(nodes, start_time, duration_seconds, events_per_second=2.0):
    """Generate realistic normal P2P chat traffic."""
    events = []
    current_time = start_time
    end_time = start_time + timedelta(seconds=duration_seconds)

    while current_time < end_time:
        # Random delay between events (Poisson-like)
        delay = random.expovariate(events_per_second)
        current_time += timedelta(seconds=delay)
        if current_time >= end_time:
            break

        src = random.choice(nodes)
        dst = random.choice([n for n in nodes if n != src])
        event_type = random.choices(
            NORMAL_EVENT_TYPES,
            weights=[50, 10, 15, 10, 15],
            k=1
        )[0]

        payload_size = 0
        entropy = None
        file_ext = None
        frequency = round(random.uniform(0.1, 3.0), 2)

        if event_type == "chat":
            payload_size = random.randint(10, 500)
            entropy = compute_entropy(payload_size)
        elif event_type == "clipboard":
            payload_size = random.randint(5, 2000)
            entropy = compute_entropy(payload_size)
        elif event_type == "ping":
            payload_size = random.randint(32, 64)

        events.append({
            "sourceIp": src,
            "destIp": dst,
            "eventType": event_type,
            "payloadSize": payload_size,
            "fileExtension": file_ext,
            "entropy": entropy,
            "frequency": frequency,
            "isAnomalous": False,
            "anomalyType": None,
            "timestamp": current_time.isoformat() + "Z"
        })

    # Add some normal file transfers
    for _ in range(random.randint(3, 8)):
        t = start_time + timedelta(seconds=random.uniform(10, duration_seconds - 10))
        src = random.choice(nodes)
        dst = random.choice([n for n in nodes if n != src])
        ext = random.choice(FILE_EXTENSIONS_SAFE)
        file_size = random.randint(1024, 500000)

        for phase in ["file_start", "file_chunk", "file_chunk", "file_end"]:
            events.append({
                "sourceIp": src,
                "destIp": dst,
                "eventType": phase,
                "payloadSize": file_size // 4 if phase == "file_chunk" else file_size,
                "fileExtension": ext,
                "entropy": compute_entropy(file_size // 4),
                "frequency": round(random.uniform(0.5, 2.0), 2),
                "isAnomalous": False,
                "anomalyType": None,
                "timestamp": t.isoformat() + "Z"
            })
            t += timedelta(seconds=random.uniform(0.1, 1.0))

    return events


# ─── ATTACK GENERATORS ──────────────────────────────────────────────────────

def generate_worm_attack(nodes, attacker_ip, start_time, duration_seconds):
    """
    Worm: One node rapidly spreads files to ALL other nodes.
    High message rate, many peers contacted, dangerous file extensions.
    """
    events = []
    targets = [n for n in nodes if n != attacker_ip]
    current_time = start_time
    end_time = start_time + timedelta(seconds=duration_seconds)

    while current_time < end_time:
        target = random.choice(targets)
        ext = random.choice(FILE_EXTENSIONS_DANGEROUS)
        file_size = random.randint(50000, 500000)
        freq = round(random.uniform(15.0, 50.0), 2)

        for phase in ["file_start", "file_chunk", "file_end"]:
            events.append({
                "sourceIp": attacker_ip,
                "destIp": target,
                "eventType": phase,
                "payloadSize": file_size,
                "fileExtension": ext,
                "entropy": compute_entropy(file_size, is_encrypted=True),
                "frequency": freq,
                "isAnomalous": True,
                "anomalyType": "worm",
                "timestamp": current_time.isoformat() + "Z"
            })
            current_time += timedelta(seconds=random.uniform(0.02, 0.1))

        # Small delay between file batches
        current_time += timedelta(seconds=random.uniform(0.1, 0.5))

    return events


def generate_stealth_exfiltration(nodes, attacker_ip, target_ip, start_time, duration_seconds):
    """
    Stealth exfiltration: Normal-looking traffic that gradually increases
    payload size and entropy. Data goes to a single target (C2 server).
    """
    events = []
    current_time = start_time
    end_time = start_time + timedelta(seconds=duration_seconds)

    phase_duration = duration_seconds / 3

    while current_time < end_time:
        elapsed = (current_time - start_time).total_seconds()
        phase = int(elapsed / phase_duration)

        if phase == 0:
            # Phase 1: Normal looking chat
            payload_size = random.randint(50, 300)
            entropy = compute_entropy(payload_size)
            event_type = "chat"
            delay = random.uniform(1.0, 3.0)
        elif phase == 1:
            # Phase 2: Larger payloads, higher entropy
            payload_size = random.randint(5000, 50000)
            entropy = round(random.uniform(6.0, 7.5), 2)
            event_type = random.choice(["chat", "clipboard"])
            delay = random.uniform(0.5, 1.5)
        else:
            # Phase 3: Full exfiltration - huge payloads, max entropy
            payload_size = random.randint(100000, 2000000)
            entropy = round(random.uniform(7.5, 8.0), 2)
            event_type = random.choice(["file_chunk", "file_start", "file_end"])
            delay = random.uniform(0.1, 0.5)

        events.append({
            "sourceIp": attacker_ip,
            "destIp": target_ip,
            "eventType": event_type,
            "payloadSize": payload_size,
            "fileExtension": None,
            "entropy": entropy,
            "frequency": round(1.0 / delay, 2),
            "isAnomalous": True,
            "anomalyType": "exfiltration",
            "timestamp": current_time.isoformat() + "Z"
        })

        current_time += timedelta(seconds=delay)

    return events


def generate_ddos_attack(nodes, attacker_ip, target_ip, start_time, duration_seconds):
    """
    DDoS: Massive flood of connect/disconnect events from one IP to one target.
    Extremely high frequency, zero meaningful payload.
    """
    events = []
    current_time = start_time
    end_time = start_time + timedelta(seconds=duration_seconds)

    while current_time < end_time:
        event_type = random.choice(["connect", "disconnect", "ping"])
        freq = round(random.uniform(30.0, 100.0), 2)

        events.append({
            "sourceIp": attacker_ip,
            "destIp": target_ip,
            "eventType": event_type,
            "payloadSize": random.randint(0, 64),
            "fileExtension": None,
            "entropy": None,
            "frequency": freq,
            "isAnomalous": True,
            "anomalyType": "ddos",
            "timestamp": current_time.isoformat() + "Z"
        })

        # Very fast — 10-50 events per second
        current_time += timedelta(seconds=random.uniform(0.02, 0.1))

    return events


# ─── MAIN ────────────────────────────────────────────────────────────────────

def generate_dataset(output_path, label_path, duration=600, num_nodes=8, seed=42):
    """Generate a complete training dataset with normal + attack sessions."""
    random.seed(seed)

    nodes = DEFAULT_NODES[:num_nodes]
    all_events = []
    malicious_ips = set()

    base_time = datetime(2026, 5, 15, 10, 0, 0)

    print("=" * 60)
    print("  NeuroNode Synthetic Training Data Generator")
    print(f"  Nodes: {len(nodes)}")
    print(f"  Duration: {duration}s")
    print("=" * 60)

    # ─── Session 1: Normal baseline (first 40% of time) ────────────────────
    normal_duration = int(duration * 0.4)
    print(f"\n> Generating normal traffic ({normal_duration}s)...")
    normal_events = generate_normal_traffic(nodes, base_time, normal_duration, events_per_second=3.0)
    all_events.extend(normal_events)
    print(f"  Generated {len(normal_events)} normal events")

    # ─── Session 2: Worm attack (next 15%) ─────────────────────────────────
    worm_start = base_time + timedelta(seconds=normal_duration)
    worm_duration = int(duration * 0.15)
    worm_attacker = nodes[2]  # .30
    malicious_ips.add(worm_attacker)
    print(f"\n> Generating WORM attack from {worm_attacker} ({worm_duration}s)...")

    # Keep normal traffic running during attack
    bg_normal = generate_normal_traffic(
        [n for n in nodes if n != worm_attacker],
        worm_start, worm_duration, events_per_second=1.5
    )
    worm_events = generate_worm_attack(nodes, worm_attacker, worm_start, worm_duration)
    all_events.extend(bg_normal)
    all_events.extend(worm_events)
    print(f"  Generated {len(worm_events)} worm events + {len(bg_normal)} background")

    # ─── Session 3: Normal recovery (next 10%) ─────────────────────────────
    recovery_start = worm_start + timedelta(seconds=worm_duration)
    recovery_duration = int(duration * 0.1)
    print(f"\n> Generating recovery period ({recovery_duration}s)...")
    recovery = generate_normal_traffic(nodes, recovery_start, recovery_duration, events_per_second=2.0)
    all_events.extend(recovery)
    print(f"  Generated {len(recovery)} normal events")

    # ─── Session 4: Stealth exfiltration (next 15%) ─────────────────────────
    exfil_start = recovery_start + timedelta(seconds=recovery_duration)
    exfil_duration = int(duration * 0.15)
    exfil_attacker = nodes[4]  # .50
    exfil_target = nodes[0]    # .10 (server)
    malicious_ips.add(exfil_attacker)
    print(f"\n> Generating STEALTH EXFILTRATION from {exfil_attacker} -> {exfil_target} ({exfil_duration}s)...")

    bg_normal2 = generate_normal_traffic(
        [n for n in nodes if n != exfil_attacker],
        exfil_start, exfil_duration, events_per_second=1.5
    )
    exfil_events = generate_stealth_exfiltration(nodes, exfil_attacker, exfil_target, exfil_start, exfil_duration)
    all_events.extend(bg_normal2)
    all_events.extend(exfil_events)
    print(f"  Generated {len(exfil_events)} exfiltration events + {len(bg_normal2)} background")

    # ─── Session 5: Normal period (next 5%) ────────────────────────────────
    calm_start = exfil_start + timedelta(seconds=exfil_duration)
    calm_duration = int(duration * 0.05)
    calm = generate_normal_traffic(nodes, calm_start, calm_duration, events_per_second=2.0)
    all_events.extend(calm)

    # ─── Session 6: DDoS attack (last 15%) ─────────────────────────────────
    ddos_start = calm_start + timedelta(seconds=calm_duration)
    ddos_duration = int(duration * 0.15)
    ddos_attacker = nodes[6]  # .70
    ddos_target = nodes[0]    # .10 (server)
    malicious_ips.add(ddos_attacker)
    print(f"\n> Generating DDoS attack from {ddos_attacker} -> {ddos_target} ({ddos_duration}s)...")

    bg_normal3 = generate_normal_traffic(
        [n for n in nodes if n != ddos_attacker],
        ddos_start, ddos_duration, events_per_second=1.0
    )
    ddos_events = generate_ddos_attack(nodes, ddos_attacker, ddos_target, ddos_start, ddos_duration)
    all_events.extend(bg_normal3)
    all_events.extend(ddos_events)
    print(f"  Generated {len(ddos_events)} DDoS events + {len(bg_normal3)} background")

    # ─── Sort by timestamp and write ────────────────────────────────────────
    all_events.sort(key=lambda e: e["timestamp"])

    os.makedirs(os.path.dirname(output_path), exist_ok=True)
    with open(output_path, 'w') as f:
        for event in all_events:
            f.write(json.dumps(event) + '\n')

    # Write labels
    labels = {
        "malicious_ips": list(malicious_ips),
        "attack_sessions": [
            {"type": "worm", "attacker": worm_attacker, "start": str(worm_start), "duration": worm_duration},
            {"type": "exfiltration", "attacker": exfil_attacker, "target": exfil_target, "start": str(exfil_start), "duration": exfil_duration},
            {"type": "ddos", "attacker": ddos_attacker, "target": ddos_target, "start": str(ddos_start), "duration": ddos_duration},
        ],
        "total_nodes": len(nodes),
        "node_ips": nodes
    }
    with open(label_path, 'w') as f:
        json.dump(labels, f, indent=2)

    # ─── Summary ────────────────────────────────────────────────────────────
    normal_count = sum(1 for e in all_events if not e["isAnomalous"])
    attack_count = sum(1 for e in all_events if e["isAnomalous"])
    unique_ips = set()
    for e in all_events:
        unique_ips.add(e["sourceIp"])
        if e["destIp"]:
            unique_ips.add(e["destIp"])

    print("\n" + "=" * 60)
    print("  DATASET SUMMARY")
    print("=" * 60)
    print(f"  Total events:     {len(all_events):,}")
    print(f"  Normal events:    {normal_count:,} ({normal_count/len(all_events)*100:.1f}%)")
    print(f"  Attack events:    {attack_count:,} ({attack_count/len(all_events)*100:.1f}%)")
    print(f"  Unique IPs:       {len(unique_ips)}")
    print(f"  Malicious IPs:    {malicious_ips}")
    print(f"  Output:           {output_path}")
    print(f"  Labels:           {label_path}")
    print("=" * 60)

    return all_events, labels


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description='Generate synthetic training data for ST-GNN')
    parser.add_argument('--output', default='data/traffic_log.jsonl', help='Output JSONL file')
    parser.add_argument('--labels', default='data/labels.json', help='Labels JSON file')
    parser.add_argument('--duration', type=int, default=600, help='Total simulation duration in seconds')
    parser.add_argument('--nodes', type=int, default=8, help='Number of simulated network nodes')
    parser.add_argument('--seed', type=int, default=42, help='Random seed')

    args = parser.parse_args()

    output_path = os.path.join(os.path.dirname(os.path.abspath(__file__)), args.output)
    label_path = os.path.join(os.path.dirname(os.path.abspath(__file__)), args.labels)

    generate_dataset(output_path, label_path, args.duration, args.nodes, args.seed)
