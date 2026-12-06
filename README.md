# PCB Warehouse Receiving Inspection & Provenance

An end-to-end warehouse receiving inspection system for Printed Circuit Boards (`PCB1`–`PCB4`) combining unsupervised CNN visual anomaly detection (**EfficientAD** ONNX, benchmarked against **PatchCore**), 3-zone calibrated selective-prediction triage (`ACCEPT_RECOMMENDED`, `HUMAN_VERIFICATION`, `HOLD_REJECT_RECOMMENDED`), and two-stage Ethereum/Hardhat SHA-256 inspection provenance. Incoming board images are scored and localized via 256×256 heatmaps, anchored on-chain immediately after inference, reviewed by QA engineers when escalated, and cryptographically verifiable against off-chain tampering.

## Architecture Pipeline

```text
  [1] Image Intake (Upload / Held-Out VisA Test Sample)
          │
          ▼
  [2] EfficientAD ONNX (256x256 RGB, CPUExecutionProvider)
          │  ──► Anomaly Score + Pixel Localization Heatmap
          ▼
  [3] 3-Zone Calibrated Triage (T_low, T_high from 30% Cal Split)
          │  ──► ACCEPT_RECOMMENDED | HUMAN_VERIFICATION | HOLD_REJECT_RECOMMENDED
          ▼
  [4] Stage 1 On-Chain Evidence Lock (registerInspection)
          │  ──► SHA-256(SHA-256(image_bytes) || SHA-256(canonical_metadata))
          ▼
  [5] Human-in-the-Loop QA Sign-Off (ACCEPT / HOLD / REJECT)
          │
          ▼
  [6] Stage 2 On-Chain Decision Lock (recordFinalDecision)
          │  ──► Decision Hash + Inspector ID + Timestamp
          ▼
  [7] Cryptographic Verification (/api/inspections/{id}/verify -> VERIFIED / TAMPERED)
```

## Experimental Evaluation Summary

All metrics are evaluated on the **70% held-out VisA test split** (`N = 562`: `282` normal, `280` anomalous across `PCB1`–`PCB4`) under a strict zero-leakage protocol:
- **Normal-Only Training (`3,614` images):** Used exclusively to fit EfficientAD and PatchCore.
- **Calibration (`240` images, 30% stratified):** Used to calibrate `T_opt`, `T_low`, `T_high`, and `T_pix`.
- **Held-Out Test (`562` images, 70% stratified):** Locked out of training and threshold calibration.

| Model | Subset | Accuracy | Image AUROC | F1 | MCC | FAR | FRR | Pixel AUROC | Latency (ms) | Disk (MB) |
|---|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| EfficientAD | PCB1 | 0.8429 | 0.9249 | 0.8406 | 0.6860 | 0.1714 | 0.1429 | 0.9912 | 47.61 | 71.72 |
| EfficientAD | PCB2 | 0.8857 | 0.9655 | 0.8873 | 0.7717 | 0.1000 | 0.1286 | 0.9791 | 47.66 | 71.72 |
| EfficientAD | PCB3 | 0.9007 | 0.9730 | 0.9000 | 0.8014 | 0.1000 | 0.0986 | 0.9904 | 46.95 | 71.72 |
| EfficientAD | PCB4 | 0.9149 | 0.9704 | 0.9178 | 0.8329 | 0.0429 | 0.1268 | 0.9527 | 47.12 | 71.72 |
| **EfficientAD** | **Macro Avg** | **0.8860** | **0.9585** | **0.8864** | **0.7730** | **0.1036** | **0.1242** | **0.9784** | **47.34** | **71.72** |
| PatchCore | PCB1 | 0.8571 | 0.9292 | 0.8630 | 0.7169 | 0.1000 | 0.1857 | 0.9961 | 112.83 | 637.50 |
| PatchCore | PCB2 | 0.8714 | 0.9334 | 0.8767 | 0.7456 | 0.0857 | 0.1714 | 0.9845 | 111.45 | 635.70 |
| PatchCore | PCB3 | 0.8440 | 0.9408 | 0.8382 | 0.6889 | 0.1857 | 0.1268 | 0.9818 | 112.04 | 638.11 |
| PatchCore | PCB4 | 0.9220 | 0.9815 | 0.9220 | 0.8441 | 0.0714 | 0.0845 | 0.9855 | 113.05 | 637.50 |
| **PatchCore** | **Macro Avg** | **0.8736** | **0.9462** | **0.8750** | **0.7489** | **0.1107** | **0.1421** | **0.9870** | **112.34** | **637.20** |

Under 3-zone selective prediction at 30% target human escalation coverage (28.47% realized), EfficientAD reduces pooled False Acceptance Rate (FAR) from `0.1036` to `0.0107` (100% ideal human review) and `0.0228` (95% simulated human accuracy). See [docs/EVALUATION_REPORT.md](docs/EVALUATION_REPORT.md) and [artifacts/evaluation/complete_evaluation_summary.csv](artifacts/evaluation/complete_evaluation_summary.csv) for full confusion counts, pixel localization metrics, risk-coverage tables, and training loss convergence.

## Repository Structure

```text
pcb-warehouse-inspection/
├── README.md
├── ANN_PROJECT_SPEC.md
├── requirements.txt
├── start_app.sh                    # One-command launcher (Hardhat + FastAPI + Vite)
├── configs/
│   └── blockchain_deployment.json  # Deployed InspectionProvenance address & ABI
├── contracts/
│   ├── contracts/
│   │   └── InspectionProvenance.sol
│   ├── scripts/deploy.js
│   ├── test/InspectionProvenance.test.js
│   └── hardhat.config.js
├── src/
│   ├── backend/                    # FastAPI app, SQLAlchemy ORM (6 tables), Pydantic schemas
│   ├── blockchain/                 # Canonical SHA-256 hashing & Web3.py contract client
│   ├── evaluation/                 # Evaluation metrics pack compiler
│   └── models/                     # EfficientAD ONNX Runtime service & 3-zone triage
├── frontend/
│   └── src/                        # React 19 + Vite + Tailwind QC dashboard
├── scripts/
│   └── fetch_test_samples.py       # Fetches held-out VisA test samples into data/test_samples/
├── notebooks/
│   ├── 01_visa_dataset_audit.ipynb
│   └── 02_train_and_evaluate_models.ipynb
├── artifacts/
│   ├── evaluation/                 # Split CSVs, calibrated thresholds, metrics JSON/CSV
│   └── figures/                    # Audit overlays, loss curves, confusion matrices, heatmaps
├── data/
│   ├── splits/                     # Split metadata documentation
│   └── test_samples/               # Optional local held-out test images (gitignored)
├── docs/
│   └── EVALUATION_REPORT.md
└── tests/
    └── test_backend_api.py
```

## Prerequisites

- **Python** 3.11+
- **Node.js** 18+ and **npm**
- **PostgreSQL** (optional; defaults to local SQLite at `data/warehouse_inspection.db` when `DATABASE_URL` is unset)

## Setup & Installation

1. **Clone the repository and create a Python virtual environment:**
   ```bash
   git clone https://github.com/JainaavPramod/pcb-warehouse-inspection.git
   cd pcb-warehouse-inspection
   python3.11 -m venv .venv
   .venv/bin/pip install -r requirements.txt
   ```

2. **Install Hardhat contract and React frontend dependencies:**
   ```bash
   npm --prefix contracts install
   npm --prefix frontend install
   ```

3. **Obtain or export ONNX model weights (`exported_models/`):**
   Model binaries are excluded from Git via `.gitignore`. Run [notebooks/02_train_and_evaluate_models.ipynb](notebooks/02_train_and_evaluate_models.ipynb) (Colab T4 or Kaggle GPU) to train and export the EfficientAD ONNX models, then place the exported weights under:
   ```text
   exported_models/efficientad/{pcb1,pcb2,pcb3,pcb4}/exported/model.onnx
   ```
   (alongside any `model.onnx.data` external tensor file emitted by ONNX export; `exported_models/{pcb1..pcb4}/efficientad/model.onnx` is also detected automatically).

4. **Optional — fetch held-out VisA test samples locally:**
   ```bash
   .venv/bin/python scripts/fetch_test_samples.py
   ```
   This downloads 3 normal and 3 anomalous images per PCB subset (`24` unseen test images total) strictly from the `test` split in `artifacts/evaluation/pcb{1..4}_splits.csv` into `data/test_samples/{pcb1..pcb4}/` via HTTP Range tar scanning (with full-archive fallback).

## Running the Application

### Option A: One-Command Launch

```bash
./start_app.sh
```

This starts the Hardhat node (`127.0.0.1:8545`), deploys `InspectionProvenance`, starts the FastAPI backend (`127.0.0.1:8000`), and launches the Vite frontend (`localhost:5173`).

### Option B: Manual 3-Terminal Launch

**Terminal 1 — Local Hardhat node & contract deployment:**
```bash
npm --prefix contracts run node
```
Once the node is listening on `127.0.0.1:8545`, deploy the smart contract from another shell:
```bash
npm --prefix contracts run deploy:local
```

**Terminal 2 — FastAPI backend:**
```bash
.venv/bin/uvicorn src.backend.main:app --host 127.0.0.1 --port 8000
```

**Terminal 3 — Vite React frontend:**
```bash
npm --prefix frontend run dev -- --port 5173 --strictPort
```

**Local URLs:**
- **Frontend Dashboard:** http://localhost:5173
- **API Docs (Swagger):** http://localhost:8000/docs

*(Optional PostgreSQL: export `DATABASE_URL="postgresql+psycopg2://user:password@localhost:5432/pcb_inspection"` before starting uvicorn.)*

## Running Tests

**Smart contract unit tests (Hardhat):**
```bash
CI=true npm --prefix contracts test
```

**Backend, ONNX inference, and end-to-end provenance tests (Pytest):**
Start a local Hardhat node and deploy the contract first (`npm --prefix contracts run node` and `npm --prefix contracts run deploy:local`) so the live on-chain provenance test executes without skipping, then run:
```bash
.venv/bin/pytest -v tests/test_backend_api.py
```

**Frontend production build check:**
```bash
npm --prefix frontend run build
```

## Dataset Attribution

This project uses the **Amazon Science Visual Anomaly (VisA)** dataset (`pcb1`–`pcb4` subsets), licensed under **CC BY 4.0**:
- Repository: https://github.com/amazon-science/spot-diff
- AWS Open Data Registry: https://registry.opendata.aws/visa/
