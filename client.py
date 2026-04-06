import customtkinter as ctk
import socket
import threading
import os
from tkinter import filedialog

PORT = 5001
BUFFER_SIZE = 4096
conn_socket = None

def connect_to_server():
    global conn_socket
    target_ip = ip_entry.get()
    try:
        client = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
        client.connect((target_ip, PORT))
        conn_socket = client
        status_label.configure(text=f"Success! Connected to {target_ip}", text_color="#00ff00")
        
        threading.Thread(target=receive_files, args=(client,), daemon=True).start()
    except Exception as e:
        status_label.configure(text="Failed to connect. Check IP.", text_color="red")

def receive_files(conn):
    while True:
        try:
            header = conn.recv(1024).decode('utf-8').strip()
            if not header: break
            
            filename, filesize = header.split('|')
            filesize = int(filesize)
            
            status_label.configure(text=f"Receiving {filename}...", text_color="#ffaa00")
            
            bytes_received = 0
            with open(f"RECEIVED_{filename}", "wb") as f:
                while bytes_received < filesize:
                    chunk = conn.recv(min(BUFFER_SIZE, filesize - bytes_received))
                    if not chunk: break
                    f.write(chunk)
                    bytes_received += len(chunk)
                    
            status_label.configure(text=f"Saved: RECEIVED_{filename}", text_color="#00ff00")
        except Exception as e:
            status_label.configure(text="Connection lost.", text_color="red")
            break

def select_file():
    filepath = filedialog.askopenfilename()
    if filepath:
        file_label.configure(text=filepath)

def send_file():
    filepath = file_label.cget("text")
    if not filepath or filepath == "No file selected" or not conn_socket:
        return
        
    def _send():
        try:
            filesize = os.path.getsize(filepath)
            filename = os.path.basename(filepath)
            
            header = f"{filename}|{filesize}".ljust(1024).encode('utf-8')
            status_label.configure(text=f"Sending {filename}...", text_color="#ffaa00")
            
            conn_socket.sendall(header)
            with open(filepath, "rb") as f:
                while True:
                    bytes_read = f.read(BUFFER_SIZE)
                    if not bytes_read: break
                    conn_socket.sendall(bytes_read)
                    
            status_label.configure(text="File Sent Successfully!", text_color="#00ff00")
        except Exception as e:
            status_label.configure(text="Transfer failed.", text_color="red")
            
    threading.Thread(target=_send, daemon=True).start()

# --- GUI ---
ctk.set_appearance_mode("dark")
app = ctk.CTk()
app.title("P2P File Transfer - FRIEND")
app.geometry("450x400")

ctk.CTkLabel(app, text="FRIEND DEVICE", font=("Arial", 22, "bold")).pack(pady=10)

ip_frame = ctk.CTkFrame(app, fg_color="transparent")
ip_frame.pack(pady=10)
ip_entry = ctk.CTkEntry(ip_frame, placeholder_text="Enter Host's IP Address...", width=200)
ip_entry.pack(side="left", padx=10)
ctk.CTkButton(ip_frame, text="Connect", command=connect_to_server, width=80).pack(side="left")

status_label = ctk.CTkLabel(app, text="Waiting to connect...", font=("Arial", 16))
status_label.pack(pady=10)

file_label = ctk.CTkLabel(app, text="No file selected", text_color="gray")
file_label.pack(pady=15)

ctk.CTkButton(app, text="1. Select File", command=select_file).pack(pady=5)
ctk.CTkButton(app, text="2. Send to Host", command=send_file, fg_color="#1f6aa5").pack(pady=10)

app.mainloop()