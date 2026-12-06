# Dataset Setup (Amazon Science VisA)

This directory holds dataset documentation, split metadata references, and local runtime/test files (large archives, uploads, test samples, and SQLite databases are excluded from Git via `.gitignore`).

## Official Source & Attribution

- **Dataset:** Visual Anomaly (VisA) Dataset — Amazon Science (ECCV 2022)
- **License:** CC BY 4.0
- **Download Archive:** `https://amazon-visual-anomaly.s3.us-west-2.amazonaws.com/VisA_20220922.tar`
- **Repository:** https://github.com/amazon-science/spot-diff

## Target Subsets

Only the four Printed Circuit Board subsets are used in this project:
- `pcb1`
- `pcb2`
- `pcb3`
- `pcb4`

Run `notebooks/01_visa_dataset_audit.ipynb` to download, extract, audit, binarize masks (`mask > 0`), and generate leak-free 30% calibration / 70% test splits, or run `.venv/bin/python scripts/fetch_test_samples.py` to fetch held-out unseen `test` split images locally into `data/test_samples/`.
