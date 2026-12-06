"""Canonical SHA-256 hashing utilities for tamper-evident inspection provenance."""

from __future__ import annotations

import hashlib
import json
from typing import Any


def canonical_json(payload: dict[str, Any]) -> str:
    """Serialize a dictionary deterministically with sorted keys and no extra whitespace."""
    return json.dumps(
        payload,
        sort_keys=True,
        separators=(",", ":"),
        ensure_ascii=False,
        allow_nan=False,
    )


def compute_sha256_hex(data: bytes) -> str:
    """Return lowercase 64-character SHA-256 hex digest for raw bytes."""
    return hashlib.sha256(data).hexdigest()


def ensure_bytes32_hex(hex_digest: str) -> str:
    """Normalize a 64-char hex digest into a 0x-prefixed bytes32 hex string."""
    cleaned = hex_digest.strip().lower()
    if cleaned.startswith("0x"):
        cleaned = cleaned[2:]
    if len(cleaned) != 64:
        raise ValueError(f"Expected 64-char hex SHA-256 digest, got length {len(cleaned)}")
    int(cleaned, 16)
    return "0x" + cleaned


def build_evidence_metadata(
    *,
    inspection_id: str,
    shipment_id: str,
    product_id: str,
    pcb_subset: str,
    model_version: str,
    policy_version: str,
    anomaly_score: float,
    ai_recommendation: str,
) -> dict[str, Any]:
    """Construct the canonical metadata dict bound into the Stage-1 evidence hash."""
    return {
        "ai_recommendation": str(ai_recommendation),
        "anomaly_score": round(float(anomaly_score), 8),
        "inspection_id": str(inspection_id),
        "model_version": str(model_version),
        "pcb_subset": str(pcb_subset),
        "policy_version": str(policy_version),
        "product_id": str(product_id),
        "shipment_id": str(shipment_id),
    }


def compute_evidence_hash_components(
    raw_image_bytes: bytes,
    metadata: dict[str, Any],
) -> dict[str, str]:
    """
    Compute deterministic Stage-1 canonical SHA-256 evidence hash:
      image_hash    = SHA256(raw_image_bytes)
      metadata_hash = SHA256(canonical_json(metadata))
      evidence_hash = 0x + SHA256(image_hash + metadata_hash)
    """
    image_hash = compute_sha256_hex(raw_image_bytes)
    meta_str = canonical_json(metadata)
    metadata_hash = compute_sha256_hex(meta_str.encode("utf-8"))
    combined = (image_hash + metadata_hash).encode("utf-8")
    evidence_hash = ensure_bytes32_hex(compute_sha256_hex(combined))
    return {
        "image_hash": ensure_bytes32_hex(image_hash),
        "metadata_hash": ensure_bytes32_hex(metadata_hash),
        "canonical_metadata": meta_str,
        "evidence_hash": evidence_hash,
    }


def compute_canonical_evidence_hash(
    raw_image_bytes: bytes,
    metadata: dict[str, Any],
) -> str:
    """Return the 0x-prefixed bytes32 SHA-256 evidence hash."""
    return compute_evidence_hash_components(raw_image_bytes, metadata)["evidence_hash"]


def compute_decision_hash(
    *,
    inspection_id: str,
    final_decision: str,
    inspector_id: str,
    comments: str,
    evidence_hash: str,
) -> str:
    """Compute deterministic Stage-2 SHA-256 decision hash bound to evidence_hash."""
    payload = {
        "comments": str(comments or ""),
        "evidence_hash": ensure_bytes32_hex(evidence_hash),
        "final_decision": str(final_decision),
        "inspection_id": str(inspection_id),
        "inspector_id": str(inspector_id),
    }
    return ensure_bytes32_hex(compute_sha256_hex(canonical_json(payload).encode("utf-8")))
