#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$ROOT_DIR"

HARDHAT_PID=""
BACKEND_PID=""
FRONTEND_PID=""

cleanup() {
  local exit_code=$?
  trap - SIGINT SIGTERM EXIT
  echo ""
  echo "Stopping PCB Warehouse Inspection services..."
  for pid in "$FRONTEND_PID" "$BACKEND_PID" "$HARDHAT_PID"; do
    if [[ -n "$pid" ]] && kill -0 "$pid" 2>/dev/null; then
      kill "$pid" 2>/dev/null || true
    fi
  done
  wait 2>/dev/null || true
  echo "All services stopped."
  exit "$exit_code"
}

trap cleanup SIGINT SIGTERM EXIT

if [[ ! -x "$ROOT_DIR/.venv/bin/uvicorn" ]]; then
  echo "Error: .venv/bin/uvicorn not found. Run: python3.11 -m venv .venv && .venv/bin/pip install -r requirements.txt"
  exit 1
fi
if [[ ! -d "$ROOT_DIR/contracts/node_modules" ]]; then
  echo "Error: contracts/node_modules not found. Run: npm --prefix contracts install"
  exit 1
fi
if [[ ! -d "$ROOT_DIR/frontend/node_modules" ]]; then
  echo "Error: frontend/node_modules not found. Run: npm --prefix frontend install"
  exit 1
fi

wait_for_port() {
  local host="$1"
  local port="$2"
  local label="$3"
  local retries="${4:-60}"
  local i=0
  while (( i < retries )); do
    if "$ROOT_DIR/.venv/bin/python" -c "import socket, sys; s=socket.socket(); s.settimeout(0.5); sys.exit(0 if s.connect_ex(('$host', $port))==0 else 1)"; then
      return 0
    fi
    sleep 0.5
    ((i++))
  done
  echo "Error: Timed out waiting for $label on $host:$port"
  return 1
}

echo "[1/3] Starting local Hardhat blockchain node on 127.0.0.1:8545..."
CI=true npm --prefix "$ROOT_DIR/contracts" run node >/tmp/pcb_hardhat.log 2>&1 &
HARDHAT_PID=$!
wait_for_port "127.0.0.1" 8545 "Hardhat node" 60

echo "      Deploying InspectionProvenance contract to localhost..."
CI=true npm --prefix "$ROOT_DIR/contracts" run deploy:local

echo "[2/3] Starting FastAPI backend on http://127.0.0.1:8000..."
"$ROOT_DIR/.venv/bin/uvicorn" src.backend.main:app --host 127.0.0.1 --port 8000 >/tmp/pcb_backend.log 2>&1 &
BACKEND_PID=$!
wait_for_port "127.0.0.1" 8000 "FastAPI backend" 60

echo "[3/3] Starting Vite React dashboard on http://localhost:5173..."
npm --prefix "$ROOT_DIR/frontend" run dev -- --port 5173 >/tmp/pcb_frontend.log 2>&1 &
FRONTEND_PID=$!
wait_for_port "127.0.0.1" 5173 "Vite frontend" 60

echo ""
echo "=================================================================="
echo " PCB Warehouse Receiving Inspection System is LIVE"
echo "------------------------------------------------------------------"
echo " Frontend Dashboard : http://localhost:5173"
echo " API Docs (Swagger) : http://localhost:8000/docs"
echo " Hardhat RPC Node   : http://127.0.0.1:8545"
echo " Logs               : /tmp/pcb_{hardhat,backend,frontend}.log"
echo " Press Ctrl+C to stop all services cleanly."
echo "=================================================================="
echo ""

wait
