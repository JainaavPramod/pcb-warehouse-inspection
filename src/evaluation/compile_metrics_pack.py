"""Compile complete academic evaluation metrics pack strictly from Phase 2 artifacts."""

from __future__ import annotations

import csv
import json
import math
from collections import Counter
from pathlib import Path
from typing import Any

PROJECT_ROOT = Path(__file__).resolve().parents[2]
EVAL_DIR = PROJECT_ROOT / "artifacts" / "evaluation"
DOCS_DIR = PROJECT_ROOT / "docs"
SUBSETS = ("pcb1", "pcb2", "pcb3", "pcb4")
MODELS = ("EfficientAD", "PatchCore")


def _parse_cell(raw: str) -> Any:
    text = raw.strip()
    if text == "":
        return None
    try:
        if "." not in text and "e" not in text.lower():
            return int(text)
    except ValueError:
        pass
    try:
        val = float(text)
        return None if math.isnan(val) or math.isinf(val) else val
    except ValueError:
        return text


def _sanitize_numbers(obj: Any) -> Any:
    if isinstance(obj, float):
        return None if math.isnan(obj) or math.isinf(obj) else obj
    if isinstance(obj, list):
        return [_sanitize_numbers(item) for item in obj]
    if isinstance(obj, dict):
        return {k: _sanitize_numbers(v) for k, v in obj.items()}
    return obj


def compute_confusion_derived_metrics(tn: int, fp: int, fn: int, tp: int) -> dict[str, float]:
    """
    Compute exact classification metrics from confusion matrix counts (TN, FP, FN, TP):
      - Accuracy          = (TP + TN) / (TP + TN + FP + FN)
      - Specificity (TNR) = TN / (TN + FP)
      - Recall (TPR)      = TP / (TP + FN)
      - Balanced Accuracy = (Recall + Specificity) / 2
      - MCC               = (TP*TN - FP*FN) / sqrt((TP+FP)(TP+FN)(TN+FP)(TN+FN))
    """
    total = tp + tn + fp + fn
    accuracy = (tp + tn) / total if total > 0 else 0.0
    specificity = tn / (tn + fp) if (tn + fp) > 0 else 0.0
    recall_exact = tp / (tp + fn) if (tp + fn) > 0 else 0.0
    balanced_accuracy = (recall_exact + specificity) / 2.0

    denom_sq = (tp + fp) * (tp + fn) * (tn + fp) * (tn + fn)
    mcc = ((tp * tn) - (fp * fn)) / math.sqrt(denom_sq) if denom_sq > 0 else 0.0

    return {
        "accuracy": round(accuracy, 4),
        "specificity": round(specificity, 4),
        "balanced_accuracy": round(balanced_accuracy, 4),
        "mcc": round(mcc, 4),
        "accuracy_exact": accuracy,
        "specificity_exact": specificity,
        "balanced_accuracy_exact": balanced_accuracy,
        "mcc_exact": mcc,
        "total_samples": total,
        "normal_samples": tn + fp,
        "anomaly_samples": tp + fn,
    }


def _read_csv_rows(path: Path) -> list[dict[str, Any]]:
    if not path.exists():
        raise FileNotFoundError(f"Missing required Phase 2 artifact: {path}")
    with path.open("r", encoding="utf-8", newline="") as handle:
        return [{k: _parse_cell(v) for k, v in row.items()} for row in csv.DictReader(handle)]


def _load_split_counts(eval_dir: Path) -> list[dict[str, Any]]:
    rows: list[dict[str, Any]] = []
    for subset in SUBSETS:
        split_file = eval_dir / f"{subset}_splits.csv"
        if not split_file.exists():
            continue
        counts: Counter[tuple[str, str]] = Counter()
        with split_file.open("r", encoding="utf-8", newline="") as handle:
            for row in csv.DictReader(handle):
                counts[(row["split"].strip(), row["label"].strip())] += 1
        train_normal = counts[("train", "normal")]
        cal_normal = counts[("calibration", "normal")]
        cal_anomaly = counts[("calibration", "anomaly")]
        test_normal = counts[("test", "normal")]
        test_anomaly = counts[("test", "anomaly")]
        rows.append(
            {
                "subset": subset,
                "train_normal": train_normal,
                "calibration_normal": cal_normal,
                "calibration_anomaly": cal_anomaly,
                "calibration_total": cal_normal + cal_anomaly,
                "test_normal": test_normal,
                "test_anomaly": test_anomaly,
                "test_total": test_normal + test_anomaly,
                "total_images": train_normal + cal_normal + cal_anomaly + test_normal + test_anomaly,
            }
        )
    return rows


def _build_training_loss_summary(loss_rows: list[dict[str, Any]]) -> list[dict[str, Any]]:
    summary: list[dict[str, Any]] = []
    for subset in SUBSETS:
        subset_rows = sorted(
            (r for r in loss_rows if r.get("subset") == subset),
            key=lambda r: int(r["epoch"]),
        )
        if not subset_rows:
            continue
        first = subset_rows[0]
        last = subset_rows[-1]
        e1_total = float(first["train_loss"])
        e20_total = float(last["train_loss"])
        reduction_pct = ((e1_total - e20_total) / e1_total * 100.0) if e1_total > 0 else 0.0
        summary.append(
            {
                "subset": subset,
                "epochs": int(last["epoch"]),
                "epoch1_train_loss": round(e1_total, 4),
                "epoch1_train_st": round(float(first["train_st"]), 4),
                "epoch1_train_ae": round(float(first["train_ae"]), 4),
                "epoch1_train_stae": round(float(first["train_stae"]), 4),
                "final_train_loss": round(e20_total, 4),
                "final_train_st": round(float(last["train_st"]), 4),
                "final_train_ae": round(float(last["train_ae"]), 4),
                "final_train_stae": round(float(last["train_stae"]), 4),
                "total_loss_reduction_pct": round(reduction_pct, 2),
            }
        )
    return summary


def _build_risk_coverage_summary(rc_rows: list[dict[str, Any]]) -> list[dict[str, Any]]:
    pooled_rows = [r for r in rc_rows if r.get("subset") == "overall_pooled"]
    baselines: dict[str, tuple[float, float]] = {}
    for r in pooled_rows:
        if float(r["target_coverage"]) == 0.0:
            baselines[str(r["model"])] = (float(r["direct_ai_far"]), float(r["direct_ai_frr"]))

    enriched: list[dict[str, Any]] = []
    for r in pooled_rows:
        model = str(r["model"])
        base_far, base_frr = baselines.get(model, (float(r["direct_ai_far"]), float(r["direct_ai_frr"])))
        h100_far = float(r["triage_human100_far"])
        h95_far = float(r["triage_human95_far_mean"])
        h100_frr = float(r["triage_human100_frr"])
        h95_frr = float(r["triage_human95_frr_mean"])
        enriched.append(
            {
                "model": model,
                "target_coverage": float(r["target_coverage"]),
                "realized_coverage": float(r["realized_coverage"]),
                "direct_ai_far": round(base_far, 4),
                "direct_ai_frr": round(base_frr, 4),
                "triage_human100_far": round(h100_far, 4),
                "triage_human100_frr": round(h100_frr, 4),
                "triage_human95_far_mean": round(h95_far, 4),
                "triage_human95_far_std": round(float(r["triage_human95_far_std"]), 4),
                "triage_human95_frr_mean": round(h95_frr, 4),
                "triage_human95_frr_std": round(float(r["triage_human95_frr_std"]), 4),
                "far_reduction_h100_pct": round(((base_far - h100_far) / base_far * 100.0) if base_far > 0 else 0.0, 2),
                "far_reduction_h95_pct": round(((base_far - h95_far) / base_far * 100.0) if base_far > 0 else 0.0, 2),
                "frr_reduction_h100_pct": round(((base_frr - h100_frr) / base_frr * 100.0) if base_frr > 0 else 0.0, 2),
                "frr_reduction_h95_pct": round(((base_frr - h95_frr) / base_frr * 100.0) if base_frr > 0 else 0.0, 2),
            }
        )
    return enriched


def enrich_model_comparison_rows(raw_rows: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """Compute exact Accuracy, Specificity, Balanced Accuracy, and MCC onto Phase 2 rows."""
    per_model_exact: dict[str, list[dict[str, float]]] = {m: [] for m in MODELS}
    enriched: list[dict[str, Any]] = []

    # First pass: compute exact derived metrics for pcb1-pcb4
    for row in raw_rows:
        model = str(row["model"])
        subset = str(row["subset"])
        if subset == "overall_macro":
            continue
        derived = compute_confusion_derived_metrics(
            int(row["tn"]),
            int(row["fp"]),
            int(row["fn"]),
            int(row["tp"]),
        )
        per_model_exact.setdefault(model, []).append(derived)

    # Second pass: emit all rows preserving original order + enriched metrics
    for row in raw_rows:
        model = str(row["model"])
        subset = str(row["subset"])
        item = dict(row)
        tn, fp, fn, tp = int(row["tn"]), int(row["fp"]), int(row["fn"]), int(row["tp"])
        pooled = compute_confusion_derived_metrics(tn, fp, fn, tp)

        if subset == "overall_macro":
            sub_list = per_model_exact.get(model, [])
            n = len(sub_list) or 1
            item["accuracy"] = round(sum(d["accuracy_exact"] for d in sub_list) / n, 4)
            item["specificity"] = round(sum(d["specificity_exact"] for d in sub_list) / n, 4)
            item["balanced_accuracy"] = round(sum(d["balanced_accuracy_exact"] for d in sub_list) / n, 4)
            item["mcc"] = round(sum(d["mcc_exact"] for d in sub_list) / n, 4)
            item["pooled_accuracy"] = pooled["accuracy"]
            item["pooled_specificity"] = pooled["specificity"]
            item["pooled_balanced_accuracy"] = pooled["balanced_accuracy"]
            item["pooled_mcc"] = pooled["mcc"]
        else:
            item["accuracy"] = pooled["accuracy"]
            item["specificity"] = pooled["specificity"]
            item["balanced_accuracy"] = pooled["balanced_accuracy"]
            item["mcc"] = pooled["mcc"]
            item["pooled_accuracy"] = pooled["accuracy"]
            item["pooled_specificity"] = pooled["specificity"]
            item["pooled_balanced_accuracy"] = pooled["balanced_accuracy"]
            item["pooled_mcc"] = pooled["mcc"]

        item["total_samples"] = pooled["total_samples"]
        item["normal_samples"] = pooled["normal_samples"]
        item["anomaly_samples"] = pooled["anomaly_samples"]
        enriched.append(_sanitize_numbers(item))

    return enriched


def _fmt(val: Any, digits: int = 4) -> str:
    if val is None:
        return "—"
    if isinstance(val, int) and not isinstance(val, bool):
        return str(val)
    return f"{float(val):.{digits}f}"


def _ordered_table_rows(rows: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """Order rows per model (PCB1..PCB4 then overall_macro) for clean paper tables."""
    order_subset = {"pcb1": 0, "pcb2": 1, "pcb3": 2, "pcb4": 3, "overall_macro": 4}
    order_model = {"EfficientAD": 0, "PatchCore": 1}
    return sorted(
        rows,
        key=lambda r: (
            order_model.get(str(r["model"]), 99),
            order_subset.get(str(r["subset"]), 99),
        ),
    )


def _build_markdown_report(summary: dict[str, Any]) -> str:
    rows = _ordered_table_rows(summary["model_comparison"])
    macro = summary["macro_summary"]
    thresholds = summary["calibrated_thresholds"]
    rc_summary = summary["risk_coverage_summary"]
    loss_summary = summary["training_loss_summary"]
    split_counts = summary["dataset_splits"]

    ead_m = macro["EfficientAD"]
    pc_m = macro["PatchCore"]
    speedup = pc_m["avg_inference_ms"] / ead_m["avg_inference_ms"]
    size_ratio = pc_m["model_disk_mb"] / ead_m["model_disk_mb"]

    lines: list[str] = [
        "# Complete Experimental Evaluation Report (VisA PCB1–PCB4)",
        "",
        "Generated strictly from real Phase 2 evaluation outputs (`artifacts/evaluation/model_comparison_metrics.csv`, `calibrated_thresholds.json`, `risk_coverage_results.csv`, `efficientad_training_losses.csv`, and `pcb{1..4}_splits.csv`) via `src/evaluation/compile_metrics_pack.py`.",
        "",
        "## 1. Derived Classification Metric Definitions",
        "",
        "From the held-out 70% test confusion counts ($TP, TN, FP, FN$), derived metrics are computed exactly as:",
        "",
        "- **Accuracy:** $\\frac{TP + TN}{TP + TN + FP + FN}$",
        "- **Specificity (True Negative Rate, TNR):** $\\frac{TN}{TN + FP}$",
        "- **Recall (Sensitivity / TPR):** $\\frac{TP}{TP + FN}$",
        "- **Balanced Accuracy:** $\\frac{\\text{Recall} + \\text{Specificity}}{2}$",
        "- **Matthews Correlation Coefficient (MCC):** $\\frac{TP \\cdot TN - FP \\cdot FN}{\\sqrt{(TP + FP)(TP + FN)(TN + FP)(TN + FN)}}$",
        "- **False Acceptance Rate (FAR, missed defects):** $\\frac{FN}{TP + FN} = 1 - \\text{Recall}$",
        "- **False Rejection Rate (FRR, false alarms):** $\\frac{FP}{TN + FP} = 1 - \\text{Specificity}$",
        "",
        "## 2. Executive Macro Summary (EfficientAD vs. PatchCore)",
        "",
        "| Metric | EfficientAD (Macro Avg) | PatchCore (Macro Avg) | Comparison |",
        "|---|---:|---:|---|",
        f"| Image Accuracy | {_fmt(ead_m['accuracy'])} | {_fmt(pc_m['accuracy'])} | +{_fmt(ead_m['accuracy'] - pc_m['accuracy'])} |",
        f"| Balanced Accuracy | {_fmt(ead_m['balanced_accuracy'])} | {_fmt(pc_m['balanced_accuracy'])} | +{_fmt(ead_m['balanced_accuracy'] - pc_m['balanced_accuracy'])} |",
        f"| Specificity (TNR) | {_fmt(ead_m['specificity'])} | {_fmt(pc_m['specificity'])} | +{_fmt(ead_m['specificity'] - pc_m['specificity'])} |",
        f"| Image AUROC | {_fmt(ead_m['image_auroc'])} | {_fmt(pc_m['image_auroc'])} | +{_fmt(ead_m['image_auroc'] - pc_m['image_auroc'])} |",
        f"| Image AP | {_fmt(ead_m['image_ap'])} | {_fmt(pc_m['image_ap'])} | +{_fmt(ead_m['image_ap'] - pc_m['image_ap'])} |",
        f"| Precision | {_fmt(ead_m['precision'])} | {_fmt(pc_m['precision'])} | +{_fmt(ead_m['precision'] - pc_m['precision'])} |",
        f"| Recall (TPR) | {_fmt(ead_m['recall'])} | {_fmt(pc_m['recall'])} | +{_fmt(ead_m['recall'] - pc_m['recall'])} |",
        f"| F1-Score | {_fmt(ead_m['f1_score'])} | {_fmt(pc_m['f1_score'])} | +{_fmt(ead_m['f1_score'] - pc_m['f1_score'])} |",
        f"| Matthews Correlation (MCC) | {_fmt(ead_m['mcc'])} | {_fmt(pc_m['mcc'])} | +{_fmt(ead_m['mcc'] - pc_m['mcc'])} |",
        f"| Direct AI FAR (Macro) | {_fmt(ead_m['far'])} | {_fmt(pc_m['far'])} | {_fmt(ead_m['far'] - pc_m['far'])} |",
        f"| Direct AI FRR (Macro) | {_fmt(ead_m['frr'])} | {_fmt(pc_m['frr'])} | {_fmt(ead_m['frr'] - pc_m['frr'])} |",
        f"| Pixel AUROC | {_fmt(ead_m['pixel_auroc'])} | {_fmt(pc_m['pixel_auroc'])} | {_fmt(ead_m['pixel_auroc'] - pc_m['pixel_auroc'])} |",
        f"| Pixel AP | {_fmt(ead_m['pixel_ap'])} | {_fmt(pc_m['pixel_ap'])} | {_fmt(ead_m['pixel_ap'] - pc_m['pixel_ap'])} |",
        f"| Pixel Dice | {_fmt(ead_m['pixel_dice'])} | {_fmt(pc_m['pixel_dice'])} | {_fmt(ead_m['pixel_dice'] - pc_m['pixel_dice'])} |",
        f"| Pixel IoU | {_fmt(ead_m['pixel_iou'])} | {_fmt(pc_m['pixel_iou'])} | {_fmt(ead_m['pixel_iou'] - pc_m['pixel_iou'])} |",
        f"| Inference Latency (ms/img) | {_fmt(ead_m['avg_inference_ms'], 3)} | {_fmt(pc_m['avg_inference_ms'], 3)} | {speedup:.2f}× faster |",
        f"| Model Disk Footprint (MB) | {_fmt(ead_m['model_disk_mb'], 2)} | {_fmt(pc_m['model_disk_mb'], 2)} | {size_ratio:.2f}× smaller |",
        f"| Training / Indexing Time (s) | {_fmt(ead_m['train_time_s'], 2)} | {_fmt(pc_m['train_time_s'], 2)} | {_fmt(ead_m['train_time_s'] - pc_m['train_time_s'], 2)} s |",
        "",
        f"> **Pooled Test Counts ($N={ead_m['total_samples']}$: {ead_m['normal_samples']} normal, {ead_m['anomaly_samples']} anomalous):** EfficientAD achieves pooled Accuracy `{_fmt(ead_m['pooled_accuracy'])}`, Balanced Accuracy `{_fmt(ead_m['pooled_balanced_accuracy'])}`, Specificity `{_fmt(ead_m['pooled_specificity'])}`, and MCC `{_fmt(ead_m['pooled_mcc'])}` (`TN={ead_m['tn']}, FP={ead_m['fp']}, FN={ead_m['fn']}, TP={ead_m['tp']}`), vs. PatchCore pooled Accuracy `{_fmt(pc_m['pooled_accuracy'])}`, Balanced Accuracy `{_fmt(pc_m['pooled_balanced_accuracy'])}`, Specificity `{_fmt(pc_m['pooled_specificity'])}`, and MCC `{_fmt(pc_m['pooled_mcc'])}` (`TN={pc_m['tn']}, FP={pc_m['fp']}, FN={pc_m['fn']}, TP={pc_m['tp']}`).",
        "",
        "## 3. Image-Level Classification & Operational Metrics (PCB1–PCB4 + Macro)",
        "",
        "| Model | Subset | TN | FP | FN | TP | Acc | Bal Acc | Spec | AUROC | AP | Prec | Recall | F1 | MCC | FAR | FRR |",
        "|---|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|",
    ]

    for r in rows:
        sub_lbl = "MACRO" if r["subset"] == "overall_macro" else str(r["subset"]).upper()
        lines.append(
            f"| {r['model']} | {sub_lbl} | {r['tn']} | {r['fp']} | {r['fn']} | {r['tp']} | "
            f"{_fmt(r['accuracy'])} | {_fmt(r['balanced_accuracy'])} | {_fmt(r['specificity'])} | "
            f"{_fmt(r['image_auroc'])} | {_fmt(r['image_ap'])} | {_fmt(r['precision'])} | "
            f"{_fmt(r['recall'])} | {_fmt(r['f1_score'])} | {_fmt(r['mcc'])} | "
            f"{_fmt(r['far'])} | {_fmt(r['frr'])} |"
        )

    lines.extend(
        [
            "",
            "## 4. Pixel-Level Localization & Efficiency Benchmarks",
            "",
            "| Model | Subset | Pixel AUROC | Pixel AP | Pixel Dice | Pixel IoU | Anom-Only Dice | Anom-Only IoU | Latency (ms) | Disk (MB) | Train Time (s) |",
            "|---|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|",
        ]
    )

    for r in rows:
        sub_lbl = "MACRO" if r["subset"] == "overall_macro" else str(r["subset"]).upper()
        lines.append(
            f"| {r['model']} | {sub_lbl} | {_fmt(r['pixel_auroc'])} | {_fmt(r['pixel_ap'])} | "
            f"{_fmt(r['pixel_dice'])} | {_fmt(r['pixel_iou'])} | {_fmt(r['anomaly_only_dice'])} | "
            f"{_fmt(r['anomaly_only_iou'])} | {_fmt(r['avg_inference_ms'], 3)} | "
            f"{_fmt(r['model_disk_mb'], 2)} | {_fmt(r['train_time_s'], 1)} |"
        )

    lines.extend(
        [
            "",
            "## 5. Calibrated Selective-Prediction Thresholds (30% Calibration Split)",
            "",
            "| Architecture | Subset | $T_{\\text{opt}}$ | $T_{\\text{low}}$ (Auto-Accept) | $T_{\\text{high}}$ (Hold/Reject) | $T_{\\text{pix}}$ (Pixel Mask) |",
            "|---|---|---:|---:|---:|---:|",
        ]
    )

    for arch_key, arch_name in (("efficientad", "EfficientAD"), ("patchcore", "PatchCore")):
        for subset in SUBSETS:
            th = thresholds[arch_key][subset]
            lines.append(
                f"| {arch_name} | {subset.upper()} | {_fmt(th['t_opt'], 6)} | {_fmt(th['t_low'], 6)} | "
                f"{_fmt(th['t_high'], 6)} | {_fmt(th['t_pix'], 6)} |"
            )

    lines.extend(
        [
            "",
            "## 6. Selective Prediction Risk-Coverage Analysis (Pooled 0%–40% Human Review)",
            "",
            "| Model | Target Cov | Realized Cov | Direct FAR | Triage FAR (100% Human) | FAR Reduction (100%) | Triage FAR (95% Human) | FAR Reduction (95%) | Direct FRR | Triage FRR (100%) | Triage FRR (95%) |",
            "|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|",
        ]
    )

    for rc in rc_summary:
        lines.append(
            f"| {rc['model']} | {rc['target_coverage'] * 100:.0f}% | {rc['realized_coverage'] * 100:.2f}% | "
            f"{_fmt(rc['direct_ai_far'])} | {_fmt(rc['triage_human100_far'])} | {rc['far_reduction_h100_pct']:.2f}% | "
            f"{_fmt(rc['triage_human95_far_mean'])} ± {_fmt(rc['triage_human95_far_std'])} | {rc['far_reduction_h95_pct']:.2f}% | "
            f"{_fmt(rc['direct_ai_frr'])} | {_fmt(rc['triage_human100_frr'])} | "
            f"{_fmt(rc['triage_human95_frr_mean'])} ± {_fmt(rc['triage_human95_frr_std'])} |"
        )

    lines.extend(
        [
            "",
            "## 7. EfficientAD 20-Epoch Backpropagation Training Convergence",
            "",
            "| Subset | Epochs | Epoch 1 Total Loss | Epoch 20 Total Loss | Loss Reduction | Epoch 20 ST | Epoch 20 AE | Epoch 20 ST-AE |",
            "|---|---:|---:|---:|---:|---:|---:|---:|",
        ]
    )

    for ls in loss_summary:
        lines.append(
            f"| {ls['subset'].upper()} | {ls['epochs']} | {_fmt(ls['epoch1_train_loss'])} | "
            f"{_fmt(ls['final_train_loss'])} | {ls['total_loss_reduction_pct']:.2f}% | "
            f"{_fmt(ls['final_train_st'])} | {_fmt(ls['final_train_ae'])} | {_fmt(ls['final_train_stae'])} |"
        )

    if split_counts:
        lines.extend(
            [
                "",
                "## 8. Leak-Free Dataset Split Distribution (VisA PCB1–PCB4)",
                "",
                "| Subset | Train (Normal) | Calibration (Normal / Anomaly) | Held-Out Test (Normal / Anomaly) | Total Images |",
                "|---|---:|---:|---:|---:|",
            ]
        )
        for sp in split_counts:
            lines.append(
                f"| {sp['subset'].upper()} | {sp['train_normal']} | "
                f"{sp['calibration_normal']} / {sp['calibration_anomaly']} ({sp['calibration_total']}) | "
                f"{sp['test_normal']} / {sp['test_anomaly']} ({sp['test_total']}) | {sp['total_images']} |"
            )

    # Paper-ready LaTeX snippets
    lines.extend(
        [
            "",
            "## 9. Paper-Ready LaTeX Table Snippets (`booktabs`)",
            "",
            "### Table A: Image-Level Classification & Efficiency Comparison",
            "",
            "```latex",
            "\\begin{table*}[t]",
            "\\centering",
            "\\caption{Per-subset and macro-averaged image-level classification and operational benchmarks on the 70\\% held-out VisA PCB1--PCB4 test split.}",
            "\\label{tab:pcb-image-benchmark}",
            "\\resizebox{\\textwidth}{!}{%",
            "\\begin{tabular}{llccccccccccc}",
            "\\toprule",
            "Model & Subset & Acc & Bal. Acc & Spec & AUROC & AP & Prec & Recall & F1 & MCC & Latency (ms) & Disk (MB) \\\\",
            "\\midrule",
        ]
    )

    for idx, r in enumerate(rows):
        if idx == 5:
            lines.append("\\midrule")
        sub_lbl = "\\textbf{Macro Avg}" if r["subset"] == "overall_macro" else str(r["subset"]).upper()
        lines.append(
            f"{r['model']} & {sub_lbl} & {_fmt(r['accuracy'])} & {_fmt(r['balanced_accuracy'])} & "
            f"{_fmt(r['specificity'])} & {_fmt(r['image_auroc'])} & {_fmt(r['image_ap'])} & "
            f"{_fmt(r['precision'])} & {_fmt(r['recall'])} & {_fmt(r['f1_score'])} & "
            f"{_fmt(r['mcc'])} & {_fmt(r['avg_inference_ms'], 2)} & {_fmt(r['model_disk_mb'], 2)} \\\\"
        )

    lines.extend(
        [
            "\\bottomrule",
            "\\end{tabular}%",
            "}",
            "\\end{table*}",
            "```",
            "",
            "### Table B: Pixel-Level Localization & Selective-Prediction Risk-Coverage",
            "",
            "```latex",
            "\\begin{table}[t]",
            "\\centering",
            "\\caption{Pixel-level anomaly localization metrics (binarized masks) across VisA PCB1--PCB4.}",
            "\\label{tab:pcb-pixel-benchmark}",
            "\\begin{tabular}{llcccc}",
            "\\toprule",
            "Model & Subset & Pix. AUROC & Pix. AP & Pix. Dice & Pix. IoU \\\\",
            "\\midrule",
        ]
    )

    for idx, r in enumerate(rows):
        if idx == 5:
            lines.append("\\midrule")
        sub_lbl = "\\textbf{Macro Avg}" if r["subset"] == "overall_macro" else str(r["subset"]).upper()
        lines.append(
            f"{r['model']} & {sub_lbl} & {_fmt(r['pixel_auroc'])} & {_fmt(r['pixel_ap'])} & "
            f"{_fmt(r['pixel_dice'])} & {_fmt(r['pixel_iou'])} \\\\"
        )

    lines.extend(
        [
            "\\bottomrule",
            "\\end{tabular}",
            "\\end{table}",
            "```",
            "",
            "```latex",
            "\\begin{table}[t]",
            "\\centering",
            "\\caption{Pooled Risk-Coverage selective prediction performance across 0\\%--40\\% human escalation on VisA PCB1--PCB4 ($N=562$).}",
            "\\label{tab:pcb-risk-coverage}",
            "\\begin{tabular}{lccccc}",
            "\\toprule",
            "Model & Target Cov & Realized Cov & FAR (100\\% Human) & FAR (95\\% Human) & FRR (95\\% Human) \\\\",
            "\\midrule",
        ]
    )

    for idx, rc in enumerate(rc_summary):
        if idx == len(rc_summary) // 2:
            lines.append("\\midrule")
        lines.append(
            f"{rc['model']} & {rc['target_coverage'] * 100:.0f}\\% & {rc['realized_coverage'] * 100:.2f}\\% & "
            f"{_fmt(rc['triage_human100_far'])} & {_fmt(rc['triage_human95_far_mean'])} & {_fmt(rc['triage_human95_frr_mean'])} \\\\"
        )

    lines.extend(
        [
            "\\bottomrule",
            "\\end{tabular}",
            "\\end{table}",
            "```",
            "",
        ]
    )
    return "\n".join(lines)


def compile_metrics_pack(
    *,
    eval_dir: Path = EVAL_DIR,
    docs_dir: Path = DOCS_DIR,
    write_outputs: bool = True,
) -> dict[str, Any]:
    """Read real Phase 2 artifacts, compute derived metrics, and export CSV/JSON/MD pack."""
    raw_comparison = _read_csv_rows(eval_dir / "model_comparison_metrics.csv")
    risk_coverage_rows = _read_csv_rows(eval_dir / "risk_coverage_results.csv")
    training_loss_rows = _read_csv_rows(eval_dir / "efficientad_training_losses.csv")

    thresholds_path = eval_dir / "calibrated_thresholds.json"
    if not thresholds_path.exists():
        raise FileNotFoundError(f"Missing required Phase 2 artifact: {thresholds_path}")
    calibrated_thresholds = _sanitize_numbers(
        json.loads(thresholds_path.read_text(encoding="utf-8"))
    )

    audit_path = eval_dir / "visa_pcb_audit_summary.json"
    dataset_audit = (
        _sanitize_numbers(json.loads(audit_path.read_text(encoding="utf-8")))
        if audit_path.exists()
        else []
    )

    enriched_rows = enrich_model_comparison_rows(raw_comparison)
    macro_summary = {
        row["model"]: row
        for row in enriched_rows
        if row["subset"] == "overall_macro"
    }
    risk_coverage_summary = _build_risk_coverage_summary(risk_coverage_rows)
    training_loss_summary = _build_training_loss_summary(training_loss_rows)
    dataset_splits = _load_split_counts(eval_dir)

    summary_payload = _sanitize_numbers(
        {
            "metadata": {
                "source_files": [
                    "artifacts/evaluation/model_comparison_metrics.csv",
                    "artifacts/evaluation/calibrated_thresholds.json",
                    "artifacts/evaluation/risk_coverage_results.csv",
                    "artifacts/evaluation/efficientad_training_losses.csv",
                ],
                "formulas": {
                    "accuracy": "(TP + TN) / (TP + TN + FP + FN)",
                    "specificity": "TN / (TN + FP)",
                    "balanced_accuracy": "(Recall + Specificity) / 2",
                    "mcc": "(TP*TN - FP*FN) / sqrt((TP+FP)*(TP+FN)*(TN+FP)*(TN+FN))",
                },
            },
            "macro_summary": macro_summary,
            "model_comparison": enriched_rows,
            "calibrated_thresholds": calibrated_thresholds,
            "risk_coverage_summary": risk_coverage_summary,
            "risk_coverage": _sanitize_numbers(risk_coverage_rows),
            "training_loss_summary": training_loss_summary,
            "dataset_splits": dataset_splits,
            "dataset_audit": dataset_audit,
        }
    )

    if write_outputs:
        eval_dir.mkdir(parents=True, exist_ok=True)
        docs_dir.mkdir(parents=True, exist_ok=True)

        csv_out = eval_dir / "complete_evaluation_summary.csv"
        fieldnames = list(enriched_rows[0].keys())
        with csv_out.open("w", encoding="utf-8", newline="") as handle:
            writer = csv.DictWriter(handle, fieldnames=fieldnames)
            writer.writeheader()
            for row in enriched_rows:
                writer.writerow({k: "" if row[k] is None else row[k] for k in fieldnames})

        json_out = eval_dir / "complete_evaluation_summary.json"
        json_out.write_text(
            json.dumps(summary_payload, indent=2, allow_nan=False) + "\n",
            encoding="utf-8",
        )

        md_out = docs_dir / "EVALUATION_REPORT.md"
        md_out.write_text(_build_markdown_report(summary_payload), encoding="utf-8")

    return summary_payload


def main() -> int:
    summary = compile_metrics_pack(write_outputs=True)
    print("Compiled complete academic evaluation pack:")
    for model, row in summary["macro_summary"].items():
        print(
            f"  {model:11s} | Acc={row['accuracy']:.4f} | BalAcc={row['balanced_accuracy']:.4f} "
            f"| Spec={row['specificity']:.4f} | MCC={row['mcc']:.4f} "
            f"| ImgAUROC={row['image_auroc']:.4f} | PixAUROC={row['pixel_auroc']:.4f} "
            f"| PixIoU={row['pixel_iou']:.4f}"
        )
    print(f"Wrote: {EVAL_DIR / 'complete_evaluation_summary.csv'}")
    print(f"Wrote: {EVAL_DIR / 'complete_evaluation_summary.json'}")
    print(f"Wrote: {DOCS_DIR / 'EVALUATION_REPORT.md'}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
