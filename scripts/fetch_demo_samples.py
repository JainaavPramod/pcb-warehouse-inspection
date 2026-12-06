#!/usr/bin/env python3
"""
Download VisA_20220922.tar to a temporary folder, extract ONLY 2 held-out 'test' split
images (1 Normal + 1 Anomalous) per PCB subset (8 images total) into data/demo_samples/,
and delete the temporary archive automatically.
"""

from __future__ import annotations

import argparse
import csv
import shutil
import subprocess
import sys
import tarfile
import tempfile
import urllib.request
from pathlib import Path

VISA_URL = "https://amazon-visual-anomaly.s3.us-west-2.amazonaws.com/VisA_20220922.tar"
PCB_SUBSETS = ("pcb1", "pcb2", "pcb3", "pcb4")

PROJECT_ROOT = Path(__file__).resolve().parents[1]
EVAL_DIR = PROJECT_ROOT / "artifacts" / "evaluation"
DEMO_DIR = PROJECT_ROOT / "data" / "demo_samples"


def select_held_out_samples(eval_dir: Path, sample_index: int = 0) -> dict[str, dict[str, str]]:
    """
    Strictly select 1 Normal and 1 Anomalous image from the 'test' split in
    artifacts/evaluation/pcb{1..4}_splits.csv.
    """
    selected: dict[str, dict[str, str]] = {}
    for subset in PCB_SUBSETS:
        csv_path = eval_dir / f"{subset}_splits.csv"
        if not csv_path.exists():
            raise FileNotFoundError(f"Missing split manifest: {csv_path}")

        normal_test: list[str] = []
        anomaly_test: list[str] = []
        with csv_path.open("r", encoding="utf-8", newline="") as handle:
            for row in csv.DictReader(handle):
                if row.get("split", "").strip() != "test":
                    continue
                rel_img = row["image"].strip()
                if row.get("binary_label", "").strip() == "0":
                    normal_test.append(rel_img)
                elif row.get("binary_label", "").strip() == "1":
                    anomaly_test.append(rel_img)

        if not normal_test or not anomaly_test:
            raise RuntimeError(f"Insufficient held-out test samples in {csv_path}")

        selected[subset] = {
            "normal": normal_test[sample_index % len(normal_test)],
            "anomaly": anomaly_test[sample_index % len(anomaly_test)],
        }
    return selected


def download_visa_tar(dest_tar: Path) -> None:
    """Download VisA_20220922.tar to `dest_tar` using curl when available or urllib fallback."""
    print(f"Downloading {VISA_URL} -> {dest_tar} ...")
    if shutil.which("curl"):
        subprocess.run(
            ["curl", "-fL", "--retry", "3", "--retry-delay", "3", "-o", str(dest_tar), VISA_URL],
            check=True,
        )
        return

    with urllib.request.urlopen(VISA_URL, timeout=60) as resp, dest_tar.open("wb") as out:
        while True:
            chunk = resp.read(4 * 1024 * 1024)
            if not chunk:
                break
            out.write(chunk)


def extract_selected_samples(selected: dict[str, dict[str, str]], out_dir: Path) -> list[Path]:
    """Extract only the 8 selected held-out test images into `data/demo_samples/{pcb1..pcb4}/`."""
    out_dir.mkdir(parents=True, exist_ok=True)
    target_map: dict[str, Path] = {}
    for subset, pair in selected.items():
        subset_dir = out_dir / subset
        subset_dir.mkdir(parents=True, exist_ok=True)
        for kind in ("normal", "anomaly"):
            rel = pair[kind]
            target_map[rel] = subset_dir / f"{kind}_{Path(rel).name}"

    # Fast path if local extracted VisA dataset already exists
    local_visa_root = PROJECT_ROOT / "data" / "raw" / "visa"
    if all((local_visa_root / rel).exists() for rel in target_map):
        print(f"Found local VisA files at {local_visa_root}; copying 8 held-out test samples...")
        saved = []
        for rel, dst in target_map.items():
            shutil.copy2(local_visa_root / rel, dst)
            saved.append(dst)
        return saved

    saved_paths: list[Path] = []
    with tempfile.TemporaryDirectory(prefix="visa_demo_") as tmp_dir:
        tar_path = Path(tmp_dir) / "VisA_20220922.tar"
        download_visa_tar(tar_path)

        print("Scanning archive for the 8 selected held-out test images...")
        remaining = dict(target_map)
        with tarfile.open(tar_path, mode="r:") as tf:
            for member in tf:
                if not member.isfile():
                    continue
                normalized = member.name.lstrip("./")
                if normalized in remaining:
                    dst = remaining.pop(normalized)
                    src_file = tf.extractfile(member)
                    if src_file is None:
                        raise RuntimeError(f"Could not extract tar member: {member.name}")
                    with src_file, dst.open("wb") as out_f:
                        shutil.copyfileobj(src_file, out_f)
                    saved_paths.append(dst)
                    print(f"  Extracted {normalized} -> {dst.relative_to(PROJECT_ROOT)}")
                    if not remaining:
                        break

        if remaining:
            raise RuntimeError(f"Missing expected files in VisA archive: {sorted(remaining)}")
        print("Temporary VisA archive removed automatically.")

    return saved_paths


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(
        description="Fetch 8 held-out VisA test PCB images (1 normal + 1 anomalous per subset)."
    )
    parser.add_argument(
        "--sample-index",
        type=int,
        default=0,
        help="Deterministic index within each subset's test split (default: 0).",
    )
    parser.add_argument(
        "--dry-run",
        action="store_true",
        help="Print the 8 selected held-out test image paths without downloading.",
    )
    args = parser.parse_args(argv)

    selected = select_held_out_samples(EVAL_DIR, sample_index=args.sample_index)
    if args.dry_run:
        print("Selected held-out 'test' split samples (dry-run):")
        for subset, pair in selected.items():
            print(f"  {subset}: normal={pair['normal']} | anomaly={pair['anomaly']}")
        return 0

    saved = extract_selected_samples(selected, DEMO_DIR)
    print(f"\nSaved {len(saved)} demo images under {DEMO_DIR.relative_to(PROJECT_ROOT)}/")
    return 0


if __name__ == "__main__":
    sys.exit(main())
