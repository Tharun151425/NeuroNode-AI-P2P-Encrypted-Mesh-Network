import customtkinter as ctk
import socket
import threading
import os
import time
import json
import tkinter.messagebox as messagebox
from tkinter import filedialog
try:
    import pyperclip
except ImportError:
    pyperclip = None

try:
    import torch
    import torch.nn as nn
    HAS_TORCH = True
except ImportError:
    HAS_TORCH = False

# Constants
TCP_PORT = 5001
UDP_PORT = 5002
BUFFER_SIZE = 4096
MAGIC_FLAG = b"P2PMAGIC"

# --- Basic LSTM Network Anomaly Model ---
class NetworkLSTM(nn.Module) if HAS_TORCH else object:
    def __init__(self, input_size=3, hidden_layer_size=10, output_size=1):
        if HAS_TORCH:
            super().__init__()
            self.hidden_layer_size = hidden_layer_size
            self.lstm = nn.LSTM(input_size, hidden_layer_size, batch_first=True)
            self.linear = nn.Linear(hidden_layer_size, output_size)

    def forward(self, input_seq):
        if HAS_TORCH:
            lstm_out, _ = self.lstm(input_seq)
            predictions = self.linear(lstm_out[:, -1])
            return predictions

class SimpleNetworkPredictor:
    def __init__(self):
        self.history = []
        if HAS_TORCH:
            self.model = NetworkLSTM()
            self.model.eval()

    def add_data(self, speed, latency, drops):
        self.history.append([speed, latency, drops])
        if len(self.history) > 10:
            self.history.pop(0)

    def predict_anomaly(self):
        if not HAS_TORCH or len(self.history) < 5:
            return False # Not enough data
        
        # Mock prediction: if latency spikes and speed drops drastically in simple rule
        with torch.no_grad():
            seq = torch.tensor([self.history[-5:]], dtype=torch.float32)
            pred = self.model(seq).item()
            # Let's say pred > 0.8 is an anomaly
            return pred > 0.8


class P2PApp(ctk.CTk):
    def __init__(self):
        super().__init__()
        self.title("P2P Local Chat & Transfer")
        self.geometry("700x600")
        
        self.my_name = "User" + str(int(time.time() % 1000))
        self.peers = {} # name -> IP
        self.connected_peers = {} # name -> socket
        
        self.predictor = SimpleNetworkPredictor()
        
        self.setup_ui()
        self.ask_name()
        
        # Start Threads
        threading.Thread(target=self.udp_listener, daemon=True).start()
        threading.Thread(target=self.udp_broadcaster, daemon=True).start()
        threading.Thread(target=self.tcp_server, daemon=True).start()

    def ask_name(self):
        dialog = ctk.CTkInputDialog(text="Enter your display name:", title="Setup")
        name = dialog.get_input()
        if name:
            self.my_name = name
        self.title(f"P2P App - {self.my_name}")

    def setup_ui(self):
        # Peer Discovery
        self.peer_frame = ctk.CTkFrame(self)
        self.peer_frame.pack(pady=10, padx=10, fill="x")
        ctk.CTkLabel(self.peer_frame, text="Discovered Peers:").pack(side="left", padx=5)
        self.peer_dropdown = ctk.CTkOptionMenu(self.peer_frame, values=["Scanning..."])
        self.peer_dropdown.pack(side="left", padx=5)
        ctk.CTkButton(self.peer_frame, text="Connect", command=self.connect_to_peer).pack(side="left", padx=5)
        
        # Connected Peers
        self.conn_frame = ctk.CTkFrame(self)
        self.conn_frame.pack(pady=10, padx=10, fill="x")
        ctk.CTkLabel(self.conn_frame, text="Connected:").pack(side="left", padx=5)
        self.conn_label = ctk.CTkLabel(self.conn_frame, text="None")
        self.conn_label.pack(side="left", padx=5)
        
        # Chat
        self.chat_frame = ctk.CTkFrame(self)
        self.chat_frame.pack(pady=10, padx=10, fill="both", expand=True)
        self.chat_box = ctk.CTkTextbox(self.chat_frame, state="disabled")
        self.chat_box.pack(pady=5, padx=5, fill="both", expand=True)
        
        self.chat_input = ctk.CTkEntry(self.chat_frame, placeholder_text="Chat msg (max 100 chars)")
        self.chat_input.pack(side="left", fill="x", expand=True, padx=5, pady=5)
        ctk.CTkButton(self.chat_frame, text="Send", command=self.send_chat).pack(side="right", padx=5, pady=5)
        
        # Actions (File / Clipboard)
        self.action_frame = ctk.CTkFrame(self)
        self.action_frame.pack(pady=10, padx=10, fill="x")
        ctk.CTkButton(self.action_frame, text="Send File", command=self.send_file).pack(side="left", padx=5)
        ctk.CTkButton(self.action_frame, text="Send Clipboard", command=self.send_clipboard).pack(side="left", padx=5)
        
        # Status
        self.status_label = ctk.CTkLabel(self, text="Ready", text_color="green")
        self.status_label.pack(side="bottom", pady=5)

    def log_chat(self, msg):
        self.chat_box.configure(state="normal")
        self.chat_box.insert("end", msg + "\n")
        self.chat_box.configure(state="disabled")
        self.chat_box.see("end")

    # --- Network Discovery ---
    def udp_listener(self):
        sock = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        sock.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
        sock.bind(("", UDP_PORT))
        while True:
            try:
                data, addr = sock.recvfrom(1024)
                msg = data.decode("utf-8")
                if msg.startswith("P2P:"):
                    name = msg.split(":")[1]
                    if name != self.my_name and name not in self.peers:
                        self.peers[name] = addr[0]
                        self.update_peer_list()
            except Exception:
                pass

    def udp_broadcaster(self):
        sock = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        sock.setsockopt(socket.SOL_SOCKET, socket.SO_BROADCAST, 1)
        while True:
            try:
                msg = f"P2P:{self.my_name}".encode("utf-8")
                sock.sendto(msg, ("<broadcast>", UDP_PORT))
            except Exception:
                pass
            time.sleep(3)

    def update_peer_list(self):
        peers = list(self.peers.keys())
        if peers:
            self.peer_dropdown.configure(values=peers)
            self.peer_dropdown.set(peers[0])

    def fetch_local_ip(self):
        try:
            s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
            s.connect(("10.255.255.255", 1))
            ip = s.getsockname()[0]
            s.close()
            return ip
        except:
            return "127.0.0.1"

    # --- TCP Connections ---
    def tcp_server(self):
        server = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
        server.bind(("0.0.0.0", TCP_PORT))
        server.listen(2)
        while True:
            conn, addr = server.accept()
            threading.Thread(target=self.handle_peer, args=(conn, addr), daemon=True).start()

    def connect_to_peer(self):
        target_name = self.peer_dropdown.get()
        if target_name in self.peers and target_name not in self.connected_peers:
            if len(self.connected_peers) >= 2:
                messagebox.showwarning("Limit", "Max 2 peers supported!")
                return
            ip = self.peers[target_name]
            try:
                s = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
                s.connect((ip, TCP_PORT))
                s.send(json.dumps({"type": "hello", "name": self.my_name}).encode("utf-8"))
                self.connected_peers[target_name] = s
                self.update_connected_label()
                threading.Thread(target=self.handle_peer, args=(s, (ip, TCP_PORT)), daemon=True).start()
                self.log_chat(f"*** Connected to {target_name} ***")
            except Exception as e:
                self.log_chat(f"Failed to connect to {target_name}")

    def update_connected_label(self):
        names = list(self.connected_peers.keys())
        if names:
            self.conn_label.configure(text=", ".join(names))
        else:
            self.conn_label.configure(text="None")

    def handle_peer(self, conn, addr):
        peer_name = "Unknown"
        while True:
            try:
                data = conn.recv(4096)
                if not data: break
                
                try:
                    msg = json.loads(data.decode("utf-8"))
                    mtype = msg.get("type")
                    if mtype == "hello":
                        peer_name = msg.get("name")
                        if peer_name not in self.connected_peers:
                            self.connected_peers[peer_name] = conn
                            self.update_connected_label()
                            self.log_chat(f"*** {peer_name} connected ***")
                    elif mtype == "chat":
                        self.log_chat(f"[{peer_name}]: {msg.get('text')}")
                    elif mtype == "clip":
                        if pyperclip:
                            pyperclip.copy(msg.get('text'))
                            self.status_label.configure(text=f"Clipboard received from {peer_name}")
                    elif mtype == "file_req":
                        fname = msg.get("filename")
                        fsize = msg.get("filesize")
                        ans = messagebox.askyesno("Incoming File", f"Accept {fname} ({fsize} bytes) from {peer_name}?")
                        if ans:
                            conn.send(json.dumps({"type": "file_acc"}).encode("utf-8"))
                            self.receive_file(conn, fname, fsize)
                        else:
                            conn.send(json.dumps({"type": "file_rej"}).encode("utf-8"))
                    elif mtype == "file_rej":
                        self.status_label.configure(text=f"File rejected by {peer_name}")
                except json.JSONDecodeError:
                    pass # handle file streams or binary logic separately
            except Exception as e:
                pass
        
        if peer_name in self.connected_peers:
            del self.connected_peers[peer_name]
            self.update_connected_label()
            self.log_chat(f"*** {peer_name} disconnected ***")
            conn.close()

    # --- Actions ---
    def broadcast_to_peers(self, msg_dict):
        bad_peers = []
        data = json.dumps(msg_dict).encode("utf-8")
        for name, conn in self.connected_peers.items():
            try:
                conn.sendall(data)
            except:
                bad_peers.append(name)
        for name in bad_peers:
            del self.connected_peers[name]
        self.update_connected_label()

    def send_chat(self):
        text = self.chat_input.get()[:100] # Max 100
        if text and self.connected_peers:
            self.broadcast_to_peers({"type": "chat", "text": text})
            self.log_chat(f"[You]: {text}")
            self.chat_input.delete(0, 'end')

    def send_clipboard(self):
        if not pyperclip:
            messagebox.showerror("Error", "pyperclip not installed!")
            return
        text = pyperclip.paste()
        if text and self.connected_peers:
            self.broadcast_to_peers({"type": "clip", "text": text})
            self.status_label.configure(text="Clipboard sent!")

    def send_file(self):
        filepath = filedialog.askopenfilename()
        if not filepath or not self.connected_peers: return
        
        filename = os.path.basename(filepath)
        filesize = os.path.getsize(filepath)
        
        self.status_label.configure(text=f"Requesting to send {filename}...")
        
        def _send():
            # Broadcast to all (for simplicity, assumes first one handles if multiple, actual P2P needs specific peer selection)
            self.broadcast_to_peers({"type": "file_req", "filename": filename, "filesize": filesize})
            
            target_conn = list(self.connected_peers.values())[0] # simplified for now
            # Wait for accept / reject (in a real blocking way or async)
            time.sleep(1) # wait for remote user to press Yes/No
            
            try:
                # Basic simulated LSTM check
                start_time = time.time()
                with open(filepath, "rb") as f:
                    while True:
                        bytes_read = f.read(BUFFER_SIZE)
                        if not bytes_read: break
                        target_conn.sendall(bytes_read)
                        
                        # Dummy LSTM anomaly check:
                        speed = len(bytes_read) / (time.time() - start_time + 0.001)
                        self.predictor.add_data(speed, 0.01, 0)
                        if self.predictor.predict_anomaly():
                            self.status_label.configure(text="LSTM Alert: Anomaly detected! Halting transfer.")
                            break
                        
                self.status_label.configure(text="File sent.")
            except:
                pass
                
        threading.Thread(target=_send, daemon=True).start()

    def receive_file(self, conn, filename, filesize):
        def _recv():
            bytes_received = 0
            start_time = time.time()
            with open(f"RCV_{filename}", "wb") as f:
                while bytes_received < filesize:
                    try:
                        chunk = conn.recv(min(BUFFER_SIZE, filesize - bytes_received))
                        if not chunk: break
                        f.write(chunk)
                        bytes_received += len(chunk)
                        
                        # Speed calc
                        elapsed = time.time() - start_time
                        speed_mbps = (bytes_received / elapsed) / (1024*1024) if elapsed > 0 else 0
                        self.status_label.configure(text=f"Receiving at {speed_mbps:.2f} MB/s -> {bytes_received}/{filesize} bytes")
                    except:
                        break
            self.status_label.configure(text=f"Saved RCV_{filename}")
        threading.Thread(target=_recv, daemon=True).start()

if __name__ == "__main__":
    ctk.set_appearance_mode("dark")
    app = P2PApp()
    app.mainloop()
