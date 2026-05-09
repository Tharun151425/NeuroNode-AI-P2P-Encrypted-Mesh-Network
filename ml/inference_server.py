"""
ML Inference Server — Flask API that serves anomaly predictions.

Endpoints:
    POST /predict  — Accept traffic snapshot, return per-node anomaly scores
    GET  /health   — Server and model status
    GET  /model-info — Architecture details and training metrics

Runs on port 5050 by default.
"""

import os
import sys
import json
import torch
import numpy as np
from flask import Flask, request, jsonify
from flask_cors import CORS
from datetime import datetime

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from model import SpatioTemporalGNN, count_parameters
from utils.graph_builder import NODE_FEAT_DIM, EDGE_FEAT_DIM

app = Flask(__name__)
CORS(app)

# ─── GLOBAL STATE ────────────────────────────────────────────────────────────

model = None
norm_stats = None
model_metadata = None
device = None
model_loaded = False


def load_model():
    """Load the trained model from checkpoint."""
    global model, norm_stats, model_metadata, device, model_loaded
    
    model_path = os.path.join(os.path.dirname(__file__), 'trained_models', 'stgnn_best.pt')
    
    if not os.path.exists(model_path):
        print("⚠️  No trained model found at", model_path)
        print("   Server will start but /predict will use fallback scoring.")
        model_loaded = False
        return False
    
    device = torch.device('cuda' if torch.cuda.is_available() else 'cpu')
    print(f"🖥️  Using device: {device}")
    
    checkpoint = torch.load(model_path, map_location=device, weights_only=False)
    
    config = checkpoint.get('model_config', {})
    model = SpatioTemporalGNN(
        node_feat_dim=config.get('node_feat_dim', 8),
        hidden_dim=config.get('hidden_dim', 64),
        lstm_hidden=config.get('lstm_hidden', 32),
        lstm_layers=config.get('lstm_layers', 2),
        num_heads=config.get('num_heads', 4),
        dropout=config.get('dropout', 0.3)
    ).to(device)
    
    model.load_state_dict(checkpoint['model_state_dict'])
    model.eval()
    
    norm_stats = checkpoint.get('norm_stats', {})
    model_metadata = checkpoint.get('metadata', {})
    
    total, trainable = count_parameters(model)
    print(f"✅ Model loaded: {trainable:,} parameters")
    print(f"   Best F1: {checkpoint.get('best_val_f1', 'N/A')}")
    print(f"   Best Epoch: {checkpoint.get('best_epoch', 'N/A')}")
    
    model_loaded = True
    return True


def snapshot_to_graph(snapshot):
    """Convert a JSON traffic snapshot into a PyG Data object."""
    from torch_geometric.data import Data
    
    nodes = snapshot.get('nodes', [])
    edges = snapshot.get('edges', [])
    
    if len(nodes) < 2:
        return None, {}
    
    # Build IP to index mapping
    ip_to_idx = {n['ip']: i for i, n in enumerate(nodes)}
    num_nodes = len(nodes)
    
    # Node features
    x = torch.zeros(num_nodes, NODE_FEAT_DIM)
    for i, n in enumerate(nodes):
        feats = n.get('features', [0] * NODE_FEAT_DIM)
        x[i] = torch.tensor(feats[:NODE_FEAT_DIM], dtype=torch.float)
    
    # Edge index and features
    edge_index_list = []
    edge_attr_list = []
    
    for e in edges:
        src = e.get('source')
        dst = e.get('dest')
        if src in ip_to_idx and dst in ip_to_idx:
            src_idx = ip_to_idx[src]
            dst_idx = ip_to_idx[dst]
            feats = e.get('features', [0] * EDGE_FEAT_DIM)
            
            edge_index_list.append([src_idx, dst_idx])
            edge_index_list.append([dst_idx, src_idx])
            edge_attr_list.append(feats[:EDGE_FEAT_DIM])
            edge_attr_list.append(feats[:EDGE_FEAT_DIM])
    
    if not edge_index_list:
        for i in range(num_nodes):
            edge_index_list.append([i, i])
            edge_attr_list.append([0.0] * EDGE_FEAT_DIM)
    
    edge_index = torch.tensor(edge_index_list, dtype=torch.long).t().contiguous()
    edge_attr = torch.tensor(edge_attr_list, dtype=torch.float)
    
    # Normalize using training stats
    if norm_stats:
        node_mean = torch.tensor(norm_stats.get('node_mean', [0] * NODE_FEAT_DIM))
        node_std = torch.tensor(norm_stats.get('node_std', [1] * NODE_FEAT_DIM))
        edge_mean = torch.tensor(norm_stats.get('edge_mean', [0] * EDGE_FEAT_DIM))
        edge_std = torch.tensor(norm_stats.get('edge_std', [1] * EDGE_FEAT_DIM))
        
        x = (x - node_mean) / node_std
        edge_attr = (edge_attr - edge_mean) / edge_std
    
    data = Data(
        x=x, edge_index=edge_index, edge_attr=edge_attr,
        num_nodes=num_nodes
    )
    
    return data, {v: k for k, v in ip_to_idx.items()}


def fallback_scoring(snapshot):
    """Simple rule-based scoring when no ML model is available."""
    predictions = []
    
    for node in snapshot.get('nodes', []):
        feats = node.get('features', [0] * 8)
        ip = node.get('ip', 'unknown')
        
        msgs_sent = feats[0] if len(feats) > 0 else 0
        bytes_sent = feats[2] if len(feats) > 2 else 0
        unique_peers = feats[4] if len(feats) > 4 else 0
        avg_entropy = feats[5] if len(feats) > 5 else 0
        file_transfers = feats[6] if len(feats) > 6 else 0
        
        score = 0.0
        anomaly_type = None
        
        if msgs_sent > 50 and unique_peers > 3 and file_transfers > 10:
            score = min(0.95, 0.5 + msgs_sent / 200)
            anomaly_type = 'worm'
        elif avg_entropy > 7.5 and bytes_sent > 1000000:
            score = min(0.95, 0.5 + avg_entropy / 16)
            anomaly_type = 'exfiltration'
        elif msgs_sent > 100:
            score = min(0.95, 0.4 + msgs_sent / 300)
            anomaly_type = 'ddos'
        
        predictions.append({
            'ip': ip,
            'score': round(score, 4),
            'type': anomaly_type
        })
    
    return predictions


# ─── ROUTES ──────────────────────────────────────────────────────────────────

@app.route('/health', methods=['GET'])
def health():
    return jsonify({
        'status': 'ok',
        'model_loaded': model_loaded,
        'device': str(device) if device else 'cpu',
        'timestamp': datetime.now().isoformat()
    })


@app.route('/model-info', methods=['GET'])
def model_info():
    info = {
        'model_loaded': model_loaded,
        'architecture': 'SpatioTemporalGNN (GraphSAGE + BiLSTM + MultiHeadAttention)',
        'components': {
            'spatial_encoder': 'GraphSAGE (3 layers, 64-dim)',
            'temporal_encoder': 'Bidirectional LSTM (2 layers, 32-dim)',
            'attention': 'Multi-Head Attention (4 heads)',
            'classifier': 'MLP (64 → 32 → 16 → 1, Sigmoid)'
        }
    }
    
    if model_loaded and model:
        total, trainable = count_parameters(model)
        info['parameters'] = {
            'total': total,
            'trainable': trainable
        }
        info['training'] = model_metadata
    
    return jsonify(info)


@app.route('/predict', methods=['POST'])
def predict():
    snapshot = request.json
    
    if not snapshot or 'nodes' not in snapshot:
        return jsonify({'error': 'Invalid snapshot format'}), 400
    
    if not model_loaded:
        # Fallback to rule-based
        predictions = fallback_scoring(snapshot)
        return jsonify({
            'predictions': predictions,
            'method': 'rule_based',
            'model_loaded': False
        })
    
    try:
        graph, idx_to_ip = snapshot_to_graph(snapshot)
        
        if graph is None:
            return jsonify({
                'predictions': [],
                'method': 'neural_network',
                'note': 'Not enough nodes for prediction'
            })
        
        graph = graph.to(device)
        
        with torch.no_grad():
            scores = model.predict_single(graph)
        
        predictions = []
        for idx in range(graph.num_nodes):
            ip = idx_to_ip.get(idx, f'node_{idx}')
            score = scores[idx].item()
            
            anomaly_type = None
            if score > 0.7:
                # Try to classify the type based on features
                feats = graph.x[idx].cpu().numpy()
                if feats[6] > 1.0:  # High file transfers (normalized)
                    anomaly_type = 'worm'
                elif feats[5] > 1.0:  # High entropy
                    anomaly_type = 'exfiltration'
                elif feats[0] > 2.0:  # Very high msg count
                    anomaly_type = 'ddos'
                else:
                    anomaly_type = 'unknown'
            
            predictions.append({
                'ip': ip,
                'score': round(score, 4),
                'type': anomaly_type
            })
        
        return jsonify({
            'predictions': predictions,
            'method': 'neural_network',
            'model_loaded': True
        })
    
    except Exception as e:
        print(f"Prediction error: {e}")
        predictions = fallback_scoring(snapshot)
        return jsonify({
            'predictions': predictions,
            'method': 'fallback_rule_based',
            'error': str(e)
        })


# ─── MAIN ────────────────────────────────────────────────────────────────────

if __name__ == '__main__':
    import argparse
    
    parser = argparse.ArgumentParser(description='ST-GNN Inference Server')
    parser.add_argument('--port', type=int, default=5050, help='Server port')
    parser.add_argument('--host', default='0.0.0.0', help='Server host')
    args = parser.parse_args()
    
    print("=" * 50)
    print("  NeuroNode ML Inference Server")
    print("=" * 50)
    
    load_model()
    
    print(f"\n🚀 Starting on http://{args.host}:{args.port}")
    print(f"   Endpoints:")
    print(f"     GET  /health     — Server status")
    print(f"     GET  /model-info — Model architecture")
    print(f"     POST /predict    — Anomaly detection")
    print()
    
    app.run(host=args.host, port=args.port, debug=False)
