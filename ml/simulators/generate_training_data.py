"""
Training Data Generator — Orchestrates normal + attack traffic for ML training.

Generates synthetic traffic data by:
1. Simulating normal client behavior (chat, small files, clipboard sync)
2. Running each virus simulator against the server
3. Labeling events with ground truth (which IPs were attackers)

Usage:
    1. Start the NeuroNode server: cd web && npm run dev
    2. Run this script: python generate_training_data.py --server-ip 127.0.0.1
    3. Build dataset: python dataset_builder.py
    4. Train model: python train.py

The script generates traffic_log.jsonl and labels.json in ml/data/
"""

import json
import time
import os
import sys
import socket
import random
import argparse
import threading
import base64
from datetime import datetime

# Add parent directory to path
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

DATA_DIR = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), 'data')


class NormalClient:
    """Simulates a normal, well-behaved network user."""
    
    def __init__(self, client_id: int, server_ip: str, port: int = 5001):
        self.id = client_id
        self.server_ip = server_ip
        self.port = port
        self.sock = None
        self.running = False
        self.messages_sent = 0
    
    CHAT_MESSAGES = [
        "hey, good morning!", "how's the project going?",
        "I'll send the report shortly", "meeting at 2pm",
        "sounds great, let's do it", "can you check the doc?",
        "just pushed the latest changes", "lunch?",
        "sure, give me 5 minutes", "thanks for the help!",
        "I'll review it tonight", "no problem at all",
        "the deadline is next friday", "got it, will update",
        "can we schedule a call?", "let me know when ready"
    ]
    
    def connect(self):
        try:
            self.sock = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
            self.sock.settimeout(10)
            self.sock.connect((self.server_ip, self.port))
            return True
        except Exception as e:
            print(f"  [Client {self.id}] Connection failed: {e}")
            return False
    
    def send_json(self, data):
        try:
            payload = json.dumps(data) + '\n'
            self.sock.sendall(payload.encode('utf-8'))
            self.messages_sent += 1
        except Exception:
            pass
    
    def send_chat(self):
        msg = random.choice(self.CHAT_MESSAGES)
        self.send_json({
            'type': 'chat',
            'text': msg,
            'sender': f'normal_user_{self.id}'
        })
    
    def send_small_file(self):
        """Send a small, normal file (text, image, document)."""
        extensions = ['.txt', '.pdf', '.png', '.jpg', '.docx']
        filename = f'document_{random.randint(1,100)}{random.choice(extensions)}'
        size = random.randint(100, 5000)
        payload = os.urandom(size)
        
        file_id = f'normal_{self.id}_{int(time.time()*1000)}'
        self.send_json({
            'type': 'file_start',
            'filename': filename,
            'size': size,
            'id': file_id,
            'compressed': False,
            'encrypted': False
        })
        
        self.send_json({
            'type': 'file_chunk',
            'id': file_id,
            'data': base64.b64encode(payload).decode(),
            'iv': '0' * 24,
            'tag': '0' * 32
        })
        
        self.send_json({
            'type': 'file_end',
            'id': file_id
        })
    
    def run(self, duration: float):
        """Run normal traffic for the specified duration."""
        self.running = True
        if not self.connect():
            return
        
        start = time.time()
        
        while (time.time() - start) < duration and self.running:
            action = random.random()
            
            if action < 0.7:
                # 70% chance: send chat
                self.send_chat()
            elif action < 0.9:
                # 20% chance: send small file
                self.send_small_file()
            else:
                # 10% chance: clipboard sync
                self.send_json({
                    'type': 'clipboard',
                    'text': f'clipboard_content_{random.randint(1,1000)}'
                })
            
            # Normal pace: 5-15 seconds between actions
            time.sleep(random.uniform(3, 10))
        
        self.running = False
        try:
            self.sock.close()
        except Exception:
            pass
    
    def stop(self):
        self.running = False


def run_attack_simulator(attack_type: str, server_ip: str, port: int, duration: int):
    """Run a specific virus simulator."""
    base_dir = os.path.dirname(os.path.abspath(__file__))
    
    if attack_type == 'worm':
        from simulators.simulate_virus_worm import run_worm
        run_worm(server_ip, port, duration)
    elif attack_type == 'stealth':
        from simulators.simulate_virus_stealth import run_stealth
        run_stealth(server_ip, port, duration)
    elif attack_type == 'ddos':
        from simulators.simulate_virus_ddos import run_ddos
        run_ddos(server_ip, port, duration, num_connections=10)


def generate_training_data(server_ip: str, port: int = 5001,
                           normal_duration: int = 120,
                           attack_duration: int = 60,
                           num_normal_clients: int = 3,
                           num_sessions: int = 3):
    """
    Generate training data with multiple sessions of normal + attack traffic.
    
    Each session:
    1. Normal clients chat for `normal_duration` seconds
    2. One attack type is launched for `attack_duration` seconds
    3. Normal clients continue during the attack
    """
    os.makedirs(DATA_DIR, exist_ok=True)
    
    # IP that simulators will appear from (same machine)
    attacker_ip = server_ip  # Since we connect from localhost
    
    attack_types = ['worm', 'stealth', 'ddos']
    
    print(f"\n{'='*70}")
    print(f"  🏗️  Training Data Generator")
    print(f"  Server: {server_ip}:{port}")
    print(f"  Normal clients: {num_normal_clients}")
    print(f"  Sessions: {num_sessions}")
    print(f"  Normal duration: {normal_duration}s per session")
    print(f"  Attack duration: {attack_duration}s per attack")
    print(f"{'='*70}\n")
    
    for session in range(num_sessions):
        attack_type = attack_types[session % len(attack_types)]
        
        print(f"\n{'─'*50}")
        print(f"  Session {session + 1}/{num_sessions}: {attack_type.upper()} attack")
        print(f"{'─'*50}\n")
        
        # Start normal clients
        print(f"  Starting {num_normal_clients} normal clients...")
        normal_clients = [NormalClient(i, server_ip, port) for i in range(num_normal_clients)]
        normal_threads = [threading.Thread(target=c.run, args=(normal_duration + attack_duration,), daemon=True) for c in normal_clients]
        
        for t in normal_threads:
            t.start()
        
        # Let normal traffic build up
        print(f"  Generating normal traffic for {normal_duration}s...")
        time.sleep(normal_duration)
        
        # Launch attack
        print(f"\n  🚀 Launching {attack_type} attack for {attack_duration}s...")
        attack_thread = threading.Thread(
            target=run_attack_simulator,
            args=(attack_type, server_ip, port, attack_duration),
            daemon=True
        )
        attack_thread.start()
        attack_thread.join(timeout=attack_duration + 30)
        
        # Wait for normal clients to finish
        for c in normal_clients:
            c.stop()
        for t in normal_threads:
            t.join(timeout=10)
        
        total_normal_msgs = sum(c.messages_sent for c in normal_clients)
        print(f"\n  Session {session + 1} complete:")
        print(f"    Normal messages: {total_normal_msgs}")
        
        # Brief pause between sessions
        if session < num_sessions - 1:
            print(f"    Waiting 10s before next session...")
            time.sleep(10)
    
    # Save labels
    labels = {
        'malicious_ips': [server_ip, '127.0.0.1'],  # Attack simulators connect from localhost
        'attack_types': attack_types[:num_sessions],
        'generated_at': datetime.now().isoformat(),
        'sessions': num_sessions,
        'normal_clients': num_normal_clients
    }
    
    labels_path = os.path.join(DATA_DIR, 'labels.json')
    with open(labels_path, 'w') as f:
        json.dump(labels, f, indent=2)
    
    print(f"\n{'='*70}")
    print(f"  ✅ Training data generation complete!")
    print(f"  Labels saved to: {labels_path}")
    print(f"  Traffic log: {os.path.join(DATA_DIR, 'traffic_log.jsonl')}")
    print(f"\n  Next steps:")
    print(f"    1. python dataset_builder.py")
    print(f"    2. python train.py")
    print(f"{'='*70}")


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description='Generate training data')
    parser.add_argument('--server-ip', default='127.0.0.1', help='NeuroNode server IP')
    parser.add_argument('--port', type=int, default=5001, help='Server TCP port')
    parser.add_argument('--normal-duration', type=int, default=120, help='Normal traffic duration per session')
    parser.add_argument('--attack-duration', type=int, default=60, help='Attack duration per session')
    parser.add_argument('--normal-clients', type=int, default=3, help='Number of normal clients')
    parser.add_argument('--sessions', type=int, default=3, help='Number of training sessions')
    
    args = parser.parse_args()
    
    generate_training_data(
        args.server_ip, args.port,
        args.normal_duration, args.attack_duration,
        args.normal_clients, args.sessions
    )
