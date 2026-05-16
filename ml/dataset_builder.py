"""
Dataset Builder — Converts raw traffic_log.jsonl into training-ready graph sequences.

Usage:
    python dataset_builder.py [--input data/traffic_log.jsonl] [--output data/dataset.pt]
    
The output is a PyTorch file containing:
    - sequences: List of (graph_sequence, label_tensor) tuples
    - norm_stats: Normalization statistics for inference
    - metadata: Dataset statistics
"""

import argparse
import json
import os
import sys
import torch
from datetime import datetime

# Add parent directory to path
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from utils.graph_builder import (
    parse_jsonl, create_temporal_snapshots, create_temporal_sequences,
    normalize_features
)


def load_labels(label_file: str) -> set:
    """Load malicious IP labels from a JSON file."""
    if not os.path.exists(label_file):
        return set()
    with open(label_file, 'r') as f:
        data = json.load(f)
    return set(data.get('malicious_ips', []))


def build_dataset(input_path: str, label_path: str = None,
                  window_seconds: int = 30, stride_seconds: int = 5,
                  sequence_length: int = 5):
    """
    Build a complete dataset from traffic logs.
    
    Returns:
        sequences: List of (graph_sequence, labels) tuples
        norm_stats: Normalization parameters
        metadata: Dataset statistics
    """
    print(f"[LOAD] Loading events from {input_path}...")
    events = parse_jsonl(input_path)
    print(f"   Loaded {len(events)} events")
    
    if len(events) < 10:
        print("[ERROR] Not enough events to build dataset (need at least 10)")
        return [], {}, {}
    
    # Load labels
    malicious_ips = set()
    if label_path:
        malicious_ips = load_labels(label_path)
        print(f"   Loaded {len(malicious_ips)} malicious IPs: {malicious_ips}")
    
    # Check for isAnomalous flags in events themselves
    for evt in events:
        if evt.get('isAnomalous'):
            malicious_ips.add(evt['sourceIp'])
    
    if malicious_ips:
        print(f"   Total malicious IPs: {malicious_ips}")
    
    # Create temporal graph snapshots
    print(f"\n[GRAPH] Creating graph snapshots (window={window_seconds}s, stride={stride_seconds}s)...")
    snapshots = create_temporal_snapshots(
        events, 
        window_seconds=window_seconds,
        stride_seconds=stride_seconds,
        malicious_ips=malicious_ips
    )
    print(f"   Created {len(snapshots)} graph snapshots")
    
    if len(snapshots) < sequence_length:
        print(f"[ERROR] Not enough snapshots for sequences (need {sequence_length}, got {len(snapshots)})")
        return [], {}, {}
    
    # Normalize features
    print("[NORM] Normalizing features...")
    snapshots, norm_stats = normalize_features(snapshots)
    
    # Create temporal sequences
    print(f"[SEQ] Creating temporal sequences (length={sequence_length})...")
    sequences = create_temporal_sequences(snapshots, sequence_length)
    print(f"   Created {len(sequences)} sequences")
    
    # Compute dataset statistics
    total_nodes = sum(s[-1].num_nodes for s in sequences)
    total_malicious = sum(int(s[-1].y.sum().item()) for s in sequences)
    
    metadata = {
        'total_events': len(events),
        'total_snapshots': len(snapshots),
        'total_sequences': len(sequences),
        'total_nodes': total_nodes,
        'total_malicious_nodes': total_malicious,
        'malicious_ratio': total_malicious / total_nodes if total_nodes > 0 else 0,
        'window_seconds': window_seconds,
        'stride_seconds': stride_seconds,
        'sequence_length': sequence_length,
        'malicious_ips': list(malicious_ips),
        'created_at': datetime.now().isoformat()
    }
    
    print(f"\n[STATS] Dataset Statistics:")
    print(f"   Events:           {metadata['total_events']}")
    print(f"   Snapshots:        {metadata['total_snapshots']}")
    print(f"   Sequences:        {metadata['total_sequences']}")
    print(f"   Total nodes:      {metadata['total_nodes']}")
    print(f"   Malicious nodes:  {metadata['total_malicious_nodes']}")
    print(f"   Malicious ratio:  {metadata['malicious_ratio']:.2%}")
    
    return sequences, norm_stats, metadata


def save_dataset(sequences, norm_stats, metadata, output_path):
    """Save the built dataset to a .pt file."""
    os.makedirs(os.path.dirname(output_path), exist_ok=True)
    
    torch.save({
        'sequences': sequences,
        'norm_stats': norm_stats,
        'metadata': metadata
    }, output_path)
    
    print(f"\n[SAVE] Dataset saved to {output_path}")
    file_size = os.path.getsize(output_path) / (1024 * 1024)
    print(f"   File size: {file_size:.2f} MB")


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description='Build ST-GNN training dataset')
    parser.add_argument('--input', default='data/traffic_log.jsonl', help='Input JSONL file')
    parser.add_argument('--labels', default='data/labels.json', help='Labels JSON file')
    parser.add_argument('--output', default='data/dataset.pt', help='Output dataset file')
    parser.add_argument('--window', type=int, default=30, help='Window size in seconds')
    parser.add_argument('--stride', type=int, default=5, help='Stride in seconds')
    parser.add_argument('--seq-length', type=int, default=5, help='Sequence length')
    
    args = parser.parse_args()
    
    input_path = os.path.join(os.path.dirname(__file__), args.input)
    label_path = os.path.join(os.path.dirname(__file__), args.labels)
    output_path = os.path.join(os.path.dirname(__file__), args.output)
    
    sequences, norm_stats, metadata = build_dataset(
        input_path, label_path,
        window_seconds=args.window,
        stride_seconds=args.stride,
        sequence_length=args.seq_length
    )
    
    if sequences:
        save_dataset(sequences, norm_stats, metadata, output_path)
    else:
        print("\n[WARN] No sequences generated. Run the traffic simulator first:")
        print("    python simulators/generate_training_data.py")
