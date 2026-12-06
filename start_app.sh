#!/usr/bin/env bash
set -euo pipefail

SCRIPT_PATH="${BASH_SOURCE[0]:-$0}"
ROOT_DIR="$(cd "$(dirname "$SCRIPT_PATH")" && pwd)"
cd "$ROOT_DIR"

HARDHAT_PID=""
BACKEND_PID=""
FRONTEND_PID=""
CLEANED_UP=0

kill_tree() {
  local pid="$1"
  local sig="${2:-TERM}"
  if [[ -z "$pid" ]] || ! kill -0 "$pid" 2>/dev/null; then
    return 0
  fi
  if command -v pgrep >/dev/null 2>&1; then
    local child
    for child in $(pgrep -P "$pid" 2>/dev/null || true); do
      kill_tree "$child" "$sig"
    done
  fi
  kill "-$sig" "$pid" 2>/dev/null || true
}

cleanup() {
  local exit_code=$?
  if [[ "$CLEANED_UP" -eq 1 ]]; then
    return 0
  fi
  CLEANED_UP=1
  trap - INT TERM EXIT
  echo ""
  echo "Stopping PCB Warehouse Inspection services..."
  for pid in "$FRONTEND_PID" "$BACKEND_PID" "$HARDHAT_PID"; do
    kill_tree "$pid" TERM
  done
  sleep 0.5
  for pid in "$FRONTEND_PID" "$BACKEND_PID" "$HARDHAT_PID"; do
    kill_tree "$pid" KILL
  done
  wait 2>/dev/null || true
  echo "All services stopped."
  exit "$exit_code"
}

trap cleanup INT TERM EXIT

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

check_port_free() {
  local host="$1"
  local port="$2"
  local service_name="$3"
  local in_use=0

  if "$ROOT_DIR/.venv/bin/python" -c "import socket, sys; s=socket.socket(); s.settimeout(0.5); rc=s.connect_ex(('$host', $port)); s.close(); sys.exit(0 if rc==0 else 1)"; then
    in_use=1
  elif command -v lsof >/dev/null 2>&1 && lsof -nP -iTCP:"$port" -sTCP:LISTEN >/dev/null 2>&1; then
    in_use=1
  fi

  if [[ "$in_use" -eq 1 ]]; then
    echo "Error: Port $port ($service_name) is already in use by an existing process."
    if command -v lsof >/dev/null 2>&1; then
      lsof -nP -iTCP:"$port" -sTCP:LISTEN || true
    fi
    echo "Please stop the stale process on port $port before running $SCRIPT_PATH."
    exit 1
  fi
}

wait_for_port() {
  local host="$1"
  local port="$2"
  local label="$3"
  local pid="$4"
  local log_file="$5"
  local retries="${6:-60}"
  local i=0

  while [[ "$i" -lt "$retries" ]]; do
    if [[ -n "$pid" ]] && ! kill -0 "$pid" 2>/dev/null; then
      echo "Error: $label (PID $pid) exited unexpectedly before opening $host:$port."
      if [[ -f "$log_file" ]]; then
        echo "--- Last 20 lines of $log_file ---"
        tail -n 20 "$log_file" || true
      fi
      return 1
    fi

    if "$ROOT_DIR/.venv/bin/python" -c "import socket, sys; s=socket.socket(); s.settimeout(0.5); rc=s.connect_ex(('$host', $port)); s.close(); sys.exit(0 if rc==0 else 1)"; then
      return 0
    fi

    sleep 0.5
    i=$((i + 1))
  done

  echo "Error: Timed out waiting for $label on $host:$port"
  if [[ -f "$log_file" ]]; then
    echo "--- Last 20 lines of $log_file ---"
    tail -n 20 "$log_file" || true
  fi
  return 1
}

wait_for_hardhat_rpc() {
  local retries="${1:-40}"
  local i=0
  while [[ "$i" -lt "$retries" ]]; do
    if [[ -n "$HARDHAT_PID" ]] && ! kill -0 "$HARDHAT_PID" 2>/dev/null; then
      echo "Error: Hardhat node exited unexpectedly before RPC became ready."
      tail -n 20 /tmp/pcb_hardhat.log || true
      return 1
    fi
    if "$ROOT_DIR/.venv/bin/python" -c "
import json, urllib.request, sys
opener = urllib.request.build_opener(urllib.request.ProxyHandler({}))
req = urllib.request.Request(
    'http://127.0.0.1:8545',
    data=b'{\"jsonrpc\":\"2.0\",\"method\":\"eth_chainId\",\"params\":[],\"id\":1}',
    headers={'Content-Type': 'application/json'},
)
try:
    with opener.open(req, timeout=1.0) as resp:
        payload = json.loads(resp.read().decode('utf-8'))
        sys.exit(0 if 'result' in payload else 1)
except Exception:
    sys.exit(1)
"; then
      return 0
    fi
    sleep 0.25
    i=$((i + 1))
  done
  echo "Error: Hardhat JSON-RPC did not respond on http://127.0.0.1:8545"
  return 1
}

verify_contract_deployed() {
  "$ROOT_DIR/.venv/bin/python" -c "
import json, pathlib, sys, urllib.request
cfg = pathlib.Path('configs/blockchain_deployment.json')
if not cfg.exists():
    print('Error: configs/blockchain_deployment.json was not written by deploy.js', file=sys.stderr)
    sys.exit(1)
data = json.loads(cfg.read_text(encoding='utf-8'))
addr = data.get('address')
abi = data.get('abi')
if not addr or not abi:
    print('Error: Invalid blockchain_deployment.json (missing address or abi)', file=sys.stderr)
    sys.exit(1)
opener = urllib.request.build_opener(urllib.request.ProxyHandler({}))
req = urllib.request.Request(
    'http://127.0.0.1:8545',
    data=json.dumps({'jsonrpc':'2.0','method':'eth_getCode','params':[addr,'latest'],'id':1}).encode('utf-8'),
    headers={'Content-Type': 'application/json'},
)
with opener.open(req, timeout=2.0) as resp:
    code = json.loads(resp.read().decode('utf-8')).get('result', '0x')
if not code or code == '0x':
    print(f'Error: No bytecode deployed at {addr}', file=sys.stderr)
    sys.exit(1)
print(f'      Verified InspectionProvenance bytecode at {addr}')
"
}

wait_for_backend_health() {
  local retries="${1:-40}"
  local i=0
  while [[ "$i" -lt "$retries" ]]; do
    if [[ -n "$BACKEND_PID" ]] && ! kill -0 "$BACKEND_PID" 2>/dev/null; then
      echo "Error: FastAPI backend exited unexpectedly."
      tail -n 20 /tmp/pcb_backend.log || true
      return 1
    fi
    if "$ROOT_DIR/.venv/bin/python" -c "
import json, urllib.request, sys
opener = urllib.request.build_opener(urllib.request.ProxyHandler({}))
try:
    with opener.open('http://127.0.0.1:8000/api/health', timeout=1.5) as resp:
        data = json.loads(resp.read().decode('utf-8'))
        ok = (
            data.get('status') == 'ok'
            and data.get('database', {}).get('connected') is True
            and data.get('blockchain', {}).get('contract_deployed') is True
        )
        sys.exit(0 if ok else 1)
except Exception:
    sys.exit(1)
"; then
      return 0
    fi
    sleep 0.5
    i=$((i + 1))
  done
  echo "Error: FastAPI /api/health did not become ready with DB and Hardhat contract."
  tail -n 20 /tmp/pcb_backend.log || true
  return 1
}

check_port_free "127.0.0.1" 8545 "Hardhat blockchain node"
check_port_free "127.0.0.1" 8000 "FastAPI backend"
check_port_free "127.0.0.1" 5173 "Vite React frontend"

echo "[1/3] Starting local Hardhat blockchain node on 127.0.0.1:8545..."
CI=true npm --prefix "$ROOT_DIR/contracts" run node >/tmp/pcb_hardhat.log 2>&1 &
HARDHAT_PID=$!
wait_for_port "127.0.0.1" 8545 "Hardhat node" "$HARDHAT_PID" /tmp/pcb_hardhat.log 60
wait_for_hardhat_rpc 40

echo "      Deploying InspectionProvenance contract to localhost..."
CI=true npm --prefix "$ROOT_DIR/contracts" run deploy:local
verify_contract_deployed

echo "[2/3] Starting FastAPI backend on http://127.0.0.1:8000..."
"$ROOT_DIR/.venv/bin/uvicorn" src.backend.main:app --host 127.0.0.1 --port 8000 >/tmp/pcb_backend.log 2>&1 &
BACKEND_PID=$!
wait_for_port "127.0.0.1" 8000 "FastAPI backend" "$BACKEND_PID" /tmp/pcb_backend.log 60
wait_for_backend_health 40

echo "[3/3] Starting Vite React dashboard on http://localhost:5173..."
npm --prefix "$ROOT_DIR/frontend" run dev -- --port 5173 --strictPort >/tmp/pcb_frontend.log 2>&1 &
FRONTEND_PID=$!
wait_for_port "127.0.0.1" 5173 "Vite frontend" "$FRONTEND_PID" /tmp/pcb_frontend.log 60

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
