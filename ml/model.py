"""
Spatio-Temporal Graph Neural Network (ST-GNN) for Network Anomaly Detection.

Architecture:
    1. GraphSAGE Layers (Spatial) — Aggregate neighbor features to learn
       how each node's behavior relates to its network neighborhood.
    2. LSTM Layer (Temporal) — Capture time-series patterns across
       consecutive graph snapshots.
    3. Multi-Head Attention — Weight important time steps for different
       attack types (sudden worm vs. slow exfiltration).
    4. Classifier Head — Output per-node anomaly probability.

This model processes SEQUENCES of graph snapshots, where each snapshot
represents a time window of network traffic.
"""

import torch
import torch.nn as nn
import torch.nn.functional as F
from torch_geometric.nn import SAGEConv, global_mean_pool, BatchNorm


class GraphEncoder(nn.Module):
    """
    Spatial encoder using GraphSAGE convolutions.
    
    Encodes each graph snapshot into a fixed-size node embedding.
    Uses 2-layer GraphSAGE with batch normalization and residual connections.
    """
    
    def __init__(self, in_channels: int = 8, hidden_channels: int = 64, 
                 out_channels: int = 64, dropout: float = 0.3):
        super().__init__()
        
        self.conv1 = SAGEConv(in_channels, hidden_channels, aggr='mean')
        self.bn1 = BatchNorm(hidden_channels)
        
        self.conv2 = SAGEConv(hidden_channels, hidden_channels, aggr='mean')
        self.bn2 = BatchNorm(hidden_channels)
        
        self.conv3 = SAGEConv(hidden_channels, out_channels, aggr='mean')
        self.bn3 = BatchNorm(out_channels)
        
        # Projection for residual connection (input → hidden)
        self.input_proj = nn.Linear(in_channels, hidden_channels)
        
        self.dropout = nn.Dropout(dropout)
        self.out_channels = out_channels
    
    def forward(self, x, edge_index, edge_attr=None):
        """
        Args:
            x: Node features [num_nodes, in_channels]
            edge_index: Graph connectivity [2, num_edges]
            edge_attr: Edge features (unused by SAGEConv but kept for compatibility)
        
        Returns:
            Node embeddings [num_nodes, out_channels]
        """
        # Layer 1
        h = self.conv1(x, edge_index)
        h = self.bn1(h)
        h = F.elu(h)
        h = self.dropout(h)
        
        # Residual from input
        residual = self.input_proj(x)
        h = h + residual
        
        # Layer 2
        h2 = self.conv2(h, edge_index)
        h2 = self.bn2(h2)
        h2 = F.elu(h2)
        h2 = self.dropout(h2)
        h2 = h2 + h  # Residual connection
        
        # Layer 3
        h3 = self.conv3(h2, edge_index)
        h3 = self.bn3(h3)
        h3 = F.elu(h3)
        
        return h3


class TemporalAttention(nn.Module):
    """
    Multi-head attention over temporal dimension.
    
    Learns which time steps are most informative for anomaly detection.
    For example, the moment a worm starts spreading is more informative
    than the preceding normal traffic.
    """
    
    def __init__(self, embed_dim: int = 32, num_heads: int = 4, dropout: float = 0.1):
        super().__init__()
        self.attention = nn.MultiheadAttention(
            embed_dim=embed_dim,
            num_heads=num_heads,
            dropout=dropout,
            batch_first=True
        )
        self.norm = nn.LayerNorm(embed_dim)
    
    def forward(self, x):
        """
        Args:
            x: [batch, seq_len, embed_dim]
        Returns:
            [batch, seq_len, embed_dim] with attention-weighted features
        """
        attn_out, attn_weights = self.attention(x, x, x)
        return self.norm(x + attn_out), attn_weights


class SpatioTemporalGNN(nn.Module):
    """
    Complete ST-GNN model for network anomaly detection.
    
    Pipeline:
        1. For each time step, encode the graph with GraphSAGE
        2. Stack node embeddings across time → [batch, T, hidden]
        3. LSTM processes temporal sequence
        4. Multi-head attention weights important timesteps
        5. Classifier outputs anomaly score per node
    
    Args:
        node_feat_dim: Input node feature dimensions (default 8)
        hidden_dim: GraphSAGE hidden dimensions
        lstm_hidden: LSTM hidden state size
        lstm_layers: Number of LSTM layers
        num_heads: Attention heads
        dropout: Dropout rate
    """
    
    def __init__(self, node_feat_dim: int = 8, hidden_dim: int = 64,
                 lstm_hidden: int = 32, lstm_layers: int = 2,
                 num_heads: int = 4, dropout: float = 0.3):
        super().__init__()
        
        self.hidden_dim = hidden_dim
        self.lstm_hidden = lstm_hidden
        
        # Spatial encoder
        self.graph_encoder = GraphEncoder(
            in_channels=node_feat_dim,
            hidden_channels=hidden_dim,
            out_channels=hidden_dim,
            dropout=dropout
        )
        
        # Temporal encoder  
        self.lstm = nn.LSTM(
            input_size=hidden_dim,
            hidden_size=lstm_hidden,
            num_layers=lstm_layers,
            batch_first=True,
            dropout=dropout if lstm_layers > 1 else 0,
            bidirectional=True  # Bidirectional for richer temporal context
        )
        
        # Temporal attention (operates on bidirectional LSTM output)
        self.temporal_attention = TemporalAttention(
            embed_dim=lstm_hidden * 2,  # *2 for bidirectional
            num_heads=num_heads,
            dropout=dropout
        )
        
        # Classifier head
        self.classifier = nn.Sequential(
            nn.Linear(lstm_hidden * 2, lstm_hidden),
            nn.ELU(),
            nn.Dropout(dropout),
            nn.Linear(lstm_hidden, 16),
            nn.ELU(),
            nn.Dropout(dropout * 0.5),
            nn.Linear(16, 1)
        )
        
        self._init_weights()
    
    def _init_weights(self):
        """Xavier initialization for stable training."""
        for m in self.modules():
            if isinstance(m, nn.Linear):
                nn.init.xavier_uniform_(m.weight)
                if m.bias is not None:
                    nn.init.zeros_(m.bias)
    
    def forward(self, graph_sequence, return_attention=False):
        """
        Process a temporal sequence of graph snapshots.
        
        Args:
            graph_sequence: List of T PyG Data objects, each with same node ordering
            return_attention: If True, also return attention weights
        
        Returns:
            predictions: [num_nodes, 1] anomaly scores
            attention_weights: [num_nodes, T, T] (optional)
        """
        T = len(graph_sequence)
        
        # Step 1: Encode each graph snapshot spatially
        node_embeddings = []
        for data in graph_sequence:
            h = self.graph_encoder(data.x, data.edge_index, data.edge_attr)
            node_embeddings.append(h)
        
        # Determine the maximum number of nodes across all snapshots
        max_nodes = max(h.size(0) for h in node_embeddings)
        
        # Pad node embeddings to same size and stack
        padded = []
        for h in node_embeddings:
            if h.size(0) < max_nodes:
                pad = torch.zeros(max_nodes - h.size(0), self.hidden_dim, device=h.device)
                h = torch.cat([h, pad], dim=0)
            padded.append(h)
        
        # Stack: [max_nodes, T, hidden_dim]
        temporal_input = torch.stack(padded, dim=1)
        
        # Step 2: LSTM over time for each node
        # Reshape to [max_nodes, T, hidden_dim] (already correct)
        lstm_out, _ = self.lstm(temporal_input)
        # lstm_out: [max_nodes, T, lstm_hidden * 2]
        
        # Step 3: Temporal attention
        attn_out, attn_weights = self.temporal_attention(lstm_out)
        
        # Step 4: Use last timestep's attended output for classification
        final_repr = attn_out[:, -1, :]  # [max_nodes, lstm_hidden * 2]
        
        # Step 5: Classify
        predictions = self.classifier(final_repr)
        
        # Only return predictions for actual nodes (not padding)
        actual_nodes = graph_sequence[-1].num_nodes
        predictions = predictions[:actual_nodes]
        
        if return_attention:
            return predictions, attn_weights[:actual_nodes]
        return predictions
    
    def predict_single(self, graph_data):
        """
        Quick prediction for a single graph (no temporal context).
        Uses the graph encoder + classifier directly.
        """
        self.eval()
        with torch.no_grad():
            h = self.graph_encoder(graph_data.x, graph_data.edge_index)
            # Create fake temporal dimension [nodes, 1, hidden]
            h = h.unsqueeze(1)
            lstm_out, _ = self.lstm(h)
            final = lstm_out[:, -1, :]
            logits = self.classifier(final)
            predictions = torch.sigmoid(logits)
        return predictions


def count_parameters(model):
    """Count total and trainable parameters."""
    total = sum(p.numel() for p in model.parameters())
    trainable = sum(p.numel() for p in model.parameters() if p.requires_grad)
    return total, trainable


if __name__ == '__main__':
    # Architecture summary
    model = SpatioTemporalGNN(
        node_feat_dim=8,
        hidden_dim=64,
        lstm_hidden=32,
        lstm_layers=2,
        num_heads=4,
        dropout=0.3
    )
    
    total, trainable = count_parameters(model)
    print("=" * 60)
    print("  Spatio-Temporal GNN — Architecture Summary")
    print("=" * 60)
    print(f"\n  Total parameters:     {total:,}")
    print(f"  Trainable parameters: {trainable:,}")
    print(f"\n  Components:")
    print(f"    GraphSAGE Encoder: 3 layers (8 → 64 → 64 → 64)")
    print(f"    Bidirectional LSTM: 2 layers (64 → 32×2)")
    print(f"    Multi-Head Attention: 4 heads (64-dim)")
    print(f"    Classifier: 64 → 32 → 16 → 1")
    print(f"\n  Input: Sequence of graph snapshots")
    print(f"  Output: Per-node anomaly score [0, 1]")
    print("=" * 60)
    
    # Quick forward pass test
    from torch_geometric.data import Data
    
    # Create dummy graph sequence
    num_nodes = 5
    seq_len = 5
    
    sequence = []
    for _ in range(seq_len):
        x = torch.randn(num_nodes, 8)
        edge_index = torch.tensor([[0,1,2,3,4,0,1], [1,2,3,4,0,2,3]], dtype=torch.long)
        edge_attr = torch.randn(7, 5)
        data = Data(x=x, edge_index=edge_index, edge_attr=edge_attr, num_nodes=num_nodes)
        sequence.append(data)
    
    model.eval()
    with torch.no_grad():
        preds, attn = model(sequence, return_attention=True)
    
    print(f"\n  Test forward pass:")
    print(f"    Input: {seq_len} graphs × {num_nodes} nodes × 8 features")
    print(f"    Output shape: {preds.shape}")
    print(f"    Predictions: {preds.squeeze().tolist()}")
    print(f"    Attention shape: {attn.shape}")
