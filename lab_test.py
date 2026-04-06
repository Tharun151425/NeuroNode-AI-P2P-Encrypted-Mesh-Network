import customtkinter as ctk
import networkx as nx
import docker
from matplotlib.figure import Figure
from matplotlib.backends.backend_tkagg import FigureCanvasTkAgg

# --- UI Setup ---
ctk.set_appearance_mode("dark")
app = ctk.CTk()
app.title("Network Topology & Container Visualizer")
app.geometry("700x600")

title_label = ctk.CTkLabel(app, text="Live Local Network Graph", font=("Arial", 20, "bold"))
title_label.pack(pady=15)

# --- Matplotlib Canvas Setup ---
fig = Figure(figsize=(6, 4), dpi=100, facecolor='#242424')
ax = fig.add_subplot(111)
ax.set_facecolor('#242424')
canvas = FigureCanvasTkAgg(fig, master=app)
canvas.get_tk_widget().pack(fill="both", expand=True, padx=20, pady=10)

def draw_network_graph():
    ax.clear()
    G = nx.Graph()
    
    # Core Router/Host Node
    G.add_node("Host Machine\n(192.168.1.1)", color='#00ff00', size=2000)
    
    try:
        # Try to connect to local Docker Daemon
        client = docker.from_env()
        containers = client.containers.list()
        
        if not containers:
            raise ValueError("No containers running")
            
        for c in containers:
            name = c.name
            ip = "Virtual IP" # Simplified for this view
            node_label = f"Container:\n{name}"
            G.add_node(node_label, color='#1f6aa5', size=1000)
            G.add_edge("Host Machine\n(192.168.1.1)", node_label)
            
        status_text = f"Status: Live ({len(containers)} Docker Containers Found)"
        
    except Exception as e:
        # FALLBACK: If Docker isn't running, show a simulated environment
        simulated_nodes = ["Laptop_1\n(Victim)", "Kali_Linux\n(Attacker)", "IoT_Camera", "Smart_Bulb"]
        for node in simulated_nodes:
            G.add_node(node, color='#ffaa00', size=1000)
            G.add_edge("Host Machine\n(192.168.1.1)", node)
        
        # Add a malicious connection line for effect
        G.add_edge("Kali_Linux\n(Attacker)", "Laptop_1\n(Victim)", color='red')
        status_text = "Status: Simulated (Docker not running or no containers found)"

    # Get colors and sizes for the graph
    node_colors = [nx.get_node_attributes(G, 'color').get(node, '#1f6aa5') for node in G.nodes()]
    node_sizes = [nx.get_node_attributes(G, 'size').get(node, 1000) for node in G.nodes()]
    edge_colors = [nx.get_edge_attributes(G, 'color').get(edge, 'white') for edge in G.edges()]

    # Draw the graph
    pos = nx.spring_layout(G, seed=42) # Spring layout makes it look like a real network web
    nx.draw(G, pos, ax=ax, with_labels=True, node_color=node_colors, node_size=node_sizes, 
            edge_color=edge_colors, width=2, font_size=9, font_color="white", font_weight="bold")
    
    status_label.configure(text=status_text)
    canvas.draw()

# --- Refresh Button & Status ---
button_frame = ctk.CTkFrame(app, fg_color="transparent")
button_frame.pack(pady=10)

refresh_btn = ctk.CTkButton(button_frame, text="Scan Network / Refresh Graph", command=draw_network_graph)
refresh_btn.pack(side="left", padx=10)

status_label = ctk.CTkLabel(app, text="Status: Waiting for scan...", text_color="gray")
status_label.pack(pady=5)

# Initial draw
draw_network_graph()

app.mainloop()