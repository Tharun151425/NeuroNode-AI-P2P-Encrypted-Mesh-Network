"""
Synthetic Dataset Generator — Creates large-scale realistic network traffic data.

Generates 5 traffic profiles:
    1. Normal users (chat, file sharing, browsing)
    2. Worm attacks (rapid spreading to many peers, file transfers)
    3. DDoS floods (extreme message rate, burst patterns)
    4. Data exfiltration (high entropy, large payloads, few peers)
    5. APT stealth (mixed normal + malicious, connection churn)

Output: traffic_log.jsonl with ground-truth labels for training.

Usage:
    python generate_dataset.py --events 100000 --output ./data/traffic_log.jsonl
"""

import json
import random
import argparse
import os
import math
from datetime import datetime, timedelta
from collections import defaultdict

# ─── IP POOLS ────────────────────────────────────────────────────────────────

NORMAL_IPS = [f"user-{i:04x}" for i in range(50)]       # 50 normal users
WORM_IPS = [f"worm-{i:02d}" for i in range(8)]           # 8 worm attackers
DDOS_IPS = [f"ddos-{i:02d}" for i in range(6)]            # 6 DDoS sources
EXFIL_IPS = [f"exfil-{i:02d}" for i in range(5)]          # 5 exfil agents
APT_IPS = [f"apt-{i:02d}" for i in range(4)]              # 4 APT actors

ALL_MALICIOUS = set(WORM_IPS + DDOS_IPS + EXFIL_IPS + APT_IPS)

EVENT_TYPES = ['chat', 'file_start', 'file_end', 'connect', 'disconnect', 'clipboard', 'ping']
FILE_EXTENSIONS_SAFE = ['.txt', '.pdf', '.jpg', '.png', '.docx', '.mp4', '.zip']
FILE_EXTENSIONS_DANGEROUS = ['.exe', '.bat', '.ps1', '.cmd', '.vbs', '.dll', '.scr']


def generate_normal_event(ip, ts, all_ips):
    """Normal user: low rate, moderate entropy, safe files."""
    dest = random.choice([x for x in all_ips if x != ip]) if random.random() > 0.3 else None
    etype = random.choices(
        ['chat', 'clipboard', 'file_start', 'connect', 'ping'],
        weights=[50, 10, 5, 3, 2], k=1
    )[0]

    payload_size = random.randint(10, 2000) if etype == 'chat' else (
        random.randint(1000, 500000) if etype == 'file_start' else random.randint(0, 50)
    )

    entropy = round(random.uniform(2.0, 5.0), 3) if etype in ('chat', 'clipboard') else (
        round(random.uniform(3.0, 6.0), 3) if etype == 'file_start' else None
    )

    ext = random.choice(FILE_EXTENSIONS_SAFE) if etype == 'file_start' else None

    return {
        'sourceIp': ip,
        'destIp': dest,
        'eventType': etype,
        'payloadSize': payload_size,
        'entropy': entropy,
        'fileExtension': ext,
        'isAnomalous': False,
        'anomalyType': None,
        'timestamp': ts.isoformat()
    }


def generate_worm_event(ip, ts, all_ips):
    """Worm: high msg rate, many peers, file transfers with dangerous extensions."""
    dest = random.choice(all_ips)
    etype = random.choices(
        ['chat', 'file_start', 'file_end', 'connect'],
        weights=[20, 40, 30, 10], k=1
    )[0]

    payload_size = random.randint(5000, 2000000)
    entropy = round(random.uniform(5.5, 7.8), 3)
    ext = random.choice(FILE_EXTENSIONS_DANGEROUS) if etype in ('file_start', 'file_end') else None

    return {
        'sourceIp': ip,
        'destIp': dest,
        'eventType': etype,
        'payloadSize': payload_size,
        'entropy': entropy,
        'fileExtension': ext,
        'isAnomalous': True,
        'anomalyType': 'worm',
        'timestamp': ts.isoformat()
    }


def generate_ddos_event(ip, ts, all_ips):
    """DDoS: extreme msg rate, small payloads, burst patterns."""
    dest = random.choice(NORMAL_IPS[:5])  # Target few victims
    etype = 'chat'
    payload_size = random.randint(10, 500)  # Small payloads
    entropy = round(random.uniform(1.0, 4.0), 3)

    return {
        'sourceIp': ip,
        'destIp': dest,
        'eventType': etype,
        'payloadSize': payload_size,
        'entropy': entropy,
        'fileExtension': None,
        'isAnomalous': True,
        'anomalyType': 'ddos',
        'timestamp': ts.isoformat()
    }


def generate_exfil_event(ip, ts, all_ips):
    """Exfiltration: high entropy, large payloads, few peers."""
    dest = random.choice(NORMAL_IPS[:2])  # Exfil to 1-2 targets
    etype = random.choices(['file_start', 'chat'], weights=[70, 30], k=1)[0]

    payload_size = random.randint(50000, 10000000)  # Large payloads
    entropy = round(random.uniform(7.0, 7.99), 3)  # Near-max entropy (encrypted)

    return {
        'sourceIp': ip,
        'destIp': dest,
        'eventType': etype,
        'payloadSize': payload_size,
        'entropy': entropy,
        'fileExtension': random.choice(['.bin', '.dat', '.enc']) if etype == 'file_start' else None,
        'isAnomalous': True,
        'anomalyType': 'exfiltration',
        'timestamp': ts.isoformat()
    }


def generate_apt_event(ip, ts, all_ips):
    """APT: mixed normal + malicious, connection churn, irregular timing."""
    is_malicious_phase = random.random() > 0.4  # 60% of time looks normal

    if is_malicious_phase:
        dest = random.choice(NORMAL_IPS[:3])
        etype = random.choices(
            ['chat', 'file_start', 'connect', 'disconnect'],
            weights=[20, 30, 25, 25], k=1
        )[0]
        payload_size = random.randint(5000, 3000000)
        entropy = round(random.uniform(6.0, 7.8), 3)
    else:
        dest = random.choice(all_ips)
        etype = random.choices(['chat', 'clipboard', 'ping'], weights=[60, 20, 20], k=1)[0]
        payload_size = random.randint(10, 1000)
        entropy = round(random.uniform(2.0, 4.5), 3)

    return {
        'sourceIp': ip,
        'destIp': dest,
        'eventType': etype,
        'payloadSize': payload_size,
        'entropy': entropy,
        'fileExtension': None,
        'isAnomalous': True,
        'anomalyType': 'apt_stealth',
        'timestamp': ts.isoformat()
    }


def generate_dataset(total_events, output_path):
    """Generate a mixed dataset with realistic attack/normal ratios."""
    os.makedirs(os.path.dirname(output_path) or '.', exist_ok=True)

    all_ips = NORMAL_IPS + list(ALL_MALICIOUS)

    # Time simulation: 2 hours of traffic
    base_time = datetime(2024, 6, 15, 10, 0, 0)
    duration_seconds = 7200  # 2 hours

    events = []
    normal_count = 0
    attack_counts = defaultdict(int)

    # Distribution: 65% normal, 10% worm, 10% DDoS, 10% exfil, 5% APT
    for i in range(total_events):
        progress_frac = i / total_events
        ts = base_time + timedelta(seconds=progress_frac * duration_seconds)

        # Add jitter
        ts += timedelta(milliseconds=random.randint(0, 2000))

        roll = random.random()

        if roll < 0.65:
            ip = random.choice(NORMAL_IPS)
            evt = generate_normal_event(ip, ts, all_ips)
            normal_count += 1
        elif roll < 0.75:
            ip = random.choice(WORM_IPS)
            # Worm events come in bursts
            for _ in range(random.randint(3, 8)):
                burst_ts = ts + timedelta(milliseconds=random.randint(50, 500))
                evt = generate_worm_event(ip, burst_ts, all_ips)
                events.append(evt)
                attack_counts['worm'] += 1
            continue
        elif roll < 0.85:
            ip = random.choice(DDOS_IPS)
            # DDoS comes in extreme bursts
            for _ in range(random.randint(10, 30)):
                burst_ts = ts + timedelta(milliseconds=random.randint(10, 200))
                evt = generate_ddos_event(ip, burst_ts, all_ips)
                events.append(evt)
                attack_counts['ddos'] += 1
            continue
        elif roll < 0.95:
            ip = random.choice(EXFIL_IPS)
            evt = generate_exfil_event(ip, ts, all_ips)
            attack_counts['exfiltration'] += 1
        else:
            ip = random.choice(APT_IPS)
            evt = generate_apt_event(ip, ts, all_ips)
            attack_counts['apt_stealth'] += 1

        events.append(evt)

    # Sort by timestamp
    events.sort(key=lambda e: e['timestamp'])

    # Write JSONL
    with open(output_path, 'w') as f:
        for evt in events:
            f.write(json.dumps(evt) + '\n')

    total_actual = len(events)
    print(f"\n{'='*60}")
    print(f"  Dataset Generated: {output_path}")
    print(f"{'='*60}")
    print(f"  Total events:     {total_actual:,}")
    print(f"  Normal events:    {normal_count:,} ({normal_count/total_actual*100:.1f}%)")
    print(f"  Attack events:    {sum(attack_counts.values()):,} ({sum(attack_counts.values())/total_actual*100:.1f}%)")
    for atype, count in sorted(attack_counts.items()):
        print(f"    - {atype}: {count:,}")
    print(f"  Time span:        {events[0]['timestamp']} → {events[-1]['timestamp']}")
    print(f"  Malicious IPs:    {len(ALL_MALICIOUS)}")
    print(f"  Normal IPs:       {len(NORMAL_IPS)}")
    print(f"{'='*60}\n")

    return output_path


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description='Generate synthetic network traffic dataset')
    parser.add_argument('--events', type=int, default=100000, help='Total events to generate')
    parser.add_argument('--output', default='./data/training_data.jsonl', help='Output JSONL path')
    args = parser.parse_args()

    generate_dataset(args.events, args.output)
