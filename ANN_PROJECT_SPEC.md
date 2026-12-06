# AI-Based Warehouse Receiving Inspection Using CNN-Based Anomaly Detection and Blockchain-Backed Inspection Provenance

**Project Domain:** Artificial Intelligence, Deep Learning, Computer Vision, Industrial Quality Inspection, Blockchain  
**Academic Subject:** Artificial Neural Networks and Deep Learning  
**Department:** Computer Science and Engineering (Artificial Intelligence and Machine Learning)  
**Primary Deep Learning Architecture:** Trainable CNN-based industrial visual anomaly detection (EfficientAD) with a memory-bank baseline (PatchCore)  
**Primary Dataset:** Amazon Science Visual Anomaly (VisA) Dataset  
**Initial Product Category:** Printed Circuit Boards (PCBs)

---

# 1. Project Overview

## 1.1 Project Idea

This project develops an AI-based warehouse receiving inspection system that uses Convolutional Neural Networks (CNNs) to identify and localize visual defects in incoming products.

The initial implementation focuses exclusively on **Printed Circuit Boards (PCBs)**.

When manufactured PCBs arrive at a warehouse, they must be inspected before entering inventory. Defects such as scratches, damaged tracks, cracks, missing components, and misplaced components compromise product reliability. Manual visual inspection is slow, inconsistent, and difficult to scale.

The proposed system uses deep learning to analyze PCB images, localize anomalous regions via heatmaps, route uncertain cases to human inspectors through a selective-prediction triage policy, and anchor cryptographic hashes of inspection evidence and decisions onto a local blockchain for tamper-evident auditability.

The project combines:

1. Trainable CNN-based visual anomaly detection (EfficientAD) benchmarked against a frozen-feature baseline (PatchCore).
2. Automated pixel-level defect localization.
3. Selective-prediction triage (Accept / Human Review / Hold-Reject) using calibrated anomaly-score thresholds.
4. Human-in-the-loop verification.
5. Product-specific inspection profiles (`PCB1`–`PCB4`).
6. Two-stage blockchain-backed inspection provenance.
7. A streamlined warehouse receiving web interface.

## 1.2 Core Objective

Develop a deep-learning inspection pipeline that determines whether an incoming PCB visually conforms to its expected defect-free reference condition, highlights suspicious regions, and assists warehouse personnel in deciding whether to accept, manually verify, or reject the item—without blindly trusting uncertain AI predictions.

## 1.3 Warehouse Receiving Workflow

1. A supplier sends a shipment of PCBs to the warehouse.
2. The warehouse operator registers the shipment and selects the registered PCB product profile (`PCB1`–`PCB4`).
3. An image of the incoming PCB is uploaded for inspection.
4. The CNN anomaly detection service analyzes the image and outputs an anomaly score and localization heatmap.
5. **On-Chain Stage 1 (`registerInspection`):** Immediately after inference, the system computes a canonical SHA-256 evidence hash (raw image bytes + AI prediction metadata + model version) and records it on the blockchain.
6. The inspection policy evaluates the anomaly score against experimentally calibrated thresholds to recommend Acceptance, Human Verification, or Hold/Reject.
7. For escalated or held items, a human inspector reviews the heatmap and records the final receiving decision.
8. **On-Chain Stage 2 (`recordFinalDecision`):** The final human decision, inspector ID, and decision hash are anchored to the existing on-chain inspection record.

---

# 2. Problem Statement

Warehouse receiving is a critical quality gate in the supply chain. Incoming PCBs can exhibit subtle defects—scratches, dents, cracks, discoloration, missing components, or misplaced components—that manual inspection frequently misses.

Beyond raw defect detection, a practical warehouse receiving system must answer key operational and audit questions:

- Which specific PCB design is being inspected?
- Where on the board is the suspected defect located?
- When is an AI prediction too borderline to trust automatically?
- How much does human escalation reduce False Acceptance Rate (FAR) per unit of manual review effort?
- Which exact model version produced the inspection result?
- Can both the original AI evidence and the final human decision be independently verified as untampered later?

---

# 3. Scope and Boundaries

## 3.1 Selected Product Category

**Printed Circuit Boards (PCBs)** using the four PCB subsets in the Amazon Science VisA dataset:

- `PCB1`
- `PCB2`
- `PCB3`
- `PCB4`

Because each subset represents a distinct PCB layout, each is registered as a separate product profile with its own trained model weights and calibrated thresholds.

## 3.2 In-Scope Visual Defects

- Surface scratches, dents, and irregularities.
- Color abnormalities and cracks.
- Missing or misplaced electronic components.
- Other visual anomalies annotated in the VisA PCB subsets.

## 3.3 Out of Scope

- Non-PCB product categories (packaging, food, mechanical parts, etc.).
- Electrical continuity, functional testing, or hidden internal defects.
- Real-time conveyor camera hardware or multi-organization production blockchain deployment.
- Full Enterprise Resource Planning (ERP) modules (inventory accounting, purchase order approvals, HR/employee management).

A visually normal PCB is not guaranteed to be electrically functional.

---

# 4. Dataset Selection and Data Strategy

## 4.1 Primary Dataset: Amazon Science VisA

- **Name:** Visual Anomaly Dataset (VisA)
- **Publisher:** Amazon Science (ECCV 2022)
- **Repository:** https://github.com/amazon-science/spot-diff
- **Download Archive:** https://amazon-visual-anomaly.s3.us-west-2.amazonaws.com/VisA_20220922.tar
- **Registry:** https://registry.opendata.aws/visa/
- **License:** CC BY 4.0 (attribution must be retained in all documentation and the repository).

## 4.2 Subset Statistics

| PCB Subset | Normal Images | Anomalous Images | Total |
|---|---:|---:|---:|
| PCB1 | 1,004 | 100 | 1,104 |
| PCB2 | 1,001 | 100 | 1,101 |
| PCB3 | 1,006 | 100 | 1,106 |
| PCB4 | 1,005 | 100 | 1,105 |
| **Total** | **4,016** | **400** | **4,416** |

## 4.3 Dataset Preparation and Mask Binarization

Before training, an automated dataset audit script will:

1. Extract `pcb1` through `pcb4` from the official archive.
2. Verify all image files and corresponding ground-truth masks open cleanly.
3. **Explicitly binarize VisA ground-truth masks:** VisA stores defect instance IDs ($0, 1, 2, \dots$) rather than standard $0/255$ binary masks. All masks must be converted using `mask > 0` before computing pixel-level metrics (Dice, IoU, Pixel AUROC) or rendering overlays.
4. Generate a summary audit report (image dimensions, counts, and sample visualizations).

## 4.4 Leak-Free Split Strategy

VisA's official split provides **normal-only training data** and a **mixed test set** (normal + anomalous), with no official validation set containing anomalies. To prevent data leakage during threshold tuning:

1. **Training Set:** Official normal-only training images (used strictly to train the CNN anomaly models).
2. **Calibration Set (30% of official test split, stratified):** 30% of test normal images and 30% of test anomalous images per PCB subset, used exclusively to calibrate the triage thresholds ($T_{\text{low}}$ and $T_{\text{high}}$).
3. **Held-Out Test Set (70% of official test split, stratified):** Locked away during training and threshold calibration; used strictly for final reported evaluation metrics.

Random seed and split indices will be saved to disk for full reproducibility.

## 4.5 Dataset Limitations

VisA images are captured under controlled industrial benchmark conditions and contain 100 anomalous samples per PCB subset. Benchmark performance demonstrates feasibility on controlled data and must not be claimed as equivalent to uncontrolled warehouse lighting without field validation.

---

# 5. Deep Learning Component (Core Academic Focus)

The CNN anomaly detection pipeline is the primary academic contribution of this project. All experiments will be implemented using **PyTorch** and **Anomalib** to ensure standardized, reproducible training and evaluation.

## 5.1 Why Normal-Only CNN Anomaly Detection?

Industrial manufacturing datasets contain abundant defect-free items but few examples of every possible defect. Anomaly detection models learn the visual distribution of normal PCBs and flag spatial deviations as defects, producing both an image-level anomaly score and a pixel-level localization heatmap.

## 5.2 Model Architecture Strategy

To satisfy deep learning academic rigor (demonstrating actual CNN training via backpropagation, loss curves, and hyperparameter tuning) while maintaining a strong industrial benchmark, two CNN-based models will be implemented and compared:

### Primary Model: EfficientAD (Trainable CNN)

EfficientAD is a genuinely trainable deep-learning anomaly detection architecture consisting of:

1. A distilled **Teacher CNN** (pretrained feature extractor).
2. A **Student CNN** trained via backpropagation to match the Teacher's features on normal PCB images.
3. A **Convolutional Autoencoder** trained via backpropagation to capture global structural context (catching logical/structural anomalies like missing or misplaced components).

**Why Primary:**
- Demonstrates real neural network training (epochs, Adam optimizer, learning rate schedule, training loss curves).
- Fast inference speed and low memory footprint, making it ideal for serving 4 PCB profiles in the web application.
- Captures both local texture defects (scratches) and structural defects (missing components).

### Baseline Comparison Model: PatchCore (Memory-Bank CNN)

PatchCore extracts local feature patches from a frozen pretrained CNN backbone (e.g., Wide ResNet-50 or ResNet-18) and stores a subsampled coreset memory bank of normal features.

**Why Secondary Baseline:**
- PatchCore does not perform backpropagation training, so it cannot stand alone as the sole ANN contribution.
- Including it as a benchmark alongside EfficientAD enables a strong comparative study (trainable Student-Teacher/Autoencoder CNN vs. frozen feature memory bank) across accuracy, localization, inference latency, and memory usage.

## 5.3 Preprocessing

- Resize images to model input resolution (e.g., $256 \times 256$).
- Normalize using ImageNet channel statistics.
- Avoid destructive geometric augmentations (heavy rotations or flips) that violate fixed PCB component layouts.

## 5.4 Model Output & Score Semantics

For every inspected image, the inference service returns:

- `product_id` / PCB profile (`PCB1`–`PCB4`)
- Raw image-level anomaly score ($s$)
- Triage recommendation (`ACCEPT`, `HUMAN_REVIEW`, or `HOLD_REJECT`)
- Pixel-level anomaly heatmap (and overlay image)
- `model_version` and `policy_version`
- Inference duration (ms) and UTC timestamp

Because anomaly scores are uncalibrated deviation magnitudes rather than true probabilities, raw scores will **never** be mislabeled as "confidence percentages."

## 5.5 Evaluation Metrics

Evaluated separately on each PCB subset (`PCB1`–`PCB4`) and averaged overall on the **70% held-out test set**:

- **Image-Level:** AUROC, Average Precision (AP), Precision, Recall, F1-score, Confusion Matrix.
- **Pixel-Level (using binarized masks):** Pixel AUROC, Pixel AP, Dice coefficient, Intersection over Union (IoU).
- **Operational:** False Acceptance Rate (FAR), False Rejection Rate (FRR), Human-Review Rate, Average Inference Time (ms/image), and Model Disk/RAM Size.

---

# 6. Product-Aware Inspection & Selective-Prediction Triage

## 6.1 Product Profiles

Each PCB subset (`PCB1`–`PCB4`) is registered as a distinct product profile with its own trained EfficientAD checkpoint and calibrated thresholds ($T_{\text{low}}, T_{\text{high}}$). The operator selects the product profile before uploading an image.

## 6.2 Three-Zone Triage Policy

Using the **30% Calibration Set**, two thresholds are established per PCB profile:

- **Zone 1 — Auto-Accept Recommendation ($s < T_{\text{low}}$):** Score is firmly within the normal distribution.
- **Zone 2 — Human Verification ($T_{\text{low}} \le s \le T_{\text{high}}$):** Borderline/ambiguous region; escalated to a human inspector with the anomaly heatmap highlighted.
- **Zone 3 — Hold / Reject Recommendation ($s > T_{\text{high}}$):** Strong anomaly detected; flagged for quarantine/rejection pending final sign-off.

## 6.3 Human-in-the-Loop Feedback

Human inspectors review escalated/held items in the web dashboard and record a final decision (`ACCEPTED`, `REJECTED`, or `HOLD`) along with an optional comment. These records are stored for auditability and future offline model retraining (never auto-injected into training without validation).

---

# 7. Research Direction & Experimental Evaluation

## 7.1 Research Formulation

**Title Focus:** Selective-Prediction CNN Anomaly Detection for Warehouse Receiving Inspection with Verifiable Model Provenance.

## 7.2 Core Experiments

1. **Model Comparison (EfficientAD vs. PatchCore):** Compare trainable CNN vs. memory-bank CNN across Image AUROC, Pixel AUROC, Dice/IoU, inference latency, and memory footprint on `PCB1`–`PCB4`.
2. **Selective Prediction (Risk-Coverage Analysis):** Rather than assuming an unrealistic 100% accurate "oracle" human for a single fixed threshold, evaluate the triage band by sweeping the human review workload from $0\%$ (Direct AI Decision) up to $30\%$ (Escalation Band). Plot **False Acceptance Rate (FAR) vs. Human-Review Coverage** under both ideal ($100\%$) and realistic ($95\%$) simulated human inspection accuracy.
3. **Provenance Verification Test:** Demonstrate end-to-end cryptographic tamper detection by modifying an off-chain inspection record/image and verifying that the on-chain hash check flags the tampering.

---

# 8. Two-Stage Blockchain Provenance

Blockchain is strictly used for tamper-evident auditability, never for storing images or running AI inference.

## 8.1 Two-Stage On-Chain Lifecycle

To prevent tampering *between* AI inference and human sign-off, the smart contract enforces a two-step lifecycle:

1. **`registerInspection(inspectionId, shipmentId, productId, modelVersion, policyVersion, aiScoreScaled, aiRecommendation, evidenceHash)`**
   - Called automatically by the backend **immediately after CNN inference**.
   - Locks the AI output and cryptographic evidence hash before any human can alter the image or score.
2. **`recordFinalDecision(inspectionId, finalDecision, inspectorId, decisionHash)`**
   - Called **after human review** (or auto-acceptance confirmation).
   - Permanently links the final receiving decision to the locked inspection record.
3. **`getInspection(inspectionId)` & `verifyEvidenceHash(inspectionId, recomputedHash)`**
   - Retrieves on-chain metadata and verifies integrity against off-chain storage.

## 8.2 Canonical Hashing Standard

To ensure deterministic re-verification, `evidenceHash` is computed as:

$$\text{evidenceHash} = \text{SHA256}\Big(\text{SHA256}(\text{raw\_image\_bytes}) \;\|\; \text{canonical\_json}(\text{inspection\_metadata})\Big)$$

where `canonical_json` uses sorted keys, UTF-8 encoding, and no extraneous whitespace.

## 8.3 Blockchain Stack

- **Solidity** smart contract deployed on a local **Hardhat** Ethereum development node.
- Integrated with the FastAPI backend via **Web3.py**.

---

# 9. System Architecture & Lean Database Design

## 9.1 Architecture Components

1. **Frontend (React + Vite):** Clean dashboard to register shipments, select PCB profile, upload images, view anomaly score + heatmap overlay, submit human decisions, view history, and trigger on-chain tamper verification.
2. **Backend (FastAPI + Python):** REST API handling uploads, product profiles, lazy-loaded/cached CNN inference, triage policy evaluation, database persistence, and Web3.py blockchain calls.
3. **Deep Learning Service (PyTorch + Anomalib):** Loads the requested PCB profile's trained EfficientAD model (using an LRU cache to manage RAM cleanly), runs inference, and saves heatmap overlays.
4. **Database (PostgreSQL or SQLite for local dev, PostgreSQL for final):** Stores structured operational data; images and heatmaps are saved on local disk with paths referenced in the database.
5. **Blockchain (Hardhat + Solidity):** Local Ethereum node storing inspection provenance hashes.

## 9.2 Lean Database Schema (6 Core Tables)

To avoid unnecessary ERP bloat, the schema is streamlined to 6 essential tables:

1. **`products`:** `product_id`, `name`, `pcb_subset` (`pcb1`–`pcb4`), `active_model_version`, `t_low`, `t_high`, `status`.
2. **`shipments`:** `shipment_id`, `supplier_name`, `received_at`, `notes`.
3. **`model_versions`:** `model_version`, `architecture` (`EfficientAD` / `PatchCore`), `pcb_subset`, `checkpoint_path`, `metrics_json`, `created_at`.
4. **`inspections`:** `inspection_id`, `shipment_id`, `product_id`, `model_version`, `image_path`, `heatmap_path`, `anomaly_score`, `ai_recommendation`, `evidence_hash`, `status`, `created_at`.
5. **`human_decisions`:** `decision_id`, `inspection_id`, `inspector_name`, `final_decision`, `comment`, `decision_hash`, `decided_at`.
6. **`blockchain_records`:** `record_id`, `inspection_id`, `stage` (`INFERENCE` / `DECISION`), `tx_hash`, `block_number`, `recorded_at`.

---

# 10. Technology Stack

- **Deep Learning:** Python 3.10+, PyTorch, torchvision, Anomalib, OpenCV, NumPy, Pandas, scikit-learn, Matplotlib.
- **Training Compute:** Google Colab (Free/Pro T4 GPU) or local NVIDIA GPU.
- **Backend:** FastAPI, Uvicorn, SQLAlchemy, Pydantic, Web3.py.
- **Database:** PostgreSQL (or SQLite during rapid prototyping, migratable via SQLAlchemy).
- **Frontend:** React (Vite), Tailwind CSS.
- **Blockchain:** Solidity, Hardhat (local node).
- **Development & Version Control:** Google Antigravity, Git, GitHub.

---

# 11. Repository Structure

```text
warehouse-receiving-inspection/
├── README.md
├── LICENSE
├── .gitignore
├── configs/                  # Model, dataset, and triage threshold configs
├── data/
│   ├── README.md             # VisA download & setup instructions (data ignored by git)
│   └── splits/               # Saved train / 30% calibration / 70% test split CSVs
├── notebooks/
│   ├── 01_dataset_audit.ipynb
│   ├── 02_train_efficientad_colab.ipynb
│   ├── 03_train_patchcore_baseline.ipynb
│   └── 04_evaluation_and_risk_coverage.ipynb
├── src/
│   ├── data/                 # Dataset audit, mask binarization, split generator
│   ├── models/               # Anomalib training & inference wrappers
│   ├── evaluation/           # Metrics & risk-coverage analysis scripts
│   ├── backend/              # FastAPI app, routes, schemas, SQLAlchemy models
│   └── blockchain/           # Canonical hashing & Web3.py contract client
├── frontend/                 # React + Vite dashboard
├── contracts/                # Hardhat project & Solidity smart contract
├── artifacts/                # Saved evaluation plots, confusion matrices, metrics JSON
└── docs/                     # Architecture, dataset, model, and experiment write-ups
```

*Note: Raw VisA images and large `.ckpt` model weights must be excluded via `.gitignore`.*

---

# 12. Execution Phases (Antigravity-Driven Workflow)

- **Phase 1 — Repo Setup & Dataset Audit:** Initialize GitHub repo, download VisA (`PCB1`–`PCB4`), binarize masks, generate leak-free 30%/70% test splits, and produce dataset audit figures.
- **Phase 2 — CNN Training & Comparative Evaluation:** Train **EfficientAD** (primary) and **PatchCore** (baseline) on `PCB1`–`PCB4` (using Google Colab GPU if needed), log training loss curves, calibrate $T_{\text{low}}/T_{\text{high}}$ on the 30% calibration set, and run final metrics + Risk-Coverage analysis on the 70% held-out test set.
- **Phase 3 — Backend & Database:** Build FastAPI server, 6-table SQLAlchemy schema, EfficientAD inference endpoint with heatmap generation, and triage logic.
- **Phase 4 — Blockchain Integration:** Write and deploy the two-stage Solidity contract on local Hardhat, wire canonical SHA-256 hashing and Web3.py calls into FastAPI.
- **Phase 5 — Frontend Dashboard:** Build the React UI for shipment/product selection, image upload, heatmap viewer, human review queue, and tamper-verification button.
- **Phase 6 — End-to-End Testing & Documentation:** Run full end-to-end verification tests (including a live evidence integrity tamper test), export all charts/tables, and finalize documentation.

---

# 13. Success Criteria

1. VisA `PCB1`–`PCB4` audited with properly binarized masks and leak-free calibration/test splits.
2. **EfficientAD** trained via backpropagation (with documented training curves) and benchmarked against **PatchCore** on all 4 PCB subsets.
3. Image-level metrics, pixel-level localization metrics, and Risk-Coverage selective-prediction plots generated from real execution.
4. Working web app supporting shipment creation, PCB upload, CNN heatmap inference, and human-in-the-loop review.
5. Working two-stage Hardhat blockchain integration with live tamper-detection verification.
6. Clean, reproducible GitHub repository with documentation and CC BY 4.0 dataset attribution.