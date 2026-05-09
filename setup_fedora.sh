#!/bin/bash
# ═══════════════════════════════════════════════════════════
#  NeuroNode — Fedora / Linux Setup Script
#  Run: chmod +x setup_fedora.sh && ./setup_fedora.sh
# ═══════════════════════════════════════════════════════════

set -e

echo "╔═══════════════════════════════════════════════╗"
echo "║  NeuroNode — Linux/Fedora Setup               ║"
echo "╚═══════════════════════════════════════════════╝"
echo ""

# ─── Check / Install Node.js ─────────────────────────────
if command -v node &> /dev/null; then
    NODE_VER=$(node --version)
    echo "✅ Node.js $NODE_VER found"
else
    echo "📦 Installing Node.js..."
    if command -v dnf &> /dev/null; then
        sudo dnf install -y nodejs npm
    elif command -v apt &> /dev/null; then
        curl -fsSL https://deb.nodesource.com/setup_20.x | sudo -E bash -
        sudo apt install -y nodejs
    elif command -v pacman &> /dev/null; then
        sudo pacman -Sy --noconfirm nodejs npm
    else
        echo "❌ Unsupported package manager. Install Node.js manually."
        exit 1
    fi
fi

# ─── Check / Install Python ──────────────────────────────
if command -v python3 &> /dev/null; then
    PY_VER=$(python3 --version)
    echo "✅ $PY_VER found"
else
    echo "📦 Installing Python..."
    if command -v dnf &> /dev/null; then
        sudo dnf install -y python3 python3-pip
    elif command -v apt &> /dev/null; then
        sudo apt install -y python3 python3-pip python3-venv
    elif command -v pacman &> /dev/null; then
        sudo pacman -Sy --noconfirm python python-pip
    fi
fi

# ─── Backend Setup ────────────────────────────────────────
echo ""
echo "📦 Installing backend dependencies..."
cd web
npm install

echo ""
echo "🗄️  Setting up database..."
cp -n .example.env .env 2>/dev/null || true
npx prisma generate
npx prisma db push

# ─── Frontend Setup ───────────────────────────────────────
echo ""
echo "📦 Installing frontend dependencies..."
cd client
npm install
cd ..

# ─── ML Pipeline Setup ───────────────────────────────────
echo ""
echo "🧠 Setting up ML pipeline..."
cd ../ml
pip3 install -r requirements.txt --user 2>/dev/null || pip install -r requirements.txt --user

# ─── Firewall ────────────────────────────────────────────
echo ""
echo "🔥 Opening firewall ports (5001, 3001)..."
if command -v firewall-cmd &> /dev/null; then
    sudo firewall-cmd --add-port=5001/tcp --permanent 2>/dev/null || true
    sudo firewall-cmd --add-port=3001/tcp --permanent 2>/dev/null || true
    sudo firewall-cmd --reload 2>/dev/null || true
    echo "   ✅ firewalld rules added"
elif command -v ufw &> /dev/null; then
    sudo ufw allow 5001/tcp 2>/dev/null || true
    sudo ufw allow 3001/tcp 2>/dev/null || true
    echo "   ✅ ufw rules added"
else
    echo "   ⚠️  No firewall manager detected. Open ports 3001 and 5001 manually."
fi

# ─── Done ─────────────────────────────────────────────────
cd ..
echo ""
echo "╔═══════════════════════════════════════════════╗"
echo "║  ✅ Setup Complete!                            ║"
echo "╠═══════════════════════════════════════════════╣"
echo "║                                               ║"
echo "║  Start the server:                            ║"
echo "║    cd web && npm run dev                      ║"
echo "║                                               ║"
echo "║  Start ML server (optional):                  ║"
echo "║    cd ml && python3 inference_server.py       ║"
echo "║                                               ║"
echo "║  Open in browser:                             ║"
echo "║    http://localhost:3001                       ║"
echo "║                                               ║"
echo "╚═══════════════════════════════════════════════╝"
