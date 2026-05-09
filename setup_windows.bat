@echo off
REM ═══════════════════════════════════════════════════════════
REM  NeuroNode — Windows Setup Script
REM  Run: setup_windows.bat (as Administrator for firewall)
REM ═══════════════════════════════════════════════════════════

echo.
echo ╔═══════════════════════════════════════════════╗
echo ║  NeuroNode — Windows Setup                    ║
echo ╚═══════════════════════════════════════════════╝
echo.

REM ─── Check Node.js ──────────────────────────────────────
node --version >nul 2>&1
if %errorlevel% neq 0 (
    echo ❌ Node.js not found. Install from https://nodejs.org
    pause
    exit /b 1
)
echo ✅ Node.js found

REM ─── Check Python ───────────────────────────────────────
python --version >nul 2>&1
if %errorlevel% neq 0 (
    echo ❌ Python not found. Install from https://python.org
    pause
    exit /b 1
)
echo ✅ Python found

REM ─── Backend Setup ──────────────────────────────────────
echo.
echo 📦 Installing backend dependencies...
cd web
call npm install

echo.
echo 🗄️  Setting up database...
if not exist .env copy .example.env .env
call npx prisma generate
call npx prisma db push

REM ─── Frontend Setup ─────────────────────────────────────
echo.
echo 📦 Installing frontend dependencies...
cd client
call npm install
cd ..

REM ─── ML Pipeline Setup ─────────────────────────────────
echo.
echo 🧠 Setting up ML pipeline...
cd ..\ml
pip install -r requirements.txt

REM ─── Firewall ───────────────────────────────────────────
echo.
echo 🔥 Adding firewall rules (requires Admin)...
netsh advfirewall firewall add rule name="NeuroNode TCP" dir=in action=allow protocol=TCP localport=5001 >nul 2>&1
netsh advfirewall firewall add rule name="NeuroNode HTTP" dir=in action=allow protocol=TCP localport=3001 >nul 2>&1
echo    ✅ Firewall rules added (or already exist)

REM ─── Done ───────────────────────────────────────────────
cd ..
echo.
echo ╔═══════════════════════════════════════════════╗
echo ║  ✅ Setup Complete!                            ║
echo ╠═══════════════════════════════════════════════╣
echo ║                                               ║
echo ║  Start the server:                            ║
echo ║    cd web ^&^& npm run dev                      ║
echo ║                                               ║
echo ║  Start ML server (optional):                  ║
echo ║    cd ml ^&^& python inference_server.py        ║
echo ║                                               ║
echo ║  Open in browser:                             ║
echo ║    http://localhost:3001                       ║
echo ║                                               ║
echo ╚═══════════════════════════════════════════════╝
echo.
pause
