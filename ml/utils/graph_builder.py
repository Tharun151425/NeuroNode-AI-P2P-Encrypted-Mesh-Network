"""
Graph Builder — Converts raw traffic events into PyTorch Geometric Data objects.

Each graph snapshot represents a time window of network activity:
  - Nodes = devices (identified by IP)
  - Edges = communication links between devices
  - Node features = 8-dim vector of traffic statistics
  - Edge features = 5-dim vector of link characteristics

The temporal dimension is handled by creating sequences of snapshots
that are fed into the LSTM layer of the ST-GNN.
"""

import json
import numpy as np
import torch
from torch_geometric.data import Data
from collections import defaultdict
from datetime import datetime, timedelta
from typing import List, Dict, Tuple, Optional


# ─── NODE FEATURE DIMENSIONS ────────────────────────────────────────────────
# 0: messages_sent (count in window)
# 1: messages_received (count in window)
# 2: bytes_sent (total in window)
# 3: bytes_received (total in window)
# 4: unique_peers_contacted
# 5: average_payload_entropy
# 6: file_transfer_count
# 7: failed_connection_attempts
NODE_FEAT_DIM = 8

# ─── EDGE FEATURE DIMENSIONS ────────────────────────────────────────────────
# 0: message_count between nodes
# 1: total_bytes transferred
# 2: average_file_size
# 3: dangerous_extension_ratio (.exe/.bat/.ps1 as fraction)
# 4: max_payload_entropy
EDGE_FEAT_DIM = 5

HIGH_RISK_EXTENSIONS = {'.exe', '.bat', '.ps1', '.cmd', '.vbs', '.scr', '.msi', '.dll', '.com', '.pif'}


def parse_jsonl(filepath: str) -> List[dict]:
    """Load traffic events from a JSONL file."""
    events = []
    with open(filepath, 'r') as f:
        for line in f:
            line = line.strip()
            if line:
                try:
                    events.append(json.loads(line))
                except json.JSONDecodeError:
                    continue
    return events


def create_graph_snapshot(events: List[dict], malicious_ips: set = None) -> Optional[Data]:
    """
    Convert a list of traffic events into a single PyG Data object.
    
    Args:
        events: List of traffic event dicts
        malicious_ips: Set of IPs known to be attackers (for labeling)
    
    Returns:
        PyG Data object with node features, edge index, edge features, and labels
    """
    if not events:
        return None
    
    malicious_ips = malicious_ips or set()
    
    # Collect all unique IPs (nodes)
    all_ips = set()
    for evt in events:
        all_ips.add(evt.get('sourceIp', 'unknown'))
        if evt.get('destIp'):
            all_ips.add(evt['destIp'])
    
    all_ips.discard('unknown')
    all_ips.discard(None)
    
    if len(all_ips) < 2:
        return None
    
    ip_to_idx = {ip: idx for idx, ip in enumerate(sorted(all_ips))}
    num_nodes = len(ip_to_idx)
    
    # ─── Compute Node Features ───────────────────────────────────────────────
    node_stats = defaultdict(lambda: {
        'msgs_sent': 0, 'msgs_recv': 0,
        'bytes_sent': 0, 'bytes_recv': 0,
        'peers': set(), 'entropies': [],
        'file_transfers': 0, 'failed_conns': 0
    })
    
    # ─── Compute Edge Features ───────────────────────────────────────────────
    edge_stats = defaultdict(lambda: {
        'msg_count': 0, 'total_bytes': 0,
        'file_sizes': [], 'dangerous_ext_count': 0,
        'total_file_count': 0, 'max_entropy': 0.0
    })
    
    for evt in events:
        src = evt.get('sourceIp')
        dst = evt.get('destIp')
        psize = evt.get('payloadSize', 0)
        entropy = evt.get('entropy')
        ext = evt.get('fileExtension', '')
        etype = evt.get('eventType', '')
        
        if src not in ip_to_idx:
            continue
        
        stats = node_stats[src]
        stats['msgs_sent'] += 1
        stats['bytes_sent'] += psize
        if dst:
            stats['peers'].add(dst)
        if entropy is not None:
            stats['entropies'].append(entropy)
        if etype in ('file_start', 'file_end'):
            stats['file_transfers'] += 1
        if etype == 'disconnect':
            stats['failed_conns'] += 1
        
        # Destination node stats
        if dst and dst in ip_to_idx:
            dst_stats = node_stats[dst]
            dst_stats['msgs_recv'] += 1
            dst_stats['bytes_recv'] += psize
            
            # Edge features
            edge_key = (src, dst)
            e = edge_stats[edge_key]
            e['msg_count'] += 1
            e['total_bytes'] += psize
            if etype in ('file_start', 'file_end') and psize > 0:
                e['file_sizes'].append(psize)
            if ext and ext in HIGH_RISK_EXTENSIONS:
                e['dangerous_ext_count'] += 1
            if ext:
                e['total_file_count'] += 1
            if entropy is not None and entropy > e['max_entropy']:
                e['max_entropy'] = entropy
    
    # ─── Build Feature Tensors ───────────────────────────────────────────────
    x = torch.zeros(num_nodes, NODE_FEAT_DIM)
    
    for ip, idx in ip_to_idx.items():
        s = node_stats[ip]
        avg_entropy = np.mean(s['entropies']) if s['entropies'] else 0.0
        x[idx] = torch.tensor([
            s['msgs_sent'],
            s['msgs_recv'],
            s['bytes_sent'],
            s['bytes_recv'],
            len(s['peers']),
            avg_entropy,
            s['file_transfers'],
            s['failed_conns']
        ], dtype=torch.float)
    
    # ─── Build Edge Index and Edge Features ──────────────────────────────────
    edge_index_list = []
    edge_attr_list = []
    
    for (src, dst), e in edge_stats.items():
        if src in ip_to_idx and dst in ip_to_idx:
            src_idx = ip_to_idx[src]
            dst_idx = ip_to_idx[dst]
            
            avg_file_size = np.mean(e['file_sizes']) if e['file_sizes'] else 0.0
            dangerous_ratio = (e['dangerous_ext_count'] / e['total_file_count']) if e['total_file_count'] > 0 else 0.0
            
            # Bidirectional edges (undirected graph)
            edge_index_list.append([src_idx, dst_idx])
            edge_index_list.append([dst_idx, src_idx])
            
            feat = [
                e['msg_count'],
                e['total_bytes'],
                avg_file_size,
                dangerous_ratio,
                e['max_entropy']
            ]
            edge_attr_list.append(feat)
            edge_attr_list.append(feat)  # Same features for reverse edge
    
    # Handle case with no edges
    if not edge_index_list:
        # Create self-loops as minimum connectivity
        for i in range(num_nodes):
            edge_index_list.append([i, i])
            edge_attr_list.append([0.0] * EDGE_FEAT_DIM)
    
    edge_index = torch.tensor(edge_index_list, dtype=torch.long).t().contiguous()
    edge_attr = torch.tensor(edge_attr_list, dtype=torch.float)
    
    # ─── Build Labels ────────────────────────────────────────────────────────
    y = torch.zeros(num_nodes, dtype=torch.float)
    for ip, idx in ip_to_idx.items():
        if ip in malicious_ips:
            y[idx] = 1.0
    
    # ─── Create PyG Data Object ──────────────────────────────────────────────
    data = Data(
        x=x,
        edge_index=edge_index,
        edge_attr=edge_attr,
        y=y,
        num_nodes=num_nodes
    )
    
    # Store IP mapping for inference
    data.ip_map = {idx: ip for ip, idx in ip_to_idx.items()}
    
    return data


def create_temporal_snapshots(events: List[dict], 
                               window_seconds: int = 30,
                               stride_seconds: int = 5,
                               malicious_ips: set = None) -> List[Data]:
    """
    Create sliding-window graph snapshots from a stream of events.
    
    Args:
        events: Sorted list of traffic events
        window_seconds: Width of each time window
        stride_seconds: Step between consecutive windows
        malicious_ips: Set of attacker IPs for labeling
    
    Returns:
        List of PyG Data objects
    """
    if not events:
        return []
    
    # Parse timestamps
    for evt in events:
        if isinstance(evt.get('timestamp'), str):
            evt['_ts'] = datetime.fromisoformat(evt['timestamp'].replace('Z', '+00:00'))
        else:
            evt['_ts'] = datetime.now()
    
    events.sort(key=lambda e: e['_ts'])
    
    start_time = events[0]['_ts']
    end_time = events[-1]['_ts']
    
    window_delta = timedelta(seconds=window_seconds)
    stride_delta = timedelta(seconds=stride_seconds)
    
    snapshots = []
    current_start = start_time
    
    while current_start + window_delta <= end_time + stride_delta:
        current_end = current_start + window_delta
        
        # Filter events in this window
        window_events = [
            e for e in events 
            if current_start <= e['_ts'] < current_end
        ]
        
        if len(window_events) >= 3:  # Minimum events for meaningful graph
            graph = create_graph_snapshot(window_events, malicious_ips)
            if graph is not None:
                snapshots.append(graph)
        
        current_start += stride_delta
    
    return snapshots


def create_temporal_sequences(snapshots: List[Data], sequence_length: int = 5) -> List[List[Data]]:
    """
    Group snapshots into temporal sequences for LSTM input.
    
    Args:
        snapshots: List of graph snapshots in chronological order
        sequence_length: Number of consecutive snapshots per sequence
    
    Returns:
        List of sequences, each containing `sequence_length` Data objects
    """
    sequences = []
    for i in range(len(snapshots) - sequence_length + 1):
        seq = snapshots[i:i + sequence_length]
        sequences.append(seq)
    return sequences


def normalize_features(snapshots: List[Data]) -> Tuple[List[Data], dict]:
    """
    Z-score normalize node and edge features across all snapshots.
    Returns normalized snapshots and the normalization stats for inference.
    """
    if not snapshots:
        return snapshots, {}
    
    # Collect all features
    all_node_feats = torch.cat([s.x for s in snapshots], dim=0)
    all_edge_feats = torch.cat([s.edge_attr for s in snapshots], dim=0)
    
    node_mean = all_node_feats.mean(dim=0)
    node_std = all_node_feats.std(dim=0) + 1e-8
    edge_mean = all_edge_feats.mean(dim=0)
    edge_std = all_edge_feats.std(dim=0) + 1e-8
    
    # Apply normalization
    for s in snapshots:
        s.x = (s.x - node_mean) / node_std
        s.edge_attr = (s.edge_attr - edge_mean) / edge_std
    
    stats = {
        'node_mean': node_mean.tolist(),
        'node_std': node_std.tolist(),
        'edge_mean': edge_mean.tolist(),
        'edge_std': edge_std.tolist()
    }
    
    return snapshots, stats


if __name__ == '__main__':
    import os
    
    # Test with sample data
    sample_events = [
        {'sourceIp': '192.168.1.10', 'destIp': '192.168.1.20', 'eventType': 'chat', 'payloadSize': 50, 'entropy': 3.5, 'timestamp': '2024-01-01T00:00:01'},
        {'sourceIp': '192.168.1.20', 'destIp': '192.168.1.10', 'eventType': 'chat', 'payloadSize': 80, 'entropy': 3.2, 'timestamp': '2024-01-01T00:00:05'},
        {'sourceIp': '192.168.1.10', 'destIp': '192.168.1.30', 'eventType': 'file_start', 'payloadSize': 1024, 'entropy': 7.8, 'fileExtension': '.exe', 'timestamp': '2024-01-01T00:00:10'},
        {'sourceIp': '192.168.1.30', 'destIp': '192.168.1.10', 'eventType': 'chat', 'payloadSize': 30, 'entropy': 2.1, 'timestamp': '2024-01-01T00:00:12'},
        {'sourceIp': '192.168.1.10', 'destIp': '192.168.1.20', 'eventType': 'file_start', 'payloadSize': 2048, 'entropy': 7.9, 'fileExtension': '.bat', 'timestamp': '2024-01-01T00:00:15'},
    ]
    
    graph = create_graph_snapshot(sample_events, malicious_ips={'192.168.1.10'})
    
    if graph:
        print("=== Graph Snapshot Test ===")
        print(f"Nodes: {graph.num_nodes}")
        print(f"Edges: {graph.edge_index.shape[1]}")
        print(f"Node features shape: {graph.x.shape}")
        print(f"Edge features shape: {graph.edge_attr.shape}")
        print(f"Labels: {graph.y}")
        print(f"IP map: {graph.ip_map}")
    else:
        print("Failed to create graph")
