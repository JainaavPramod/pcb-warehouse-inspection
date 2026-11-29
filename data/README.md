# Dataset Setup (Amazon Science VisA)

This directory holds dataset documentation and split metadata. Raw archives and extracted images are excluded from Git via `.gitignore` (`data/raw/`, `data/processed/`, `*.tar`).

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

Run `notebooks/01_visa_dataset_audit.ipynb` on Google Colab to download, extract, audit, binarize masks (`mask > 0`), and generate leak-free 30% calibration / 70% test splits.
