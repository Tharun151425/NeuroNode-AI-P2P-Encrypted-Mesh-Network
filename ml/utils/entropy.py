"""
Shannon Entropy Calculator for Network Traffic Analysis.

Computes the information-theoretic entropy of byte sequences.
High entropy (>7.5) typically indicates:
  - Encrypted data (AES/TLS payloads)
  - Compressed archives (zip, gz)
  - Obfuscated malware payloads

Low entropy (<3.0) typically indicates:
  - Plain text (ASCII/UTF-8)
  - Structured data (JSON, XML)
  - Repeated patterns (padding, NOP sleds)
"""

import math
from collections import Counter
from typing import Union


def shannon_entropy(data: Union[bytes, str]) -> float:
    """
    Calculate Shannon entropy of a byte sequence.
    
    Args:
        data: bytes or string to analyze
        
    Returns:
        float: Entropy value in bits (0.0 to 8.0)
               0.0 = completely uniform
               8.0 = maximum randomness
    """
    if isinstance(data, str):
        data = data.encode('utf-8')
    
    if len(data) == 0:
        return 0.0
    
    byte_counts = Counter(data)
    total = len(data)
    
    entropy = 0.0
    for count in byte_counts.values():
        if count > 0:
            p = count / total
            entropy -= p * math.log2(p)
    
    return round(entropy, 4)


def entropy_features(data: Union[bytes, str]) -> dict:
    """
    Compute extended entropy features for ML model.
    
    Returns:
        dict with:
          - entropy: Shannon entropy (0-8)
          - normalized_entropy: entropy / 8.0 (0-1)
          - byte_diversity: unique bytes / 256 (0-1)
          - is_likely_encrypted: bool
          - is_likely_text: bool
    """
    if isinstance(data, str):
        data = data.encode('utf-8')
    
    if len(data) == 0:
        return {
            'entropy': 0.0,
            'normalized_entropy': 0.0,
            'byte_diversity': 0.0,
            'is_likely_encrypted': False,
            'is_likely_text': True
        }
    
    ent = shannon_entropy(data)
    unique_bytes = len(set(data))
    
    return {
        'entropy': ent,
        'normalized_entropy': round(ent / 8.0, 4),
        'byte_diversity': round(unique_bytes / 256.0, 4),
        'is_likely_encrypted': ent > 7.5 and unique_bytes > 200,
        'is_likely_text': ent < 5.0 and unique_bytes < 100
    }


if __name__ == '__main__':
    # Quick test
    import os
    
    print("=== Entropy Calculator Test ===")
    
    # Plain text
    text = b"Hello World! This is a normal chat message."
    print(f"Plain text:     {shannon_entropy(text):.4f} bits")
    
    # Random bytes (simulating encrypted data)
    random_data = os.urandom(1024)
    print(f"Random bytes:   {shannon_entropy(random_data):.4f} bits")
    
    # Repeated pattern (NOP sled / padding)
    nops = b'\x90' * 1024
    print(f"Repeated byte:  {shannon_entropy(nops):.4f} bits")
    
    # JSON data
    json_data = b'{"type":"chat","text":"hello","sender":"user1","timestamp":"2024-01-01T00:00:00"}'
    print(f"JSON payload:   {shannon_entropy(json_data):.4f} bits")
    
    # Executable header (simulated)
    exe_header = b'MZ' + os.urandom(100) + b'\x00' * 50 + os.urandom(200)
    print(f"EXE-like data:  {shannon_entropy(exe_header):.4f} bits")
