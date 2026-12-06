#!/usr/bin/env python3
"""
Extract ONLY 2 held-out 'test' split images (1 Normal + 1 Anomalous) per PCB subset
(8 images total) into data/demo_samples/ from VisA_20220922.tar.

Supports fast HTTP Range tar-header scanning (downloading only ~10 MB of headers and
the 8 target JPEGs instead of the full 1.8 GB archive) with automatic fallback to
full-archive streaming/download when Range requests are unavailable.
"""

from __future__ import annotations

import argparse
from concurrent.futures import ThreadPoolExecutor, as_completed
import csv
import shutil
import subprocess
import sys
import tarfile
import tempfile
import threading
import urllib.request
from pathlib import Path

import requests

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


def _make_session() -> requests.Session:
    session = requests.Session()
    session.trust_env = True
    return session


def _fetch_range(session: requests.Session, url: str, start: int, end: int) -> bytes:
    resp = session.get(url, headers={"Range": f"bytes={start}-{end}"}, timeout=30)
    if resp.status_code not in (200, 206):
        resp.raise_for_status()
    return resp.content


def _find_first_tar_header(
    session: requests.Session, url: str, approx_offset: int, total_size: int, step_bytes: int = 262144
) -> tuple[int, tarfile.TarInfo] | None:
    """Locate the first valid POSIX ustar header at or after `approx_offset`."""
    aligned_start = max(0, (approx_offset // 512) * 512)
    for chunk_idx in range(6):
        chunk_start = aligned_start + chunk_idx * step_bytes
        if chunk_start >= total_size:
            break
        chunk_end = min(total_size - 1, chunk_start + step_bytes - 1)
        overlap_start = max(aligned_start, chunk_start - 512) if chunk_idx > 0 else chunk_start
        buf = _fetch_range(session, url, overlap_start, chunk_end)
        limit = len(buf) - 512
        for off in range(0, limit + 1, 512):
            blk = buf[off : off + 512]
            if blk[257:262] != b"ustar":
                continue
            try:
                ti = tarfile.TarInfo.frombuf(blk, encoding="utf-8", errors="replace")
            except Exception:
                continue
            if ti.name:
                return overlap_start + off, ti
    return None


def _binary_search_prefix_bounds(
    session: requests.Session, url: str, total_size: int
) -> tuple[int, int]:
    """
    Locate a byte window [low_byte, high_byte] that tightly encloses pcb1/..pcb4/
    inside the lexicographically ordered VisA tar archive.
    """
    lo, hi = 0, total_size
    for _ in range(12):
        if hi - lo < 4_000_000:
            break
        mid = (lo + hi) // 2
        found = _find_first_tar_header(session, url, mid, total_size)
        if found is None:
            hi = mid
            continue
        _hdr_off, ti = found
        top_dir = ti.name.lstrip("./").split("/", 1)[0]
        if top_dir < "pcb1":
            lo = mid
        else:
            hi = mid
    pcb_start = max(0, ((lo - 512_000) // 512) * 512)

    lo2, hi2 = pcb_start, total_size
    for _ in range(12):
        if hi2 - lo2 < 4_000_000:
            break
        mid = (lo2 + hi2) // 2
        found = _find_first_tar_header(session, url, mid, total_size)
        if found is None:
            hi2 = mid
            continue
        _hdr_off, ti = found
        top_dir = ti.name.lstrip("./").split("/", 1)[0]
        if top_dir <= "pcb4":
            lo2 = mid
        else:
            hi2 = mid
    pcb_end = min(total_size, ((hi2 + 512_000) // 512) * 512)
    return pcb_start, pcb_end


def _extract_via_http_range(target_map: dict[str, Path]) -> list[Path] | None:
    """
    Use HTTP Range requests to walk only 512-byte tar headers across the pcb1-pcb4
    section of VisA_20220922.tar and download ONLY the 8 selected target images.
    """
    session = _make_session()
    head = session.head(VISA_URL, allow_redirects=True, timeout=20)
    head.raise_for_status()
    accept_ranges = head.headers.get("Accept-Ranges", "").lower()
    content_len = int(head.headers.get("Content-Length", "0"))
    if "bytes" not in accept_ranges or content_len < 1_000_000:
        return None

    print(
        f"Server supports HTTP Range ({content_len / (1024**3):.2f} GiB). "
        "Locating pcb1–pcb4 archive bounds..."
    )
    pcb_start, pcb_end = _binary_search_prefix_bounds(session, VISA_URL, content_len)
    print(
        f"Scanning tar headers across byte window [{pcb_start:,}, {pcb_end:,}] "
        f"({(pcb_end - pcb_start) / (1024**2):.1f} MiB)..."
    )

    num_workers = 24
    span = max(1, pcb_end - pcb_start)
    chunk_size = max(512, ((span // num_workers) // 512) * 512)
    segments: list[tuple[int, int]] = []
    cur = pcb_start
    while cur < pcb_end:
        nxt = min(pcb_end, cur + chunk_size)
        segments.append((cur, nxt))
        cur = nxt

    remaining = dict(target_map)
    rem_lock = threading.Lock()
    saved_paths: list[Path] = []
    stop_event = threading.Event()

    def scan_segment(seg_start: int, seg_end: int) -> None:
        local_sess = _make_session()
        anchor = _find_first_tar_header(local_sess, VISA_URL, seg_start, content_len)
        if anchor is None:
            return
        pos, _ = anchor
        while pos < seg_end and not stop_event.is_set():
            blk = _fetch_range(local_sess, VISA_URL, pos, min(content_len - 1, pos + 511))
            if len(blk) < 512 or blk == b"\x00" * 512:
                break
            try:
                ti = tarfile.TarInfo.frombuf(blk, encoding="utf-8", errors="replace")
            except Exception:
                break

            norm_name = ti.name.lstrip("./")
            data_start = pos + 512
            padded = ((ti.size + 511) // 512) * 512

            dst_path: Path | None = None
            with rem_lock:
                if norm_name in remaining:
                    dst_path = remaining.pop(norm_name)

            if dst_path is not None and ti.isfile() and ti.size > 0:
                img_bytes = _fetch_range(local_sess, VISA_URL, data_start, data_start + ti.size - 1)
                dst_path.write_bytes(img_bytes)
                with rem_lock:
                    saved_paths.append(dst_path)
                    left = len(remaining)
                    if left == 0:
                        stop_event.set()
                print(
                    f"  Extracted {norm_name} ({ti.size // 1024} KB) -> "
                    f"{dst_path.relative_to(PROJECT_ROOT)} (remaining: {left})"
                )

            pos = data_start + padded

    with ThreadPoolExecutor(max_workers=num_workers) as pool:
        futures = [pool.submit(scan_segment, s, e) for s, e in segments]
        for fut in as_completed(futures):
            fut.result()

    if remaining:
        print(f"Range scan missed {len(remaining)} entries; falling back to full tar download.")
        return None
    return saved_paths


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

    # Fast path 1: local extracted VisA dataset already exists
    local_visa_root = PROJECT_ROOT / "data" / "raw" / "visa"
    if all((local_visa_root / rel).exists() for rel in target_map):
        print(f"Found local VisA files at {local_visa_root}; copying 8 held-out test samples...")
        saved = []
        for rel, dst in target_map.items():
            shutil.copy2(local_visa_root / rel, dst)
            saved.append(dst)
        return saved

    # Fast path 2: targeted HTTP Range extraction (avoids downloading all 1.84 GB)
    try:
        range_saved = _extract_via_http_range(target_map)
        if range_saved is not None:
            return range_saved
    except Exception as exc:
        print(f"Targeted HTTP Range extraction failed ({exc}); falling back to full tar download.")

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
