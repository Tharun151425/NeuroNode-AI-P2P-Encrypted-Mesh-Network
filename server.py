import customtkinter as ctk
import socket
import threading
import os
from tkinter import filedialog

PORT = 5001
BUFFER_SIZE = 4096
conn_socket = None

def get_local_ip():
    s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
    try:
        # Doesn't need internet, just gets the local routing IP
        s.connect(('10.255.255.255', 1))
        IP = s.getsockname()[0]
    except Exception:
        IP = '127.0.0.1'
    finally:
        s.close()
    return IP

def start_server():
    global conn_socket
    host = "0.0.0.0"
    server = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
    server.bind((host, PORT))
    server.listen(1)
    
    local_ip = get_local_ip()
    status_label.configure(text=f"Tell your friend your IP is:\n{local_ip}", text_color="#00ff00")
    
    conn, addr = server.accept()
    conn_socket = conn
    status_label.configure(text=f"Success! Connected to {addr[0]}", text_color="#00ff00")
    
    threading.Thread(target=receive_files, args=(conn,), daemon=True).start()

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
app.title("P2P File Transfer - HOST")
app.geometry("450x350")

ctk.CTkLabel(app, text="HOST DEVICE", font=("Arial", 22, "bold")).pack(pady=10)
status_label = ctk.CTkLabel(app, text="Starting...", font=("Arial", 16))
status_label.pack(pady=10)

file_label = ctk.CTkLabel(app, text="No file selected", text_color="gray")
file_label.pack(pady=15)

ctk.CTkButton(app, text="1. Select File", command=select_file).pack(pady=5)
ctk.CTkButton(app, text="2. Send to Friend", command=send_file, fg_color="#1f6aa5").pack(pady=10)

threading.Thread(target=start_server, daemon=True).start()
app.mainloop()