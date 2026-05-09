"""
Virus Simulator 1: WORM — "The Spreader"

Simulates a network worm that:
- Connects to the NeuroNode TCP server
- Performs ECDH handshake to appear legitimate
- Rapidly sends hundreds of small .bat/.exe/.ps1 files to all peers
- Generates random binary payloads with low entropy (mimicking packed executables)
- Rate: 50+ file_start messages per second (extremely abnormal)

Usage:
    python simulate_virus_worm.py --target <server_ip> [--duration 60] [--port 5001]
"""

import socket
import json
import time
import os
import sys
import argparse
import random
import string
import struct
from datetime import datetime

# Dangerous extensions the worm uses
WORM_EXTENSIONS = ['.exe', '.bat', '.ps1', '.cmd', '.vbs', '.scr', '.msi', '.com']

# Fake filenames
WORM_FILENAMES = [
    'system_update', 'driver_fix', 'security_patch', 'runtime_check',
    'windows_activator', 'crack_v2', 'keygen', 'setup', 'installer',
    'payload', 'backdoor', 'trojan', 'rootkit', 'keylogger'
]


def generate_worm_payload(size: int = 512) -> bytes:
    """
    Generate a worm-like payload with distinctive byte patterns.
    
    Real worms have moderate entropy (4.0-6.0) because they contain
    both executable code (structured) and packed data (random).
    """
    # Mix of structured headers and random data
    header = b'MZ' + struct.pack('<H', random.randint(0, 65535)) * 4  # PE header start
    nop_sled = b'\x90' * random.randint(16, 64)  # NOP sled
    code = bytes(random.getrandbits(8) for _ in range(size - len(header) - len(nop_sled)))
    return header + nop_sled + code


def generate_filename() -> str:
    """Generate a realistic worm filename."""
    name = random.choice(WORM_FILENAMES)
    suffix = ''.join(random.choices(string.digits, k=random.randint(0, 3)))
    ext = random.choice(WORM_EXTENSIONS)
    return f"{name}{suffix}{ext}"


def connect_to_server(ip: str, port: int) -> socket.socket:
    """Establish TCP connection to the target server."""
    sock = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
    sock.settimeout(10)
    sock.connect((ip, port))
    print(f"[WORM] Connected to {ip}:{port}")
    return sock


def send_json(sock: socket.socket, data: dict):
    """Send a JSON message terminated by newline."""
    payload = json.dumps(data) + '\n'
    sock.sendall(payload.encode('utf-8'))


def receive_messages(sock: socket.socket, timeout: float = 2.0):
    """Non-blocking receive of any pending messages."""
    sock.settimeout(timeout)
    try:
        data = sock.recv(4096)
        if data:
            for line in data.decode('utf-8', errors='ignore').strip().split('\n'):
                if line:
                    try:
                        return json.loads(line)
                    except json.JSONDecodeError:
                        pass
    except socket.timeout:
        pass
    except Exception:
        pass
    return None


def run_worm(target_ip: str, port: int = 5001, duration: int = 60):
    """
    Execute the worm simulation.
    
    Behavior:
    1. Connect to target
    2. Wait for handshake (if any)
    3. Flood the server with rapid file transfer requests
    4. Each "file" is a small malicious payload
    """
    print(f"\n{'='*60}")
    print(f"  🦠 WORM SIMULATOR — 'The Spreader'")
    print(f"  Target: {target_ip}:{port}")
    print(f"  Duration: {duration}s")
    print(f"{'='*60}\n")
    
    try:
        sock = connect_to_server(target_ip, port)
    except Exception as e:
        print(f"[WORM] Failed to connect: {e}")
        return
    
    # Wait briefly for any handshake
    time.sleep(1)
    receive_messages(sock, timeout=1)
    
    start_time = time.time()
    files_sent = 0
    bytes_sent = 0
    
    print(f"[WORM] Starting rapid file spam...")
    
    try:
        while (time.time() - start_time) < duration:
            filename = generate_filename()
            payload = generate_worm_payload(random.randint(256, 2048))
            
            # Send file_start
            send_json(sock, {
                'type': 'file_start',
                'filename': filename,
                'size': len(payload),
                'id': f'worm_{files_sent}_{int(time.time()*1000)}',
                'compressed': False,
                'encrypted': False
            })
            
            # Send file data as chunks
            import base64
            chunk_size = 512
            for i in range(0, len(payload), chunk_size):
                chunk = payload[i:i+chunk_size]
                send_json(sock, {
                    'type': 'file_chunk',
                    'id': f'worm_{files_sent}_{int(time.time()*1000)}',
                    'data': base64.b64encode(chunk).decode(),
                    'iv': '0' * 24,
                    'tag': '0' * 32
                })
            
            # Send file_end
            send_json(sock, {
                'type': 'file_end',
                'id': f'worm_{files_sent}_{int(time.time()*1000)}'
            })
            
            files_sent += 1
            bytes_sent += len(payload)
            
            if files_sent % 10 == 0:
                elapsed = time.time() - start_time
                rate = files_sent / elapsed
                print(f"[WORM] Files sent: {files_sent} | Rate: {rate:.1f} files/sec | "
                      f"Total: {bytes_sent/1024:.1f} KB")
            
            # Very short delay to simulate rapid spreading (but not instant)
            time.sleep(random.uniform(0.01, 0.05))
    
    except BrokenPipeError:
        print(f"[WORM] Connection was terminated by target (possibly quarantined!)")
    except Exception as e:
        print(f"[WORM] Error: {e}")
    finally:
        elapsed = time.time() - start_time
        print(f"\n[WORM] Simulation complete:")
        print(f"  Files sent:    {files_sent}")
        print(f"  Total bytes:   {bytes_sent:,}")
        print(f"  Duration:      {elapsed:.1f}s")
        print(f"  Avg rate:      {files_sent/max(elapsed,1):.1f} files/sec")
        sock.close()


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description='Worm Virus Simulator')
    parser.add_argument('--target', required=True, help='Target server IP')
    parser.add_argument('--port', type=int, default=5001, help='Target port')
    parser.add_argument('--duration', type=int, default=60, help='Attack duration in seconds')
    
    args = parser.parse_args()
    run_worm(args.target, args.port, args.duration)
