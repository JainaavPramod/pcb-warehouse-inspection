# Complete Experimental Evaluation Report (VisA PCB1–PCB4)

Generated strictly from real Phase 2 evaluation outputs (`artifacts/evaluation/model_comparison_metrics.csv`, `calibrated_thresholds.json`, `risk_coverage_results.csv`, `efficientad_training_losses.csv`, and `pcb{1..4}_splits.csv`) via `src/evaluation/compile_metrics_pack.py`.

## 1. Derived Classification Metric Definitions

From the held-out 70% test confusion counts ($TP, TN, FP, FN$), derived metrics are computed exactly as:

- **Accuracy:** $\frac{TP + TN}{TP + TN + FP + FN}$
- **Specificity (True Negative Rate, TNR):** $\frac{TN}{TN + FP}$
- **Recall (Sensitivity / TPR):** $\frac{TP}{TP + FN}$
- **Balanced Accuracy:** $\frac{\text{Recall} + \text{Specificity}}{2}$
- **Matthews Correlation Coefficient (MCC):** $\frac{TP \cdot TN - FP \cdot FN}{\sqrt{(TP + FP)(TP + FN)(TN + FP)(TN + FN)}}$
- **False Acceptance Rate (FAR, missed defects):** $\frac{FN}{TP + FN} = 1 - \text{Recall}$
- **False Rejection Rate (FRR, false alarms):** $\frac{FP}{TN + FP} = 1 - \text{Specificity}$

## 2. Executive Macro Summary (EfficientAD vs. PatchCore)

| Metric | EfficientAD (Macro Avg) | PatchCore (Macro Avg) | Comparison |
|---|---:|---:|---|
| Image Accuracy | 0.8860 | 0.8736 | +0.0124 |
| Balanced Accuracy | 0.8861 | 0.8736 | +0.0125 |
| Specificity (TNR) | 0.8758 | 0.8579 | +0.0179 |
| Image AUROC | 0.9585 | 0.9462 | +0.0123 |
| Image AP | 0.9557 | 0.9416 | +0.0141 |
| Precision | 0.8774 | 0.8625 | +0.0149 |
| Recall (TPR) | 0.8964 | 0.8893 | +0.0071 |
| F1-Score | 0.8864 | 0.8750 | +0.0114 |
| Matthews Correlation (MCC) | 0.7730 | 0.7489 | +0.0241 |
| Direct AI FAR (Macro) | 0.1036 | 0.1107 | -0.0071 |
| Direct AI FRR (Macro) | 0.1242 | 0.1421 | -0.0179 |
| Pixel AUROC | 0.9784 | 0.9870 | -0.0086 |
| Pixel AP | 0.2953 | 0.4006 | -0.1053 |
| Pixel Dice | 0.3772 | 0.3779 | -0.0007 |
| Pixel IoU | 0.2404 | 0.2509 | -0.0105 |
| Inference Latency (ms/img) | 47.335 | 112.343 | 2.37× faster |
| Model Disk Footprint (MB) | 71.72 | 637.20 | 8.88× smaller |
| Training / Indexing Time (s) | 1182.88 | 1463.95 | -281.08 s |

> **Pooled Test Counts ($N=562$: 282 normal, 280 anomalous):** EfficientAD achieves pooled Accuracy `0.8861`, Balanced Accuracy `0.8862`, Specificity `0.8759`, and MCC `0.7724` (`TN=247, FP=35, FN=29, TP=251`), vs. PatchCore pooled Accuracy `0.8737`, Balanced Accuracy `0.8737`, Specificity `0.8582`, and MCC `0.7477` (`TN=242, FP=40, FN=31, TP=249`).

## 3. Image-Level Classification & Operational Metrics (PCB1–PCB4 + Macro)

| Model | Subset | TN | FP | FN | TP | Acc | Bal Acc | Spec | AUROC | AP | Prec | Recall | F1 | MCC | FAR | FRR |
|---|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| EfficientAD | PCB1 | 60 | 10 | 12 | 58 | 0.8429 | 0.8429 | 0.8571 | 0.9249 | 0.9342 | 0.8529 | 0.8286 | 0.8406 | 0.6860 | 0.1714 | 0.1429 |
| EfficientAD | PCB2 | 61 | 9 | 7 | 63 | 0.8857 | 0.8857 | 0.8714 | 0.9655 | 0.9675 | 0.8750 | 0.9000 | 0.8873 | 0.7717 | 0.1000 | 0.1286 |
| EfficientAD | PCB3 | 64 | 7 | 7 | 63 | 0.9007 | 0.9007 | 0.9014 | 0.9730 | 0.9738 | 0.9000 | 0.9000 | 0.9000 | 0.8014 | 0.1000 | 0.0986 |
| EfficientAD | PCB4 | 62 | 9 | 3 | 67 | 0.9149 | 0.9152 | 0.8732 | 0.9704 | 0.9474 | 0.8816 | 0.9571 | 0.9178 | 0.8329 | 0.0429 | 0.1268 |
| EfficientAD | MACRO | 247 | 35 | 29 | 251 | 0.8860 | 0.8861 | 0.8758 | 0.9585 | 0.9557 | 0.8774 | 0.8964 | 0.8864 | 0.7730 | 0.1036 | 0.1242 |
| PatchCore | PCB1 | 57 | 13 | 7 | 63 | 0.8571 | 0.8571 | 0.8143 | 0.9292 | 0.9286 | 0.8289 | 0.9000 | 0.8630 | 0.7169 | 0.1000 | 0.1857 |
| PatchCore | PCB2 | 58 | 12 | 6 | 64 | 0.8714 | 0.8714 | 0.8286 | 0.9334 | 0.9115 | 0.8421 | 0.9143 | 0.8767 | 0.7456 | 0.0857 | 0.1714 |
| PatchCore | PCB3 | 62 | 9 | 13 | 57 | 0.8440 | 0.8438 | 0.8732 | 0.9408 | 0.9459 | 0.8636 | 0.8143 | 0.8382 | 0.6889 | 0.1857 | 0.1268 |
| PatchCore | PCB4 | 65 | 6 | 5 | 65 | 0.9220 | 0.9220 | 0.9155 | 0.9815 | 0.9805 | 0.9155 | 0.9286 | 0.9220 | 0.8441 | 0.0714 | 0.0845 |
| PatchCore | MACRO | 242 | 40 | 31 | 249 | 0.8736 | 0.8736 | 0.8579 | 0.9462 | 0.9416 | 0.8625 | 0.8893 | 0.8750 | 0.7489 | 0.1107 | 0.1421 |

## 4. Pixel-Level Localization & Efficiency Benchmarks

| Model | Subset | Pixel AUROC | Pixel AP | Pixel Dice | Pixel IoU | Anom-Only Dice | Anom-Only IoU | Latency (ms) | Disk (MB) | Train Time (s) |
|---|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| EfficientAD | PCB1 | 0.9912 | 0.5457 | 0.5794 | 0.4079 | 0.2957 | 0.2046 | 47.607 | 71.72 | 1181.9 |
| EfficientAD | PCB2 | 0.9791 | 0.1319 | 0.2342 | 0.1326 | 0.2072 | 0.1330 | 47.661 | 71.72 | 1174.6 |
| EfficientAD | PCB3 | 0.9904 | 0.2621 | 0.3316 | 0.1987 | 0.3007 | 0.2058 | 46.950 | 71.72 | 1185.7 |
| EfficientAD | PCB4 | 0.9527 | 0.2414 | 0.3636 | 0.2222 | 0.3162 | 0.2099 | 47.120 | 71.72 | 1189.3 |
| EfficientAD | MACRO | 0.9784 | 0.2953 | 0.3772 | 0.2404 | 0.2800 | 0.1883 | 47.335 | 71.72 | 1182.9 |
| PatchCore | PCB1 | 0.9961 | 0.7957 | 0.6662 | 0.4994 | 0.1805 | 0.1337 | 112.828 | 637.50 | 1464.9 |
| PatchCore | PCB2 | 0.9845 | 0.1234 | 0.1707 | 0.0933 | 0.2210 | 0.1412 | 111.450 | 635.70 | 1458.0 |
| PatchCore | PCB3 | 0.9818 | 0.2673 | 0.2605 | 0.1497 | 0.1255 | 0.0852 | 112.044 | 638.11 | 1471.0 |
| PatchCore | PCB4 | 0.9855 | 0.4161 | 0.4142 | 0.2612 | 0.3941 | 0.2637 | 113.050 | 637.50 | 1461.9 |
| PatchCore | MACRO | 0.9870 | 0.4006 | 0.3779 | 0.2509 | 0.2303 | 0.1560 | 112.343 | 637.20 | 1464.0 |

## 5. Calibrated Selective-Prediction Thresholds (30% Calibration Split)

| Architecture | Subset | $T_{\text{opt}}$ | $T_{\text{low}}$ (Auto-Accept) | $T_{\text{high}}$ (Hold/Reject) | $T_{\text{pix}}$ (Pixel Mask) |
|---|---|---:|---:|---:|---:|
| EfficientAD | PCB1 | 0.498077 | 0.458798 | 0.544834 | 0.481421 |
| EfficientAD | PCB2 | 0.490755 | 0.459754 | 0.521241 | 0.477491 |
| EfficientAD | PCB3 | 0.493327 | 0.466752 | 0.514610 | 0.540436 |
| EfficientAD | PCB4 | 0.499776 | 0.498699 | 0.500724 | 0.499778 |
| PatchCore | PCB1 | 0.492968 | 0.443686 | 0.540752 | 0.428222 |
| PatchCore | PCB2 | 0.492876 | 0.454026 | 0.534170 | 0.481610 |
| PatchCore | PCB3 | 0.492535 | 0.451589 | 0.522752 | 0.397868 |
| PatchCore | PCB4 | 0.443063 | 0.267528 | 0.606965 | 0.487388 |

## 6. Selective Prediction Risk-Coverage Analysis (Pooled 0%–40% Human Review)

| Model | Target Cov | Realized Cov | Direct FAR | Triage FAR (100% Human) | FAR Reduction (100%) | Triage FAR (95% Human) | FAR Reduction (95%) | Direct FRR | Triage FRR (100%) | Triage FRR (95%) |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| EfficientAD | 0% | 0.00% | 0.1036 | 0.1036 | 0.00% | 0.1036 ± 0.0000 | 0.00% | 0.1241 | 0.1241 | 0.1241 ± 0.0000 |
| EfficientAD | 5% | 2.85% | 0.1036 | 0.0857 | 17.28% | 0.0870 ± 0.0021 | 16.02% | 0.1241 | 0.1135 | 0.1147 ± 0.0019 |
| EfficientAD | 10% | 4.98% | 0.1036 | 0.0750 | 27.61% | 0.0777 ± 0.0031 | 25.00% | 0.1241 | 0.0993 | 0.1015 ± 0.0027 |
| EfficientAD | 15% | 8.90% | 0.1036 | 0.0536 | 48.26% | 0.0571 ± 0.0035 | 44.88% | 0.1241 | 0.0887 | 0.0938 ± 0.0042 |
| EfficientAD | 20% | 13.70% | 0.1036 | 0.0500 | 51.74% | 0.0560 ± 0.0047 | 45.95% | 0.1241 | 0.0709 | 0.0789 ± 0.0058 |
| EfficientAD | 25% | 22.24% | 0.1036 | 0.0250 | 75.87% | 0.0343 ± 0.0057 | 66.89% | 0.1241 | 0.0638 | 0.0771 ± 0.0064 |
| EfficientAD | 30% | 28.47% | 0.1036 | 0.0107 | 89.67% | 0.0228 ± 0.0060 | 77.99% | 0.1241 | 0.0496 | 0.0670 ± 0.0075 |
| EfficientAD | 35% | 33.27% | 0.1036 | 0.0071 | 93.15% | 0.0187 ± 0.0061 | 81.95% | 0.1241 | 0.0496 | 0.0712 ± 0.0088 |
| EfficientAD | 40% | 38.79% | 0.1036 | 0.0036 | 96.53% | 0.0160 ± 0.0064 | 84.56% | 0.1241 | 0.0461 | 0.0727 ± 0.0100 |
| PatchCore | 0% | 0.00% | 0.1107 | 0.1107 | 0.00% | 0.1107 ± 0.0000 | 0.00% | 0.1418 | 0.1418 | 0.1418 ± 0.0000 |
| PatchCore | 5% | 8.54% | 0.1107 | 0.0750 | 32.25% | 0.0799 ± 0.0040 | 27.82% | 0.1418 | 0.1135 | 0.1169 ± 0.0032 |
| PatchCore | 10% | 12.99% | 0.1107 | 0.0679 | 38.66% | 0.0750 ± 0.0045 | 32.25% | 0.1418 | 0.0887 | 0.0945 ± 0.0046 |
| PatchCore | 15% | 19.40% | 0.1107 | 0.0464 | 58.08% | 0.0563 ± 0.0058 | 49.14% | 0.1418 | 0.0745 | 0.0853 ± 0.0063 |
| PatchCore | 20% | 24.20% | 0.1107 | 0.0357 | 67.75% | 0.0460 ± 0.0059 | 58.45% | 0.1418 | 0.0603 | 0.0726 ± 0.0063 |
| PatchCore | 25% | 26.33% | 0.1107 | 0.0321 | 71.00% | 0.0455 ± 0.0064 | 58.90% | 0.1418 | 0.0567 | 0.0707 ± 0.0068 |
| PatchCore | 30% | 32.21% | 0.1107 | 0.0143 | 87.08% | 0.0274 ± 0.0066 | 75.25% | 0.1418 | 0.0496 | 0.0674 ± 0.0080 |
| PatchCore | 35% | 34.88% | 0.1107 | 0.0143 | 87.08% | 0.0291 ± 0.0067 | 73.71% | 0.1418 | 0.0461 | 0.0661 ± 0.0082 |
| PatchCore | 40% | 37.54% | 0.1107 | 0.0107 | 90.33% | 0.0264 ± 0.0071 | 76.15% | 0.1418 | 0.0461 | 0.0681 ± 0.0085 |

## 7. EfficientAD 20-Epoch Backpropagation Training Convergence

| Subset | Epochs | Epoch 1 Total Loss | Epoch 20 Total Loss | Loss Reduction | Epoch 20 ST | Epoch 20 AE | Epoch 20 ST-AE |
|---|---:|---:|---:|---:|---:|---:|---:|
| PCB1 | 20 | 10.1620 | 1.4829 | 85.41% | 1.2064 | 0.2355 | 0.0410 |
| PCB2 | 20 | 7.8049 | 1.1469 | 85.31% | 0.9073 | 0.2033 | 0.0363 |
| PCB3 | 20 | 8.4233 | 1.2398 | 85.28% | 1.0249 | 0.1809 | 0.0340 |
| PCB4 | 20 | 9.8487 | 1.5169 | 84.60% | 1.2354 | 0.2393 | 0.0421 |

## 8. Leak-Free Dataset Split Distribution (VisA PCB1–PCB4)

| Subset | Train (Normal) | Calibration (Normal / Anomaly) | Held-Out Test (Normal / Anomaly) | Total Images |
|---|---:|---:|---:|---:|
| PCB1 | 904 | 30 / 30 (60) | 70 / 70 (140) | 1104 |
| PCB2 | 901 | 30 / 30 (60) | 70 / 70 (140) | 1101 |
| PCB3 | 905 | 30 / 30 (60) | 71 / 70 (141) | 1106 |
| PCB4 | 904 | 30 / 30 (60) | 71 / 70 (141) | 1105 |

## 9. Paper-Ready LaTeX Table Snippets (`booktabs`)

### Table A: Image-Level Classification & Efficiency Comparison

```latex
\begin{table*}[t]
\centering
\caption{Per-subset and macro-averaged image-level classification and operational benchmarks on the 70\% held-out VisA PCB1--PCB4 test split.}
\label{tab:pcb-image-benchmark}
\resizebox{\textwidth}{!}{%
\begin{tabular}{llccccccccccc}
\toprule
Model & Subset & Acc & Bal. Acc & Spec & AUROC & AP & Prec & Recall & F1 & MCC & Latency (ms) & Disk (MB) \\
\midrule
EfficientAD & PCB1 & 0.8429 & 0.8429 & 0.8571 & 0.9249 & 0.9342 & 0.8529 & 0.8286 & 0.8406 & 0.6860 & 47.61 & 71.72 \\
EfficientAD & PCB2 & 0.8857 & 0.8857 & 0.8714 & 0.9655 & 0.9675 & 0.8750 & 0.9000 & 0.8873 & 0.7717 & 47.66 & 71.72 \\
EfficientAD & PCB3 & 0.9007 & 0.9007 & 0.9014 & 0.9730 & 0.9738 & 0.9000 & 0.9000 & 0.9000 & 0.8014 & 46.95 & 71.72 \\
EfficientAD & PCB4 & 0.9149 & 0.9152 & 0.8732 & 0.9704 & 0.9474 & 0.8816 & 0.9571 & 0.9178 & 0.8329 & 47.12 & 71.72 \\
EfficientAD & \textbf{Macro Avg} & 0.8860 & 0.8861 & 0.8758 & 0.9585 & 0.9557 & 0.8774 & 0.8964 & 0.8864 & 0.7730 & 47.34 & 71.72 \\
\midrule
PatchCore & PCB1 & 0.8571 & 0.8571 & 0.8143 & 0.9292 & 0.9286 & 0.8289 & 0.9000 & 0.8630 & 0.7169 & 112.83 & 637.50 \\
PatchCore & PCB2 & 0.8714 & 0.8714 & 0.8286 & 0.9334 & 0.9115 & 0.8421 & 0.9143 & 0.8767 & 0.7456 & 111.45 & 635.70 \\
PatchCore & PCB3 & 0.8440 & 0.8438 & 0.8732 & 0.9408 & 0.9459 & 0.8636 & 0.8143 & 0.8382 & 0.6889 & 112.04 & 638.11 \\
PatchCore & PCB4 & 0.9220 & 0.9220 & 0.9155 & 0.9815 & 0.9805 & 0.9155 & 0.9286 & 0.9220 & 0.8441 & 113.05 & 637.50 \\
PatchCore & \textbf{Macro Avg} & 0.8736 & 0.8736 & 0.8579 & 0.9462 & 0.9416 & 0.8625 & 0.8893 & 0.8750 & 0.7489 & 112.34 & 637.20 \\
\bottomrule
\end{tabular}%
}
\end{table*}
```

### Table B: Pixel-Level Localization & Selective-Prediction Risk-Coverage

```latex
\begin{table}[t]
\centering
\caption{Pixel-level anomaly localization metrics (binarized masks) across VisA PCB1--PCB4.}
\label{tab:pcb-pixel-benchmark}
\begin{tabular}{llcccc}
\toprule
Model & Subset & Pix. AUROC & Pix. AP & Pix. Dice & Pix. IoU \\
\midrule
EfficientAD & PCB1 & 0.9912 & 0.5457 & 0.5794 & 0.4079 \\
EfficientAD & PCB2 & 0.9791 & 0.1319 & 0.2342 & 0.1326 \\
EfficientAD & PCB3 & 0.9904 & 0.2621 & 0.3316 & 0.1987 \\
EfficientAD & PCB4 & 0.9527 & 0.2414 & 0.3636 & 0.2222 \\
EfficientAD & \textbf{Macro Avg} & 0.9784 & 0.2953 & 0.3772 & 0.2404 \\
\midrule
PatchCore & PCB1 & 0.9961 & 0.7957 & 0.6662 & 0.4994 \\
PatchCore & PCB2 & 0.9845 & 0.1234 & 0.1707 & 0.0933 \\
PatchCore & PCB3 & 0.9818 & 0.2673 & 0.2605 & 0.1497 \\
PatchCore & PCB4 & 0.9855 & 0.4161 & 0.4142 & 0.2612 \\
PatchCore & \textbf{Macro Avg} & 0.9870 & 0.4006 & 0.3779 & 0.2509 \\
\bottomrule
\end{tabular}
\end{table}
```

```latex
\begin{table}[t]
\centering
\caption{Pooled Risk-Coverage selective prediction performance across 0\%--40\% human escalation on VisA PCB1--PCB4 ($N=562$).}
\label{tab:pcb-risk-coverage}
\begin{tabular}{lccccc}
\toprule
Model & Target Cov & Realized Cov & FAR (100\% Human) & FAR (95\% Human) & FRR (95\% Human) \\
\midrule
EfficientAD & 0\% & 0.00\% & 0.1036 & 0.1036 & 0.1241 \\
EfficientAD & 5\% & 2.85\% & 0.0857 & 0.0870 & 0.1147 \\
EfficientAD & 10\% & 4.98\% & 0.0750 & 0.0777 & 0.1015 \\
EfficientAD & 15\% & 8.90\% & 0.0536 & 0.0571 & 0.0938 \\
EfficientAD & 20\% & 13.70\% & 0.0500 & 0.0560 & 0.0789 \\
EfficientAD & 25\% & 22.24\% & 0.0250 & 0.0343 & 0.0771 \\
EfficientAD & 30\% & 28.47\% & 0.0107 & 0.0228 & 0.0670 \\
EfficientAD & 35\% & 33.27\% & 0.0071 & 0.0187 & 0.0712 \\
EfficientAD & 40\% & 38.79\% & 0.0036 & 0.0160 & 0.0727 \\
\midrule
PatchCore & 0\% & 0.00\% & 0.1107 & 0.1107 & 0.1418 \\
PatchCore & 5\% & 8.54\% & 0.0750 & 0.0799 & 0.1169 \\
PatchCore & 10\% & 12.99\% & 0.0679 & 0.0750 & 0.0945 \\
PatchCore & 15\% & 19.40\% & 0.0464 & 0.0563 & 0.0853 \\
PatchCore & 20\% & 24.20\% & 0.0357 & 0.0460 & 0.0726 \\
PatchCore & 25\% & 26.33\% & 0.0321 & 0.0455 & 0.0707 \\
PatchCore & 30\% & 32.21\% & 0.0143 & 0.0274 & 0.0674 \\
PatchCore & 35\% & 34.88\% & 0.0143 & 0.0291 & 0.0661 \\
PatchCore & 40\% & 37.54\% & 0.0107 & 0.0264 & 0.0681 \\
\bottomrule
\end{tabular}
\end{table}
```
