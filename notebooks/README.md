# Notebooks

Experimentation and training notebooks designed for Google Colab (T4 GPU) and Kaggle Notebooks (T4 x2 / T4 / P100 GPU):

1. `01_visa_dataset_audit.ipynb` — VisA (`pcb1`–`pcb4`) download, extraction, readability/dimension/mask-alignment audit, explicit `(mask > 0)` binarization, leak-free 30%/70% stratified split generation, and sample overlay figures.
2. `02_train_and_evaluate_models.ipynb` — Dual-platform (Kaggle / Colab) leak-free training and evaluation of **EfficientAD** (primary trainable CNN) and **PatchCore** (memory-bank baseline) across `pcb1`–`pcb4`, 30% split threshold calibration, 70% held-out Risk-Coverage (0%–40%) evaluation, ONNX/Torch export, and deliverables packaging.
