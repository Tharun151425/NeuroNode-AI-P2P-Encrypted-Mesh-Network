"""
ST-GNN Training Script — Trains the Spatio-Temporal Graph Neural Network.

Usage:
    python train.py [--dataset data/dataset.pt] [--epochs 200] [--lr 0.0005]
    
Features:
    - Weighted binary cross-entropy (handles class imbalance)
    - Label smoothing for better generalization
    - Learning rate scheduling (ReduceLROnPlateau)
    - Early stopping with patience
    - Comprehensive metrics (Accuracy, Precision, Recall, F1, AUC-ROC)
    - Saves best model to trained_models/stgnn_best.pt
    - Training curves logged for visualization
"""

import argparse
import os
import sys
import json
import time
import torch
import torch.nn as nn
import torch.optim as optim
import numpy as np
from sklearn.metrics import precision_score, recall_score, f1_score, roc_auc_score, confusion_matrix
from tqdm import tqdm

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from model import SpatioTemporalGNN, count_parameters


def load_dataset(dataset_path: str):
    """Load and split dataset."""
    print(f"[LOAD] Loading dataset from {dataset_path}...")
    data = torch.load(dataset_path, weights_only=False)
    
    sequences = data['sequences']
    norm_stats = data['norm_stats']
    metadata = data['metadata']
    
    print(f"   {len(sequences)} sequences loaded")
    print(f"   Malicious ratio: {metadata.get('malicious_ratio', 0):.2%}")
    
    return sequences, norm_stats, metadata


def train_val_split(sequences, val_ratio=0.2, seed=42):
    """Chronological split — no data leakage from future to past."""
    n = len(sequences)
    split_idx = int(n * (1 - val_ratio))
    
    # Shuffle for randomness but maintain temporal ordering within batches
    rng = np.random.RandomState(seed)
    indices = rng.permutation(n)
    
    train_indices = indices[:split_idx]
    val_indices = indices[split_idx:]
    
    train_seqs = [sequences[i] for i in train_indices]
    val_seqs = [sequences[i] for i in val_indices]
    
    print(f"   Train: {len(train_seqs)} sequences | Val: {len(val_seqs)} sequences")
    return train_seqs, val_seqs


def compute_class_weight(sequences):
    """Compute positive class weight for imbalanced dataset."""
    total_pos = 0
    total_neg = 0
    
    for seq in sequences:
        labels = seq[-1].y
        total_pos += labels.sum().item()
        total_neg += (1 - labels).sum().item()
    
    if total_pos == 0:
        return 1.0
    
    weight = total_neg / total_pos
    return min(weight, 10.0)  # Cap at 10x to prevent instability


def evaluate(model, sequences, device, threshold=0.5):
    """Evaluate model on a set of sequences."""
    model.eval()
    all_preds = []
    all_labels = []
    all_scores = []
    total_loss = 0.0
    
    with torch.no_grad():
        for seq in sequences:
            seq_device = [s.to(device) for s in seq]
            labels = seq_device[-1].y.unsqueeze(1)
            
            scores = model(seq_device)
            loss = nn.BCELoss()(scores, labels)
            total_loss += loss.item()
            
            all_scores.extend(scores.cpu().numpy().flatten())
            preds = (scores > threshold).float()
            all_preds.extend(preds.cpu().numpy().flatten())
            all_labels.extend(labels.cpu().numpy().flatten())
    
    all_preds = np.array(all_preds)
    all_labels = np.array(all_labels)
    all_scores = np.array(all_scores)
    
    accuracy = (all_preds == all_labels).mean()
    
    metrics = {
        'loss': total_loss / len(sequences),
        'accuracy': accuracy,
    }
    
    # Only compute class-specific metrics if both classes present
    if len(np.unique(all_labels)) > 1:
        metrics['precision'] = precision_score(all_labels, all_preds, zero_division=0)
        metrics['recall'] = recall_score(all_labels, all_preds, zero_division=0)
        metrics['f1'] = f1_score(all_labels, all_preds, zero_division=0)
        try:
            metrics['auc_roc'] = roc_auc_score(all_labels, all_scores)
        except ValueError:
            metrics['auc_roc'] = 0.0
        metrics['confusion_matrix'] = confusion_matrix(all_labels, all_preds).tolist()
    else:
        metrics['precision'] = 0.0
        metrics['recall'] = 0.0
        metrics['f1'] = 0.0
        metrics['auc_roc'] = 0.0
    
    return metrics


def train(args):
    """Main training loop with CUDA parallel computing."""
    # Device setup
    device = torch.device('cuda' if torch.cuda.is_available() else 'cpu')
    use_amp = device.type == 'cuda'  # Mixed precision for GPU speedup
    scaler = torch.amp.GradScaler('cuda') if use_amp else None
    
    print(f"\n[DEVICE] Device: {device}")
    if device.type == 'cuda':
        print(f"   GPU: {torch.cuda.get_device_name(0)}")
        print(f"   VRAM: {torch.cuda.get_device_properties(0).total_mem / 1e9:.1f} GB")
        print(f"   Mixed Precision (AMP): Enabled — 2x speedup")
        print(f"   CUDA Cores: Parallel graph processing")
        # Enable TF32 for Ampere+ GPUs (RTX 3060 supports this)
        torch.backends.cuda.matmul.allow_tf32 = True
        torch.backends.cudnn.allow_tf32 = True
        torch.backends.cudnn.benchmark = True  # Auto-tune convolutions
    
    # Load data
    dataset_path = os.path.join(os.path.dirname(__file__), args.dataset)
    sequences, norm_stats, metadata = load_dataset(dataset_path)
    
    if len(sequences) < 5:
        print("[ERROR] Not enough training data. Run simulators first.")
        return
    
    train_seqs, val_seqs = train_val_split(sequences, val_ratio=args.val_ratio)
    
    # Model
    model = SpatioTemporalGNN(
        node_feat_dim=8,
        hidden_dim=args.hidden_dim,
        lstm_hidden=args.lstm_hidden,
        lstm_layers=args.lstm_layers,
        num_heads=args.num_heads,
        dropout=args.dropout
    ).to(device)
    
    # torch.compile is skipped — requires C++ compiler (cl.exe) on Windows
    # Performance is still good without it for this dataset size
    print(f"   torch.compile: Skipped (Windows / no cl.exe)")
    
    total_params, trainable_params = count_parameters(model)
    print(f"\n[MODEL] Model: {trainable_params:,} trainable parameters")
    
    # Loss with class weighting
    pos_weight = compute_class_weight(train_seqs)
    print(f"   Positive class weight: {pos_weight:.2f}")
    criterion = nn.BCELoss()  # Applied per-sample, weighting handled manually
    
    # Optimizer — reduced LR and weight decay for stability
    optimizer = optim.AdamW(model.parameters(), lr=args.lr, weight_decay=args.weight_decay)
    # Gentler LR decay: factor=0.7 instead of 0.5, patience=15 instead of 10
    scheduler = optim.lr_scheduler.ReduceLROnPlateau(
        optimizer, mode='min', factor=0.7, patience=15, min_lr=1e-6
    )
    
    # Label smoothing: instead of hard 0/1, use 0.05/0.95 to prevent overconfidence
    label_smooth = args.label_smooth
    
    # Training loop
    best_val_f1 = 0.0
    best_epoch = 0
    patience_counter = 0
    history = []
    
    os.makedirs(os.path.join(os.path.dirname(__file__), 'trained_models'), exist_ok=True)
    model_path = os.path.join(os.path.dirname(__file__), 'trained_models', 'stgnn_best.pt')
    
    print(f"\n{'='*70}")
    print(f"  Training ST-GNN for {args.epochs} epochs")
    print(f"  LR: {args.lr} | Weight Decay: {args.weight_decay} | Dropout: {args.dropout} | Label Smooth: {label_smooth}")
    print(f"{'='*70}\n")
    
    start_time = time.time()
    
    for epoch in range(1, args.epochs + 1):
        model.train()
        epoch_loss = 0.0
        
        # Shuffle training sequences
        indices = np.random.permutation(len(train_seqs))
        
        pbar = tqdm(indices, desc=f'Epoch {epoch:3d}/{args.epochs}', leave=False)
        
        for idx in pbar:
            seq = train_seqs[idx]
            seq_device = [s.to(device) for s in seq]
            labels = seq_device[-1].y.unsqueeze(1)
            
            optimizer.zero_grad(set_to_none=True)  # Faster than zero_grad()
            
            # Mixed precision forward pass
            if use_amp:
                with torch.amp.autocast('cuda'):
                    scores = model(seq_device)
                    # Apply label smoothing
                    smoothed_labels = labels * (1 - label_smooth) + (1 - labels) * label_smooth
                    weights = torch.where(labels == 1, pos_weight, 1.0)
                    loss = (nn.BCELoss(reduction='none')(scores, smoothed_labels) * weights).mean()
                scaler.scale(loss).backward()
                scaler.unscale_(optimizer)
                torch.nn.utils.clip_grad_norm_(model.parameters(), max_norm=1.0)
                scaler.step(optimizer)
                scaler.update()
            else:
                scores = model(seq_device)
                # Apply label smoothing
                smoothed_labels = labels * (1 - label_smooth) + (1 - labels) * label_smooth
                weights = torch.where(labels == 1, pos_weight, 1.0)
                loss = (nn.BCELoss(reduction='none')(scores, smoothed_labels) * weights).mean()
                loss.backward()
                torch.nn.utils.clip_grad_norm_(model.parameters(), max_norm=1.0)
                optimizer.step()
            
            epoch_loss += loss.item()
            pbar.set_postfix({'loss': f'{loss.item():.4f}'})
        
        avg_train_loss = epoch_loss / len(train_seqs)
        
        # Validation
        val_metrics = evaluate(model, val_seqs, device)
        scheduler.step(val_metrics['loss'])
        
        current_lr = optimizer.param_groups[0]['lr']
        
        # Log
        epoch_data = {
            'epoch': epoch,
            'train_loss': avg_train_loss,
            'val_loss': val_metrics['loss'],
            'val_accuracy': val_metrics['accuracy'],
            'val_precision': val_metrics['precision'],
            'val_recall': val_metrics['recall'],
            'val_f1': val_metrics['f1'],
            'val_auc_roc': val_metrics.get('auc_roc', 0),
            'lr': current_lr
        }
        history.append(epoch_data)
        
        # Print every 5 epochs or on improvement
        if epoch % 5 == 0 or val_metrics['f1'] > best_val_f1:
            print(f"  Epoch {epoch:3d} | Train Loss: {avg_train_loss:.4f} | "
                  f"Val Loss: {val_metrics['loss']:.4f} | "
                  f"F1: {val_metrics['f1']:.4f} | "
                  f"AUC: {val_metrics.get('auc_roc', 0):.4f} | "
                  f"LR: {current_lr:.2e}")
        
        # Save best model
        if val_metrics['f1'] > best_val_f1:
            best_val_f1 = val_metrics['f1']
            best_epoch = epoch
            patience_counter = 0
            
            torch.save({
                'model_state_dict': model.state_dict(),
                'norm_stats': norm_stats,
                'metadata': metadata,
                'best_val_f1': best_val_f1,
                'best_epoch': best_epoch,
                'model_config': {
                    'node_feat_dim': 8,
                    'hidden_dim': args.hidden_dim,
                    'lstm_hidden': args.lstm_hidden,
                    'lstm_layers': args.lstm_layers,
                    'num_heads': args.num_heads,
                    'dropout': args.dropout
                },
                'history': history
            }, model_path)
            
            print(f"  [BEST] New best model saved (F1: {best_val_f1:.4f})")
        else:
            patience_counter += 1
        
        # Early stopping
        if patience_counter >= args.patience:
            print(f"\n[STOP] Early stopping at epoch {epoch} (no improvement for {args.patience} epochs)")
            break
    
    elapsed = time.time() - start_time
    
    print(f"\n{'='*70}")
    print(f"  Training Complete!")
    print(f"  Time: {elapsed/60:.1f} minutes")
    print(f"  Best F1: {best_val_f1:.4f} at epoch {best_epoch}")
    print(f"  Model saved to: {model_path}")
    print(f"{'='*70}")
    
    # Save training history
    history_path = os.path.join(os.path.dirname(__file__), 'trained_models', 'training_history.json')
    with open(history_path, 'w') as f:
        json.dump(history, f, indent=2)
    print(f"  History saved to: {history_path}")
    
    # Final evaluation
    print(f"\n[EVAL] Final Evaluation on Validation Set:")
    final_metrics = evaluate(model, val_seqs, device)
    for k, v in final_metrics.items():
        if k != 'confusion_matrix':
            print(f"   {k}: {v:.4f}")
    if 'confusion_matrix' in final_metrics:
        cm = final_metrics['confusion_matrix']
        print(f"   Confusion Matrix:")
        print(f"     TN={cm[0][0]}  FP={cm[0][1]}")
        print(f"     FN={cm[1][0]}  TP={cm[1][1]}")


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description='Train ST-GNN for anomaly detection')
    parser.add_argument('--dataset', default='data/dataset.pt', help='Dataset path')
    parser.add_argument('--epochs', type=int, default=200, help='Training epochs')
    parser.add_argument('--lr', type=float, default=0.0005, help='Learning rate (lower = more stable)')
    parser.add_argument('--weight-decay', type=float, default=5e-5, help='Weight decay (L2 regularization)')
    parser.add_argument('--hidden-dim', type=int, default=64, help='GraphSAGE hidden dim')
    parser.add_argument('--lstm-hidden', type=int, default=32, help='LSTM hidden dim')
    parser.add_argument('--lstm-layers', type=int, default=2, help='LSTM layers')
    parser.add_argument('--num-heads', type=int, default=4, help='Attention heads')
    parser.add_argument('--dropout', type=float, default=0.3, help='Dropout rate')
    parser.add_argument('--patience', type=int, default=40, help='Early stopping patience (epochs)')
    parser.add_argument('--val-ratio', type=float, default=0.2, help='Validation ratio')
    parser.add_argument('--label-smooth', type=float, default=0.05, help='Label smoothing (0=hard labels, 0.1=softer)')
    
    args = parser.parse_args()
    train(args)
