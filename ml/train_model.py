"""
ST-GNN Training Script — Trains the Spatio-Temporal Graph Neural Network.

Uses CUDA (RTX 3060) for GPU-accelerated training.

Pipeline:
    1. Load training data from JSONL
    2. Build temporal graph snapshots (sliding windows)
    3. Normalize features
    4. Train ST-GNN with binary cross-entropy + class weighting
    5. Validate and save best model

Usage:
    python train_model.py --data ./data/training_data.jsonl --epochs 100 --cuda
    python train_model.py --data ./data/training_data.jsonl --epochs 200 --batch-size 16
"""

import os
import sys
import json
import time
import argparse
import numpy as np
import torch
import torch.nn as nn
import torch.optim as optim
from torch.cuda.amp import autocast, GradScaler
from sklearn.metrics import f1_score, precision_score, recall_score, accuracy_score

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from model import SpatioTemporalGNN, count_parameters
from utils.graph_builder import (
    create_graph_snapshot, create_temporal_snapshots,
    create_temporal_sequences, normalize_features,
    parse_jsonl, NODE_FEAT_DIM, EDGE_FEAT_DIM
)

# ─── MALICIOUS IPS (must match generate_dataset.py) ─────────────────────────

WORM_IPS = {f"worm-{i:02d}" for i in range(8)}
DDOS_IPS = {f"ddos-{i:02d}" for i in range(6)}
EXFIL_IPS = {f"exfil-{i:02d}" for i in range(5)}
APT_IPS = {f"apt-{i:02d}" for i in range(4)}
ALL_MALICIOUS = WORM_IPS | DDOS_IPS | EXFIL_IPS | APT_IPS


def train(args):
    print("=" * 60)
    print("  NeuroNode ST-GNN Training Pipeline")
    print("=" * 60)

    # ─── Device Setup ────────────────────────────────────────────────────────
    if args.cuda and torch.cuda.is_available():
        device = torch.device('cuda')
        gpu_name = torch.cuda.get_device_name(0)
        gpu_mem = torch.cuda.get_device_properties(0).total_memory / 1024**3
        print(f"\n🖥️  GPU: {gpu_name} ({gpu_mem:.1f} GB)")
    else:
        device = torch.device('cpu')
        if args.cuda:
            print("\n⚠️  CUDA requested but not available, using CPU")
        else:
            print("\n🖥️  Using CPU")
    print(f"   Device: {device}")

    # ─── Load Data ───────────────────────────────────────────────────────────
    print(f"\n📂 Loading data from: {args.data}")
    if not os.path.exists(args.data):
        print(f"❌ File not found: {args.data}")
        print("   Run: python generate_dataset.py --events 100000")
        return

    events = parse_jsonl(args.data)
    print(f"   Loaded {len(events):,} events")

    # ─── Build Graph Snapshots ───────────────────────────────────────────────
    print(f"\n📊 Building temporal graph snapshots...")
    print(f"   Window: {args.window}s, Stride: {args.stride}s")

    snapshots = create_temporal_snapshots(
        events,
        window_seconds=args.window,
        stride_seconds=args.stride,
        malicious_ips=ALL_MALICIOUS
    )
    print(f"   Generated {len(snapshots)} snapshots")

    if len(snapshots) < args.seq_len + 5:
        print(f"❌ Not enough snapshots ({len(snapshots)}) for sequence length {args.seq_len}")
        print("   Try reducing window/stride or generating more data")
        return

    # ─── Normalize Features ──────────────────────────────────────────────────
    print(f"\n🔧 Normalizing features...")
    snapshots, norm_stats = normalize_features(snapshots)

    # ─── Create Temporal Sequences ───────────────────────────────────────────
    sequences = create_temporal_sequences(snapshots, args.seq_len)
    print(f"   Created {len(sequences)} temporal sequences (length {args.seq_len})")

    # ─── Train/Val Split ─────────────────────────────────────────────────────
    split_idx = int(len(sequences) * 0.8)
    train_seqs = sequences[:split_idx]
    val_seqs = sequences[split_idx:]
    print(f"   Train: {len(train_seqs)}, Val: {len(val_seqs)}")

    # Count class balance
    total_nodes = sum(seq[-1].num_nodes for seq in train_seqs)
    pos_nodes = sum(seq[-1].y.sum().item() for seq in train_seqs)
    neg_nodes = total_nodes - pos_nodes
    pos_weight = neg_nodes / max(pos_nodes, 1)
    print(f"   Class balance: {pos_nodes:.0f} positive / {neg_nodes:.0f} negative (weight: {pos_weight:.2f})")

    # ─── Model ───────────────────────────────────────────────────────────────
    model = SpatioTemporalGNN(
        node_feat_dim=NODE_FEAT_DIM,
        hidden_dim=args.hidden_dim,
        lstm_hidden=args.lstm_hidden,
        lstm_layers=args.lstm_layers,
        num_heads=args.num_heads,
        dropout=args.dropout
    ).to(device)

    total_params, trainable_params = count_parameters(model)
    print(f"\n🧠 Model: {trainable_params:,} trainable parameters")
    print(f"   Architecture: GraphSAGE({NODE_FEAT_DIM}→{args.hidden_dim}) → BiLSTM({args.lstm_layers}×{args.lstm_hidden}) → Attention({args.num_heads}h) → MLP")

    # ─── Optimizer & Loss ────────────────────────────────────────────────────
    optimizer = optim.AdamW(model.parameters(), lr=args.lr, weight_decay=1e-4)
    scheduler = optim.lr_scheduler.CosineAnnealingLR(optimizer, T_max=args.epochs, eta_min=1e-6)
    criterion = nn.BCEWithLogitsLoss(reduction='none')
    scaler = GradScaler() if device.type == 'cuda' else None

    # ─── Training Loop ───────────────────────────────────────────────────────
    best_val_f1 = 0.0
    best_epoch = 0
    model_dir = os.path.join(os.path.dirname(__file__), 'trained_models')
    os.makedirs(model_dir, exist_ok=True)
    save_path = os.path.join(model_dir, 'stgnn_best.pt')

    print(f"\n🚀 Training for {args.epochs} epochs...")
    print(f"   LR: {args.lr}, Batch: {args.batch_size}, Dropout: {args.dropout}")
    print("-" * 70)

    for epoch in range(1, args.epochs + 1):
        model.train()
        epoch_loss = 0.0
        epoch_preds = []
        epoch_labels = []

        # Shuffle training sequences
        indices = list(range(len(train_seqs)))
        np.random.shuffle(indices)

        for batch_start in range(0, len(indices), args.batch_size):
            batch_indices = indices[batch_start:batch_start + args.batch_size]
            batch_loss = 0.0

            optimizer.zero_grad()

            for idx in batch_indices:
                seq = train_seqs[idx]
                seq_device = [s.to(device) for s in seq]
                labels = seq_device[-1].y.unsqueeze(1)

                if device.type == 'cuda' and scaler:
                    with autocast():
                        preds = model(seq_device)
                        # Per-node weighted loss
                        weights = torch.where(labels > 0.5, pos_weight, 1.0)
                        loss = (criterion(preds, labels) * weights).mean()

                    scaler.scale(loss).backward()
                else:
                    preds = model(seq_device)
                    weights = torch.where(labels > 0.5, pos_weight, 1.0)
                    loss = (criterion(preds, labels) * weights).mean()
                    loss.backward()

                batch_loss += loss.item()
                epoch_preds.extend((preds > 0.5).cpu().numpy().flatten().tolist())
                epoch_labels.extend(labels.cpu().numpy().flatten().tolist())

            if device.type == 'cuda' and scaler:
                scaler.step(optimizer)
                scaler.update()
            else:
                optimizer.step()

            epoch_loss += batch_loss

        scheduler.step()

        # ─── Validation ──────────────────────────────────────────────────────
        model.eval()
        val_preds = []
        val_labels = []

        with torch.no_grad():
            for seq in val_seqs:
                seq_device = [s.to(device) for s in seq]
                labels = seq_device[-1].y.unsqueeze(1)
                preds = model(seq_device)
                val_preds.extend((preds > 0.5).cpu().numpy().flatten().tolist())
                val_labels.extend(labels.cpu().numpy().flatten().tolist())

        # Metrics
        train_f1 = f1_score(epoch_labels, epoch_preds, zero_division=0)
        val_f1 = f1_score(val_labels, val_preds, zero_division=0)
        val_acc = accuracy_score(val_labels, val_preds)
        val_prec = precision_score(val_labels, val_preds, zero_division=0)
        val_rec = recall_score(val_labels, val_preds, zero_division=0)

        avg_loss = epoch_loss / max(len(train_seqs), 1)

        if epoch % 5 == 0 or epoch == 1 or val_f1 > best_val_f1:
            lr = scheduler.get_last_lr()[0]
            print(f"  Epoch {epoch:3d}/{args.epochs} | Loss: {avg_loss:.4f} | "
                  f"Train F1: {train_f1:.3f} | Val F1: {val_f1:.3f} | "
                  f"Acc: {val_acc:.3f} | Prec: {val_prec:.3f} | Rec: {val_rec:.3f} | "
                  f"LR: {lr:.2e}")

        # Save best model
        if val_f1 > best_val_f1:
            best_val_f1 = val_f1
            best_epoch = epoch
            torch.save({
                'model_state_dict': model.state_dict(),
                'optimizer_state_dict': optimizer.state_dict(),
                'best_val_f1': best_val_f1,
                'best_epoch': best_epoch,
                'norm_stats': norm_stats,
                'model_config': {
                    'node_feat_dim': NODE_FEAT_DIM,
                    'hidden_dim': args.hidden_dim,
                    'lstm_hidden': args.lstm_hidden,
                    'lstm_layers': args.lstm_layers,
                    'num_heads': args.num_heads,
                    'dropout': args.dropout
                },
                'metadata': {
                    'total_events': len(events),
                    'total_snapshots': len(snapshots),
                    'train_sequences': len(train_seqs),
                    'val_sequences': len(val_seqs),
                    'epochs_trained': epoch,
                    'malicious_ips': list(ALL_MALICIOUS),
                    'training_date': time.strftime('%Y-%m-%d %H:%M:%S')
                }
            }, save_path)

    print("-" * 70)
    print(f"\n✅ Training complete!")
    print(f"   Best Val F1: {best_val_f1:.4f} at epoch {best_epoch}")
    print(f"   Model saved: {save_path}")
    print(f"   Norm stats saved with model checkpoint")

    # Final evaluation
    if best_val_f1 > 0:
        print(f"\n   To serve predictions:")
        print(f"     python inference_server.py --port 5050")


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description='Train ST-GNN for anomaly detection')
    parser.add_argument('--data', default='./data/training_data.jsonl', help='Training data path')
    parser.add_argument('--epochs', type=int, default=100, help='Training epochs')
    parser.add_argument('--batch-size', type=int, default=8, help='Batch size')
    parser.add_argument('--lr', type=float, default=1e-3, help='Learning rate')
    parser.add_argument('--hidden-dim', type=int, default=64, help='GraphSAGE hidden dim')
    parser.add_argument('--lstm-hidden', type=int, default=32, help='LSTM hidden dim')
    parser.add_argument('--lstm-layers', type=int, default=2, help='LSTM layers')
    parser.add_argument('--num-heads', type=int, default=4, help='Attention heads')
    parser.add_argument('--dropout', type=float, default=0.3, help='Dropout rate')
    parser.add_argument('--seq-len', type=int, default=5, help='Temporal sequence length')
    parser.add_argument('--window', type=int, default=30, help='Snapshot window (seconds)')
    parser.add_argument('--stride', type=int, default=5, help='Snapshot stride (seconds)')
    parser.add_argument('--cuda', action='store_true', help='Use CUDA (GPU)')
    args = parser.parse_args()

    train(args)
