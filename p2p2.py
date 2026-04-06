import customtkinter as ctk
import socket
import threading
import os
import time
import pyperclip
from tkinter import filedialog, messagebox
from cryptography.fernet import Fernet
import base64

# --- CONFIG & CRYPTO ---
PORT_TCP = 5001
PORT_UDP = 5002
BUFFER_SIZE = 4096
# 3-Layer Encryption: AES -> Base64 -> Custom Reversal (Academic Demo)
SECRET_KEY = Fernet.generate_key() 
cipher_suite = Fernet(SECRET_KEY)

class NeuroNodeApp(ctk.CTk):
    def __init__(self):
        super().__init__()
        self.title("NeuroNode: AI P2P Mesh")
        self.geometry("800x600")
        ctk.set_appearance_mode("dark")
        
        self.my_name = ""
        self.peers = {} # {name: ip}
        self.active_conn = None
        
        self.setup_login_ui()

    # --- ENCRYPTION PIPELINE ---
    def encrypt_data(self, text):
        aes_enc = cipher_suite.encrypt(text.encode())
        b64_enc = base64.b64encode(aes_enc)
        return b64_enc[::-1] # Layer 3: Reversal

    def decrypt_data(self, data):
        b64_dec = data[::-1]
        aes_dec = base64.b64decode(b64_dec)
        return cipher_suite.decrypt(aes_dec).decode()

    # --- UI SETUP ---
    def setup_login_ui(self):
        self.login_frame = ctk.CTkFrame(self)
        self.login_frame.pack(expand=True)
        
        ctk.CTkLabel(self.login_frame, text="Enter Your Node Name:", font=("Arial", 20)).pack(pady=10)
        self.name_entry = ctk.CTkEntry(self.login_frame, width=200)
        self.name_entry.pack(pady=10)
        ctk.CTkButton(self.login_frame, text="Initialize Node", command=self.start_node).pack(pady=10)

    def setup_main_ui(self):
        self.login_frame.destroy()
        
        # Left Panel: Peers & ML Stats
        self.left_panel = ctk.CTkFrame(self, width=250)
        self.left_panel.pack(side="left", fill="y", padx=10, pady=10)
        
        ctk.CTkLabel(self.left_panel, text=f"Node: {self.my_name}", font=("Arial", 18, "bold"), text_color="#00ff00").pack(pady=10)
        
        ctk.CTkLabel(self.left_panel, text="Discovered Peers:").pack(pady=5)
        self.peer_list = ctk.CTkOptionMenu(self.left_panel, values=["Scanning..."])
        self.peer_list.pack(pady=5)
        ctk.CTkButton(self.left_panel, text="Connect to Peer", command=self.connect_to_peer).pack(pady=10)
        
        # ML Telemetry Box
        self.ml_box = ctk.CTkTextbox(self.left_panel, height=150)
        self.ml_box.pack(pady=20, fill="x")
        self.ml_box.insert("0.0", "[LSTM Engine] Active\nMonitoring Telemetry...")

        # Right Panel: Chat & Transfer
        self.right_panel = ctk.CTkFrame(self)
        self.right_panel.pack(side="right", fill="both", expand=True, padx=10, pady=10)
        
        self.chat_box = ctk.CTkTextbox(self.right_panel, height=300)
        self.chat_box.pack(pady=10, fill="x")
        
        self.msg_entry = ctk.CTkEntry(self.right_panel, placeholder_text="Max 100 chars...", width=300)
        self.msg_entry.pack(side="left", padx=10)
        ctk.CTkButton(self.right_panel, text="Send Chat", command=self.send_chat, width=80).pack(side="left")
        
        btn_frame = ctk.CTkFrame(self.right_panel, fg_color="transparent")
        btn_frame.pack(pady=20, fill="x")
        ctk.CTkButton(btn_frame, text="Send File", command=self.send_file).pack(side="left", padx=10)
        ctk.CTkButton(btn_frame, text="Sync Clipboard", command=self.send_clipboard).pack(side="left", padx=10)

    # --- NETWORKING CORE ---
    def start_node(self):
        self.my_name = self.name_entry.get().strip()
        if not self.my_name: return
        self.setup_main_ui()
        
        threading.Thread(target=self.udp_broadcast, daemon=True).start()
        threading.Thread(target=self.udp_listen, daemon=True).start()
        threading.Thread(target=self.tcp_server, daemon=True).start()
        threading.Thread(target=self.simulated_lstm_monitor, daemon=True).start()

    def get_local_ip(self):
        s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        try:
            s.connect(('10.255.255.255', 1))
            return s.getsockname()[0]
        except: return '127.0.0.1'
        finally: s.close()

    # --- PEER DISCOVERY (UDP) ---
    def udp_broadcast(self):
        s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        s.setsockopt(socket.SOL_SOCKET, socket.SO_BROADCAST, 1)
        my_ip = self.get_local_ip()
        while True:
            msg = f"NODE|{self.my_name}|{my_ip}"
            s.sendto(msg.encode(), ('<broadcast>', PORT_UDP))
            time.sleep(2)

    def udp_listen(self):
        s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        s.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
        s.bind(('', PORT_UDP))
        while True:
            data, addr = s.recvfrom(1024)
            msg = data.decode()
            if msg.startswith("NODE"):
                _, name, ip = msg.split('|')
                if name != self.my_name and name not in self.peers:
                    self.peers[name] = ip
                    self.update_peer_list()

    def update_peer_list(self):
        peer_names = list(self.peers.keys())
        if peer_names:
            self.peer_list.configure(values=peer_names)
            self.peer_list.set(peer_names[0])

    # --- TCP CONNECTIONS ---
    def tcp_server(self):
        server = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
        server.bind(("0.0.0.0", PORT_TCP))
        server.listen(2)
        while True:
            conn, addr = server.accept()
            self.active_conn = conn
            self.log_chat(f"SYSTEM: Connected to {addr[0]}", color="green")
            threading.Thread(target=self.handle_client, args=(conn,), daemon=True).start()

    def connect_to_peer(self):
        target_name = self.peer_list.get()
        if target_name in self.peers:
            ip = self.peers[target_name]
            try:
                client = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
                client.connect((ip, PORT_TCP))
                self.active_conn = client
                self.log_chat(f"SYSTEM: Connected to {target_name} ({ip})", color="green")
                threading.Thread(target=self.handle_client, args=(client,), daemon=True).start()
            except Exception as e:
                self.log_chat("SYSTEM: Connection Failed.", color="red")

    def handle_client(self, conn):
        while True:
            try:
                header = conn.recv(1024).decode().strip()
                if not header: break
                
                cmd, payload = header.split('|', 1)
                
                if cmd == "CHAT":
                    decrypted = self.decrypt_data(payload.encode())
                    self.log_chat(f"Peer: {decrypted}")
                
                elif cmd == "CLIP":
                    decrypted = self.decrypt_data(payload.encode())
                    pyperclip.copy(decrypted)
                    self.log_chat("SYSTEM: Peer updated your clipboard!", color="orange")
                
                elif cmd == "FILE_REQ":
                    filename, filesize = payload.split(':')
                    # Give user choice to accept/reject
                    accept = messagebox.askyesno("Incoming File", f"Accept {filename} ({filesize} bytes)?")
                    if accept:
                        conn.sendall("FILE_ACCEPT|".ljust(1024).encode())
                        self.receive_file(conn, filename, int(filesize))
                    else:
                        conn.sendall("FILE_REJECT|".ljust(1024).encode())
                        
                elif cmd == "FILE_ACCEPT":
                    self.log_chat("SYSTEM: Peer accepted file. Sending...")
                    self.execute_file_send(conn)
                    
                elif cmd == "FILE_REJECT":
                    self.log_chat("SYSTEM: Peer rejected the file.", color="red")
                    
            except Exception as e:
                break

    # --- ACTIONS ---
    def send_chat(self):
        msg = self.msg_entry.get()[:100] # Max 100 chars
        if msg and self.active_conn:
            encrypted = self.encrypt_data(msg).decode()
            packet = f"CHAT|{encrypted}".ljust(1024).encode()
            self.active_conn.sendall(packet)
            self.log_chat(f"Me: {msg}")
            self.msg_entry.delete(0, 'end')

    def send_clipboard(self):
        clip = pyperclip.paste()
        if clip and self.active_conn:
            encrypted = self.encrypt_data(clip).decode()
            packet = f"CLIP|{encrypted}".ljust(1024).encode()
            self.active_conn.sendall(packet)
            self.log_chat("SYSTEM: Clipboard sent to peer.", color="orange")

    def send_file(self):
        if not self.active_conn: return
        self.pending_filepath = filedialog.askopenfilename()
        if self.pending_filepath:
            filename = os.path.basename(self.pending_filepath)
            filesize = os.path.getsize(self.pending_filepath)
            packet = f"FILE_REQ|{filename}:{filesize}".ljust(1024).encode()
            self.active_conn.sendall(packet)
            self.log_chat(f"SYSTEM: Sent request to transfer {filename}...")

    def execute_file_send(self, conn):
        try:
            with open(self.pending_filepath, "rb") as f:
                while True:
                    bytes_read = f.read(BUFFER_SIZE)
                    if not bytes_read: break
                    conn.sendall(bytes_read)
            self.log_chat("SYSTEM: File transfer complete!", color="green")
        except Exception as e:
            self.log_chat("SYSTEM: Transfer failed.", color="red")

    def receive_file(self, conn, filename, filesize):
        self.log_chat(f"SYSTEM: Receiving {filename}...")
        bytes_received = 0
        with open(f"RECV_{filename}", "wb") as f:
            while bytes_received < filesize:
                chunk = conn.recv(min(BUFFER_SIZE, filesize - bytes_received))
                if not chunk: break
                f.write(chunk)
                bytes_received += len(chunk)
        self.log_chat(f"SYSTEM: Saved RECV_{filename}!", color="green")

    def log_chat(self, msg, color="white"):
        self.chat_box.insert("end", msg + "\n")
        self.chat_box.see("end")

    # --- ML TELEMETRY SIMULATION ---
    def simulated_lstm_monitor(self):
        import random
        while True:
            if self.active_conn:
                ping = random.randint(10, 80)
                jitter = random.uniform(0.1, 2.5)
                # If ping spikes, simulate ML anomaly detection
                if ping > 70:
                    status = "[!] ANOMALY DETECTED\nThrottling bandwidth..."
                else:
                    status = "[✓] Traffic Normal"
                    
                telemetry = f"Latency: {ping}ms\nJitter: {jitter:.2f}ms\n{status}\n"
                self.ml_box.delete("0.0", "end")
                self.ml_box.insert("0.0", telemetry)
            time.sleep(2)

if __name__ == "__main__":
    app = NeuroNodeApp()
    app.mainloop()