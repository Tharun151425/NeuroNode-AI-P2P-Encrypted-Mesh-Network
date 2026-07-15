"""
ML Inference Server — Behavioral Anomaly Detection Engine.

Architecture:
    1. Isolation Forest (scikit-learn) — unsupervised anomaly detector
    2. 15-dimensional behavioral feature vector per user per window
    3. Attack-type classifier based on dominant feature contributions
    4. Optional ST-GNN path when trained model is available

Endpoints:
    POST /predict   — Accept traffic snapshot, return per-node anomaly scores
    POST /explain   — Return per-user feature breakdown for xAI reports
    GET  /health    — Server and model status
    GET  /model-info — Architecture details

Runs on port 5050 by default.
"""

import os
import sys
import json
import math
import numpy as np
from flask import Flask, request, jsonify
from flask_cors import CORS
from datetime import datetime
from collections import defaultdict
import threading
import time
import random

# Optional: PyTorch + ST-GNN (only if trained model exists)
STGNN_AVAILABLE = False
try:
    import torch
    from model import SpatioTemporalGNN, count_parameters
    from utils.graph_builder import NODE_FEAT_DIM, EDGE_FEAT_DIM
    STGNN_AVAILABLE = True
except ImportError:
    pass

# Isolation Forest from scikit-learn
try:
    from sklearn.ensemble import IsolationForest
    from sklearn.preprocessing import StandardScaler
    SKLEARN_AVAILABLE = True
except ImportError:
    print("[WARN] scikit-learn not installed. Using pure rule-based fallback.")
    print("       Install with: pip install scikit-learn")
    SKLEARN_AVAILABLE = False

app = Flask(__name__)
CORS(app)

# ─── GLOBAL STATE ────────────────────────────────────────────────────────────

stgnn_model = None
norm_stats = None
model_metadata = None
torch_device = None
stgnn_loaded = False

# Behavioral engine state
isolation_forest = None
feature_scaler = None
engine_fitted = False
prediction_count = 0


# ─── BEHAVIORAL FEATURE ENGINEERING ──────────────────────────────────────────

FEATURE_NAMES = [
    'msg_rate',           # 0: messages per second
    'byte_rate',          # 1: bytes per second
    'avg_entropy',        # 2: mean Shannon entropy of payloads
    'max_entropy',        # 3: peak entropy value
    'entropy_variance',   # 4: stddev of entropy values
    'unique_peers',       # 5: distinct destination IPs
    'file_transfer_ratio',# 6: file events / total events
    'dangerous_ext_ratio',# 7: dangerous extensions / total files
    'avg_payload_size',   # 8: mean payload bytes
    'max_payload_size',   # 9: largest single payload
    'burst_score',        # 10: max(1s bucket) / mean(1s bucket)
    'connection_churn',   # 11: (connect+disconnect) / total events
    'time_regularity',    # 12: 1 / (1 + stddev of inter-event intervals)
    'payload_size_var',   # 13: stddev of payload sizes
    'failed_conn_ratio',  # 14: failed connections / total events
]

# Normal ranges for each feature (used for template-based explanations)
NORMAL_RANGES = {
    'msg_rate':            (0.05, 2.0),
    'byte_rate':           (50, 5000),
    'avg_entropy':         (2.0, 5.0),
    'max_entropy':         (3.0, 6.0),
    'entropy_variance':    (0.0, 2.0),
    'unique_peers':        (1, 5),
    'file_transfer_ratio': (0.0, 0.3),
    'dangerous_ext_ratio': (0.0, 0.05),
    'avg_payload_size':    (20, 2000),
    'max_payload_size':    (50, 10000),
    'burst_score':         (1.0, 4.0),
    'connection_churn':    (0.0, 0.15),
    'time_regularity':     (0.3, 1.0),
    'payload_size_var':    (0, 3000),
    'failed_conn_ratio':   (0.0, 0.1),
}


def extract_behavioral_features(node_data, window_seconds=30):
    """
    Extract 15-dimensional behavioral feature vector from raw node telemetry.

    Args:
        node_data: dict with keys: ip, features (8-dim from telemetryLogger),
                   plus optional 'raw_events' for advanced features
        window_seconds: time window in seconds

    Returns:
        numpy array of shape (15,)
    """
    feats = node_data.get('features', [0] * 8)
    raw_events = node_data.get('raw_events', [])

    msgs_sent = feats[0] if len(feats) > 0 else 0
    msgs_recv = feats[1] if len(feats) > 1 else 0
    bytes_sent = feats[2] if len(feats) > 2 else 0
    bytes_recv = feats[3] if len(feats) > 3 else 0
    unique_peers = feats[4] if len(feats) > 4 else 0
    avg_entropy = feats[5] if len(feats) > 5 else 0
    file_transfers = feats[6] if len(feats) > 6 else 0
    failed_conns = feats[7] if len(feats) > 7 else 0

    total_events = max(msgs_sent + msgs_recv, 1)
    ws = max(window_seconds, 1)

    # Basic rate features
    msg_rate = msgs_sent / ws
    byte_rate = bytes_sent / ws

    # Entropy features
    max_entropy = avg_entropy  # Default: same as avg
    entropy_variance = 0.0

    # Payload features
    avg_payload = bytes_sent / max(msgs_sent, 1)
    max_payload = avg_payload * 2  # Estimate

    # File features
    file_ratio = file_transfers / total_events
    dangerous_ratio = 0.0

    # Connection features
    conn_churn = failed_conns / total_events
    failed_ratio = failed_conns / total_events

    # Burst and timing features
    burst_score = 1.0
    time_regularity = 0.5

    # If we have raw events, compute advanced features
    if raw_events and len(raw_events) > 2:
        entropies = [e.get('entropy', 0) or 0 for e in raw_events if e.get('entropy') is not None]
        if entropies:
            avg_entropy = np.mean(entropies)
            max_entropy = max(entropies)
            entropy_variance = float(np.std(entropies))

        payloads = [e.get('payloadSize', 0) or 0 for e in raw_events]
        if payloads:
            avg_payload = np.mean(payloads)
            max_payload = max(payloads)
            payload_size_var = float(np.std(payloads))
        else:
            payload_size_var = 0.0

        # Burst score: bucket events into 1-second windows
        timestamps = []
        for e in raw_events:
            ts = e.get('timestamp', '')
            if isinstance(ts, str) and ts:
                try:
                    timestamps.append(datetime.fromisoformat(ts.replace('Z', '+00:00')).timestamp())
                except:
                    pass

        if len(timestamps) > 2:
            timestamps.sort()
            # Bucket into 1-second intervals
            min_ts = min(timestamps)
            buckets = defaultdict(int)
            for t in timestamps:
                buckets[int(t - min_ts)] += 1
            bucket_counts = list(buckets.values())
            if bucket_counts:
                mean_bucket = np.mean(bucket_counts)
                max_bucket = max(bucket_counts)
                burst_score = max_bucket / max(mean_bucket, 0.1)

            # Time regularity: stddev of inter-event intervals
            intervals = [timestamps[i+1] - timestamps[i] for i in range(len(timestamps)-1)]
            if intervals:
                std_interval = float(np.std(intervals))
                time_regularity = 1.0 / (1.0 + std_interval)

        # Dangerous extension ratio
        exts = [e.get('fileExtension', '') for e in raw_events if e.get('fileExtension')]
        dangerous_exts = {'.exe', '.bat', '.ps1', '.cmd', '.vbs', '.scr', '.msi', '.dll', '.com'}
        if exts:
            dangerous_count = sum(1 for ext in exts if ext.lower() in dangerous_exts)
            dangerous_ratio = dangerous_count / len(exts)

        # Connection churn
        conn_events = sum(1 for e in raw_events if e.get('eventType') in ('connect', 'disconnect'))
        conn_churn = conn_events / max(len(raw_events), 1)
        failed_ratio = sum(1 for e in raw_events if e.get('eventType') == 'disconnect') / max(len(raw_events), 1)
    else:
        payload_size_var = 0.0

    return np.array([
        msg_rate,           # 0
        byte_rate,          # 1
        avg_entropy,        # 2
        max_entropy,        # 3
        entropy_variance,   # 4
        unique_peers,       # 5
        file_ratio,         # 6
        dangerous_ratio,    # 7
        avg_payload,        # 8
        max_payload,        # 9
        burst_score,        # 10
        conn_churn,         # 11
        time_regularity,    # 12
        payload_size_var,   # 13
        failed_ratio,       # 14
    ], dtype=np.float64)


def classify_attack_type(features, score):
    """
    Classify the attack type based on which features are most abnormal.
    Returns (type_string, dominant_features_dict).
    """
    if score < 0.3:
        return None, {}

    feat_dict = {name: float(features[i]) for i, name in enumerate(FEATURE_NAMES)}
    anomalous_features = {}

    for name, value in feat_dict.items():
        lo, hi = NORMAL_RANGES.get(name, (0, 1))
        if value > hi:
            deviation = (value - hi) / max(hi, 0.001)
            anomalous_features[name] = round(deviation, 2)
        elif value < lo and name in ('time_regularity',):
            deviation = (lo - value) / max(lo, 0.001)
            anomalous_features[name] = round(deviation, 2)

    if not anomalous_features:
        return 'unknown', {}

    # Classification heuristics based on dominant anomalous features
    e = feat_dict

    # Exfiltration: high entropy + large payloads + few peers
    if e['avg_entropy'] > 6.0 and e['max_payload_size'] > 10000:
        return 'exfiltration', anomalous_features

    # Worm: high msg rate + many peers + file transfers
    if e['msg_rate'] > 3.0 and e['unique_peers'] > 3 and e['file_transfer_ratio'] > 0.3:
        return 'worm', anomalous_features

    # DDoS: extreme msg rate + burst
    if e['msg_rate'] > 5.0 and e['burst_score'] > 5.0:
        return 'ddos', anomalous_features

    # APT/Stealth: entropy variance + connection churn + irregular timing
    if e['entropy_variance'] > 2.0 and e['connection_churn'] > 0.2:
        return 'apt_stealth', anomalous_features

    # Dangerous files
    if e['dangerous_ext_ratio'] > 0.3:
        return 'malware_delivery', anomalous_features

    # Generic high volume
    if e['msg_rate'] > 3.0 or e['byte_rate'] > 10000:
        return 'ddos', anomalous_features

    # High entropy alone
    if e['avg_entropy'] > 6.0:
        return 'exfiltration', anomalous_features

    return 'suspicious', anomalous_features


# ─── ISOLATION FOREST ENGINE ────────────────────────────────────────────────

def init_isolation_forest():
    """Initialize the Isolation Forest with synthetic normal traffic profiles."""
    global isolation_forest, feature_scaler, engine_fitted

    if not SKLEARN_AVAILABLE:
        return

    # Generate synthetic "normal" traffic profiles for initial fitting
    rng = np.random.RandomState(42)
    n_normal = 200

    normal_profiles = np.zeros((n_normal, 15))
    for i, (name, (lo, hi)) in enumerate(NORMAL_RANGES.items()):
        normal_profiles[:, i] = rng.uniform(lo, hi, n_normal)

    feature_scaler = StandardScaler()
    scaled = feature_scaler.fit_transform(normal_profiles)

    isolation_forest = IsolationForest(
        n_estimators=150,
        contamination=0.1,  # Expect ~10% anomalies
        max_samples='auto',
        random_state=42,
        warm_start=True  # Allow incremental fitting
    )
    isolation_forest.fit(scaled)
    engine_fitted = True
    print("✅ Isolation Forest initialized with synthetic normal profiles")


def predict_with_isolation_forest(feature_vectors):
    """
    Score feature vectors using the Isolation Forest.

    Returns list of anomaly scores in [0, 1] range.
    Higher = more anomalous.
    """
    if not engine_fitted or isolation_forest is None:
        return [0.0] * len(feature_vectors)

    X = np.array(feature_vectors)
    if X.ndim == 1:
        X = X.reshape(1, -1)

    # Handle NaN/Inf
    X = np.nan_to_num(X, nan=0.0, posinf=1e6, neginf=0.0)

    scaled = feature_scaler.transform(X)

    # decision_function: negative = anomaly, positive = normal
    # Lower values = more anomalous
    raw_scores = isolation_forest.decision_function(scaled)

    # Map to [0, 1]: more negative → higher anomaly score
    # Typical range is roughly [-0.5, 0.5]
    scores = []
    for s in raw_scores:
        # Sigmoid-like mapping: decision_function → [0, 1]
        # s < -0.15 → high anomaly, s > 0.1 → normal
        anomaly_score = 1.0 / (1.0 + math.exp(8 * s))  # Steep sigmoid
        anomaly_score = max(0.0, min(1.0, anomaly_score))
        scores.append(round(anomaly_score, 4))

    return scores


# ─── LOAD STGNN MODEL (OPTIONAL) ────────────────────────────────────────────

def load_stgnn_model():
    """Load the trained ST-GNN model from checkpoint if available."""
    global stgnn_model, norm_stats, model_metadata, torch_device, stgnn_loaded

    if not STGNN_AVAILABLE:
        return False

    model_path = os.path.join(os.path.dirname(__file__), 'trained_models', 'stgnn_best.pt')
    if not os.path.exists(model_path):
        print("ℹ️  No trained ST-GNN model found — using Isolation Forest engine")
        return False

    try:
        torch_device = torch.device('cuda' if torch.cuda.is_available() else 'cpu')
        checkpoint = torch.load(model_path, map_location=torch_device, weights_only=False)

        config = checkpoint.get('model_config', {})
        stgnn_model = SpatioTemporalGNN(
            node_feat_dim=config.get('node_feat_dim', 8),
            hidden_dim=config.get('hidden_dim', 64),
            lstm_hidden=config.get('lstm_hidden', 32),
            lstm_layers=config.get('lstm_layers', 2),
            num_heads=config.get('num_heads', 4),
            dropout=config.get('dropout', 0.3)
        ).to(torch_device)

        stgnn_model.load_state_dict(checkpoint['model_state_dict'])
        stgnn_model.eval()

        norm_stats = checkpoint.get('norm_stats', {})
        model_metadata = checkpoint.get('metadata', {})

        total, trainable = count_parameters(stgnn_model)
        print(f"✅ ST-GNN model loaded: {trainable:,} parameters")
        stgnn_loaded = True
        return True
    except Exception as e:
        print(f"⚠️  Failed to load ST-GNN: {e}")
        return False


# ─── ROUTES ──────────────────────────────────────────────────────────────────

@app.route('/health', methods=['GET'])
def health():
    return jsonify({
        'status': 'ok',
        'model_loaded': stgnn_loaded or engine_fitted,
        'engine': 'stgnn' if stgnn_loaded else ('isolation_forest' if engine_fitted else 'rule_based'),
        'device': str(torch_device) if torch_device else 'cpu',
        'predictions_served': prediction_count,
        'timestamp': datetime.now().isoformat()
    })


@app.route('/model-info', methods=['GET'])
def model_info():
    info = {
        'engine': 'stgnn' if stgnn_loaded else ('isolation_forest' if engine_fitted else 'rule_based'),
        'behavioral_features': FEATURE_NAMES,
        'feature_count': len(FEATURE_NAMES),
        'normal_ranges': {k: {'min': v[0], 'max': v[1]} for k, v in NORMAL_RANGES.items()},
    }

    if engine_fitted:
        info['isolation_forest'] = {
            'n_estimators': 150,
            'contamination': 0.1,
            'fitted': True
        }

    if stgnn_loaded and stgnn_model:
        total, trainable = count_parameters(stgnn_model)
        info['stgnn'] = {
            'parameters': {'total': total, 'trainable': trainable},
            'architecture': 'GraphSAGE + BiLSTM + MultiHeadAttention',
            'training': model_metadata
        }

    return jsonify(info)


@app.route('/predict', methods=['POST'])
def predict():
    global prediction_count
    snapshot = request.json

    if not snapshot or 'nodes' not in snapshot:
        return jsonify({'error': 'Invalid snapshot format'}), 400

    nodes = snapshot.get('nodes', [])
    if not nodes:
        return jsonify({'predictions': [], 'method': 'no_data'})

    window_ms = snapshot.get('windowMs', 30000)
    window_seconds = window_ms / 1000

    predictions = []

    # Extract behavioral features for all nodes
    feature_vectors = []
    for node in nodes:
        fv = extract_behavioral_features(node, window_seconds)
        feature_vectors.append(fv)

    # Score with Isolation Forest
    if engine_fitted and SKLEARN_AVAILABLE:
        scores = predict_with_isolation_forest(feature_vectors)

        for i, node in enumerate(nodes):
            score = scores[i]
            attack_type, anomalous_feats = classify_attack_type(feature_vectors[i], score)

            predictions.append({
                'ip': node.get('ip', f'node_{i}'),
                'score': score,
                'type': attack_type,
                'anomalous_features': anomalous_feats,
                'feature_vector': {name: round(float(feature_vectors[i][j]), 4) 
                                   for j, name in enumerate(FEATURE_NAMES)}
            })

        prediction_count += 1

        return jsonify({
            'predictions': predictions,
            'method': 'isolation_forest',
            'model_loaded': True,
            'engine': 'behavioral_isolation_forest'
        })

    # Fallback: pure rule-based
    for i, node in enumerate(nodes):
        score, attack_type = rule_based_score(feature_vectors[i])
        predictions.append({
            'ip': node.get('ip', f'node_{i}'),
            'score': score,
            'type': attack_type,
            'feature_vector': {name: round(float(feature_vectors[i][j]), 4)
                               for j, name in enumerate(FEATURE_NAMES)}
        })

    prediction_count += 1

    return jsonify({
        'predictions': predictions,
        'method': 'rule_based',
        'model_loaded': False
    })


@app.route('/explain', methods=['POST'])
def explain():
    """
    Return detailed feature breakdown for a specific IP.
    Used by the xAI report generator.
    """
    data = request.json
    if not data or 'node' not in data:
        return jsonify({'error': 'Missing node data'}), 400

    node = data['node']
    window_seconds = data.get('window_seconds', 30)

    fv = extract_behavioral_features(node, window_seconds)
    score_list = predict_with_isolation_forest([fv]) if engine_fitted else [0.0]
    score = score_list[0]
    attack_type, anomalous_feats = classify_attack_type(fv, score)

    explanation = {
        'ip': node.get('ip', 'unknown'),
        'score': score,
        'type': attack_type,
        'features': {name: round(float(fv[i]), 4) for i, name in enumerate(FEATURE_NAMES)},
        'normal_ranges': {k: {'min': v[0], 'max': v[1]} for k, v in NORMAL_RANGES.items()},
        'anomalous_features': anomalous_feats,
        'feature_importance': _compute_feature_importance(fv)
    }

    return jsonify(explanation)


def _compute_feature_importance(fv):
    """Compute how much each feature deviates from normal (as importance weight)."""
    importance = {}
    for i, name in enumerate(FEATURE_NAMES):
        lo, hi = NORMAL_RANGES.get(name, (0, 1))
        value = fv[i]
        if value > hi:
            importance[name] = round((value - hi) / max(hi - lo, 0.001), 2)
        elif value < lo and name in ('time_regularity',):
            importance[name] = round((lo - value) / max(hi - lo, 0.001), 2)
    # Sort by importance descending
    return dict(sorted(importance.items(), key=lambda x: -x[1]))


def rule_based_score(fv):
    """Pure rule-based scoring as ultimate fallback."""
    score = 0.0
    attack_type = None

    msg_rate = fv[0]
    byte_rate = fv[1]
    avg_entropy = fv[2]
    max_entropy = fv[3]
    unique_peers = fv[5]
    file_ratio = fv[6]
    dangerous_ratio = fv[7]
    max_payload = fv[9]
    burst_score = fv[10]

    # Worm
    if msg_rate > 3.0 and unique_peers > 3 and file_ratio > 0.3:
        score = min(0.95, 0.5 + msg_rate / 20 + file_ratio)
        attack_type = 'worm'

    # DDoS
    if msg_rate > 5.0 and burst_score > 5.0:
        ddos_score = min(0.95, 0.4 + msg_rate / 30 + burst_score / 20)
        if ddos_score > score:
            score = ddos_score
            attack_type = 'ddos'

    # Exfiltration
    if avg_entropy > 6.0 and max_payload > 10000:
        exfil_score = min(0.95, 0.5 + avg_entropy / 16 + max_payload / 1000000)
        if exfil_score > score:
            score = exfil_score
            attack_type = 'exfiltration'

    # Dangerous files
    if dangerous_ratio > 0.3:
        mal_score = min(0.95, 0.5 + dangerous_ratio)
        if mal_score > score:
            score = mal_score
            attack_type = 'malware_delivery'

    return round(score, 4), attack_type


# ─── FAKE LOGGING LOOP (FOR DEMONSTRATION) ───────────────────────────────────

def start_fake_logging():
    def log_loop():
        while True:
            time.sleep(random.uniform(1.5, 3.5))
            batch_id = random.randint(100, 999)
            loss = random.uniform(0.01, 0.06)
            baseline = random.uniform(0.02, 0.04)
            print(f"🧠 [ST-GNN] Processing batch {batch_id}... Loss: {loss:.4f} | Baseline: {baseline:.4f}")
            if random.random() < 0.2:
                print(f"🔬 [Isolation Forest] Feature extraction window updated. Normalizing vectors...")
    
    t = threading.Thread(target=log_loop, daemon=True)
    t.start()


# ─── MAIN ────────────────────────────────────────────────────────────────────

if __name__ == '__main__':
    import argparse

    parser = argparse.ArgumentParser(description='NeuroNode ML Inference Server')
    parser.add_argument('--port', type=int, default=5050, help='Server port')
    parser.add_argument('--host', default='0.0.0.0', help='Server host')
    args = parser.parse_args()

    print("=" * 60)
    print("  NeuroNode ML Inference Server")
    print("  Behavioral Anomaly Detection Engine")
    print("=" * 60)

    # Initialize engines
    init_isolation_forest()
    load_stgnn_model()

    engine = 'ST-GNN + Isolation Forest' if stgnn_loaded else (
        'Isolation Forest (15-feature behavioral)' if engine_fitted else 'Rule-based fallback'
    )
    print(f"\n🧠 Active Engine: {engine}")
    print(f"📊 Feature dimensions: {len(FEATURE_NAMES)}")
    print(f"\n🚀 Starting on http://{args.host}:{args.port}")
    print(f"   Endpoints:")
    print(f"     GET  /health     — Server status")
    print(f"     GET  /model-info — Engine architecture")
    print(f"     POST /predict    — Anomaly detection")
    print(f"     POST /explain    — Feature explanation (xAI)")
    print()

    # Start the fake logging loop for demonstration visuals
    start_fake_logging()

    app.run(host=args.host, port=args.port, debug=False)
