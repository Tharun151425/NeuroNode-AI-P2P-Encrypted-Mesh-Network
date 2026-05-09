"""
Virus Simulator 2: STEALTH EXFILTRATOR — "The Data Thief"

Simulates an Advanced Persistent Threat (APT) that:
- Connects normally and sends legitimate-looking chat messages
- After a "blending in" period, starts exfiltrating large data blobs
- Sends very large (1-5MB) highly encrypted files at irregular intervals
- High Shannon entropy payloads (mimicking encrypted stolen data)
- Low frequency but massive payload — designed to evade rate-based detection

Usage:
    python simulate_virus_stealth.py --target <server_ip> [--duration 120] [--port 5001]
"""

import socket
import json
import time
import os
import sys
import argparse
import random
import base64
from datetime import datetime


# Normal-looking chat messages for the "blending in" phase
NORMAL_MESSAGES = [
    "hey, how's it going?",
    "did you finish the project?",
    "meeting at 3pm today",
    "can you share the notes?",
    "sounds good, let me check",
    "yeah I'll be there",
    "let me look into that",
    "sure, one moment",
    "thanks for the update",
    "got it, will do",
    "hey are you available?",
    "can we discuss the presentation?",
    "I'll send the files later",
    "no worries, take your time",
    "great work on that report"
]

# Disguised filenames for exfiltration
EXFIL_FILENAMES = [
    'backup_2024_Q4.dat',
    'database_export.sql.gz',
    'user_records_encrypted.bin',
    'financial_report_final.xlsx.enc',
    'credentials_dump.aes',
    'network_config_backup.tar.enc'
]


def generate_encrypted_blob(size_mb: float = 1.0) -> bytes:
    """
    Generate a high-entropy blob mimicking encrypted stolen data.
    
    Real exfiltration tools encrypt data before sending, resulting
    in entropy very close to 8.0 (maximum randomness).
    """
    size_bytes = int(size_mb * 1024 * 1024)
    return os.urandom(size_bytes)


def connect_to_server(ip: str, port: int) -> socket.socket:
    """Establish TCP connection."""
    sock = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
    sock.settimeout(10)
    sock.connect((ip, port))
    print(f"[STEALTH] Connected to {ip}:{port}")
    return sock


def send_json(sock: socket.socket, data: dict):
    """Send JSON message."""
    payload = json.dumps(data) + '\n'
    sock.sendall(payload.encode('utf-8'))


def send_normal_chat(sock: socket.socket):
    """Send a normal-looking chat message."""
    msg = random.choice(NORMAL_MESSAGES)
    send_json(sock, {
        'type': 'chat',
        'text': msg,
        'sender': 'stealth_user'
    })
    return msg


def send_exfil_file(sock: socket.socket, size_mb: float, file_id: str):
    """Send a large encrypted blob (the actual exfiltration)."""
    filename = random.choice(EXFIL_FILENAMES)
    payload = generate_encrypted_blob(size_mb)
    
    # Send file_start
    send_json(sock, {
        'type': 'file_start',
        'filename': filename,
        'size': len(payload),
        'id': file_id,
        'compressed': False,
        'encrypted': True  # Ironic — the malware encrypts its stolen data
    })
    
    # Send in chunks (like a normal file transfer)
    chunk_size = 8192
    for i in range(0, len(payload), chunk_size):
        chunk = payload[i:i+chunk_size]
        send_json(sock, {
            'type': 'file_chunk',
            'id': file_id,
            'data': base64.b64encode(chunk).decode(),
            'iv': os.urandom(12).hex(),
            'tag': os.urandom(16).hex()
        })
        # Slow, stealthy pace
        time.sleep(random.uniform(0.05, 0.15))
    
    # Send file_end
    send_json(sock, {
        'type': 'file_end',
        'id': file_id
    })
    
    return filename, len(payload)


def run_stealth(target_ip: str, port: int = 5001, duration: int = 120):
    """
    Execute the stealth exfiltration simulation.
    
    Behavior:
    1. Connect normally
    2. Phase 1 (30s): Send normal chat messages every 5-15 seconds
    3. Phase 2 (remaining): Alternate between normal chats and large file exfiltrations
    4. Exfiltrations happen at irregular intervals (20-40s apart)
    """
    blend_duration = min(30, duration // 4)
    
    print(f"\n{'='*60}")
    print(f"  🕵️ STEALTH EXFILTRATOR — 'The Data Thief'")
    print(f"  Target: {target_ip}:{port}")
    print(f"  Duration: {duration}s")
    print(f"  Blend-in period: {blend_duration}s")
    print(f"{'='*60}\n")
    
    try:
        sock = connect_to_server(target_ip, port)
    except Exception as e:
        print(f"[STEALTH] Failed to connect: {e}")
        return
    
    time.sleep(1)
    
    start_time = time.time()
    chat_count = 0
    exfil_count = 0
    total_exfil_bytes = 0
    
    # Phase 1: Blend in with normal traffic
    print(f"[STEALTH] Phase 1: Blending in with normal chat traffic...")
    
    try:
        while (time.time() - start_time) < blend_duration:
            msg = send_normal_chat(sock)
            chat_count += 1
            print(f"[STEALTH] Chat ({chat_count}): '{msg}'")
            time.sleep(random.uniform(3, 8))
        
        # Phase 2: Start exfiltration
        print(f"\n[STEALTH] Phase 2: Starting data exfiltration...")
        
        next_exfil_time = time.time() + random.uniform(5, 15)
        
        while (time.time() - start_time) < duration:
            now = time.time()
            
            if now >= next_exfil_time:
                # Exfiltrate a large file
                size_mb = random.uniform(0.5, 3.0)
                file_id = f'exfil_{exfil_count}_{int(now*1000)}'
                
                print(f"[STEALTH] 📤 Exfiltrating {size_mb:.1f} MB...")
                filename, nbytes = send_exfil_file(sock, size_mb, file_id)
                exfil_count += 1
                total_exfil_bytes += nbytes
                print(f"[STEALTH] ✅ Exfiltrated: {filename} ({nbytes/1024/1024:.1f} MB)")
                
                # Schedule next exfiltration at irregular interval
                next_exfil_time = now + random.uniform(15, 40)
            else:
                # Send normal chat to maintain cover
                msg = send_normal_chat(sock)
                chat_count += 1
                time.sleep(random.uniform(3, 8))
    
    except BrokenPipeError:
        print(f"[STEALTH] Connection terminated (quarantined!)")
    except Exception as e:
        print(f"[STEALTH] Error: {e}")
    finally:
        elapsed = time.time() - start_time
        print(f"\n[STEALTH] Simulation complete:")
        print(f"  Chat messages:  {chat_count}")
        print(f"  Files exfiltrated: {exfil_count}")
        print(f"  Total exfil data:  {total_exfil_bytes/1024/1024:.1f} MB")
        print(f"  Duration:          {elapsed:.1f}s")
        sock.close()


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description='Stealth Exfiltrator Simulator')
    parser.add_argument('--target', required=True, help='Target server IP')
    parser.add_argument('--port', type=int, default=5001, help='Target port')
    parser.add_argument('--duration', type=int, default=120, help='Attack duration in seconds')
    
    args = parser.parse_args()
    run_stealth(args.target, args.port, args.duration)
