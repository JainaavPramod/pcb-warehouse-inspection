# AI-Based Warehouse Receiving Inspection

AI-based warehouse receiving inspection system for Printed Circuit Boards (`PCB1`–`PCB4`) using CNN-based visual anomaly detection (**EfficientAD** primary model, **PatchCore** baseline), selective-prediction triage (`ACCEPT`, `HUMAN_REVIEW`, `HOLD_REJECT`), and two-stage blockchain-backed inspection provenance.

## Repository Structure

```text
pcb-warehouse-inspection/
├── README.md
├── ANN_PROJECT_SPECIFICATION.md
├── configs/                  # Model, dataset, and triage threshold configs
├── data/                     # VisA setup instructions & split metadata (raw/processed gitignored)
│   └── splits/               # Saved train / calibration / test split CSVs
├── notebooks/                # Colab & experimentation notebooks
├── src/                      # Core Python modules (data, models, evaluation, backend, blockchain)
├── frontend/                 # React + Vite inspection dashboard
├── contracts/                # Hardhat project & Solidity provenance smart contract
├── tests/                    # Automated test suite
├── artifacts/                # Saved evaluation outputs & audit figures
│   ├── evaluation/           # Metrics JSON, confusion matrices, and split CSVs
│   └── figures/              # Dataset audit & experimental plots
└── docs/                     # Architecture, dataset, and experiment documentation
```

## Dataset Attribution

This project uses the **Amazon Science Visual Anomaly (VisA)** dataset (`pcb1`–`pcb4`), licensed under **CC BY 4.0**:
- Repository: https://github.com/amazon-science/spot-diff
- Registry: https://registry.opendata.aws/visa/
