"""Lean 6-table SQLAlchemy ORM schema and Phase 2 artifact seeding."""

from __future__ import annotations

import csv
import json
import math
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

from sqlalchemy import DateTime, Float, ForeignKey, Integer, JSON, String, Text
from sqlalchemy.orm import Mapped, Session, mapped_column, relationship

from src.backend.database import Base, PROJECT_ROOT


def utcnow() -> datetime:
    """Return timezone-aware current UTC timestamp."""
    return datetime.now(timezone.utc)


class Product(Base):
    """Registered PCB product profiles (`PCB-001`..`PCB-004`) with calibrated thresholds."""

    __tablename__ = "products"

    product_id: Mapped[str] = mapped_column(String(64), primary_key=True)
    name: Mapped[str] = mapped_column(String(255), nullable=False)
    pcb_subset: Mapped[str] = mapped_column(String(32), nullable=False, index=True)
    active_model_version: Mapped[str] = mapped_column(String(128), nullable=False)
    policy_version: Mapped[str] = mapped_column(String(64), nullable=False, default="triage-v1")
    t_low: Mapped[float] = mapped_column(Float(precision=53), nullable=False)
    t_high: Mapped[float] = mapped_column(Float(precision=53), nullable=False)
    t_opt: Mapped[float] = mapped_column(Float(precision=53), nullable=False)
    t_pix: Mapped[float] = mapped_column(Float(precision=53), nullable=False)
    status: Mapped[str] = mapped_column(String(32), nullable=False, default="ACTIVE")
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, default=utcnow)

    inspections: Mapped[list["Inspection"]] = relationship(back_populates="product")


class Shipment(Base):
    """Incoming supplier PCB shipment batches."""

    __tablename__ = "shipments"

    shipment_id: Mapped[str] = mapped_column(String(64), primary_key=True)
    supplier_name: Mapped[str] = mapped_column(String(255), nullable=False)
    received_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, default=utcnow)
    notes: Mapped[str] = mapped_column(Text, nullable=False, default="")

    inspections: Mapped[list["Inspection"]] = relationship(back_populates="shipment")


class ModelVersion(Base):
    """Registered CNN model versions (EfficientAD and PatchCore) with Phase 2 metrics."""

    __tablename__ = "model_versions"

    model_version: Mapped[str] = mapped_column(String(128), primary_key=True)
    architecture: Mapped[str] = mapped_column(String(64), nullable=False, index=True)
    pcb_subset: Mapped[str] = mapped_column(String(32), nullable=False, index=True)
    checkpoint_path: Mapped[str] = mapped_column(String(512), nullable=False)
    metrics_json: Mapped[dict[str, Any]] = mapped_column(JSON, nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, default=utcnow)


class Inspection(Base):
    """Individual PCB receiving inspection record created by live CNN ONNX inference."""

    __tablename__ = "inspections"

    inspection_id: Mapped[str] = mapped_column(String(64), primary_key=True)
    shipment_id: Mapped[str] = mapped_column(
        String(64), ForeignKey("shipments.shipment_id"), nullable=False, index=True
    )
    product_id: Mapped[str] = mapped_column(
        String(64), ForeignKey("products.product_id"), nullable=False, index=True
    )
    pcb_subset: Mapped[str] = mapped_column(String(32), nullable=False)
    model_version: Mapped[str] = mapped_column(String(128), nullable=False)
    policy_version: Mapped[str] = mapped_column(String(64), nullable=False, default="triage-v1")
    image_path: Mapped[str] = mapped_column(String(512), nullable=False)
    heatmap_path: Mapped[str] = mapped_column(String(512), nullable=False)
    anomaly_score: Mapped[float] = mapped_column(Float(precision=53), nullable=False)
    inference_ms: Mapped[float] = mapped_column(Float(precision=53), nullable=False)
    ai_recommendation: Mapped[str] = mapped_column(String(64), nullable=False)
    evidence_hash: Mapped[str] = mapped_column(String(66), nullable=False)
    status: Mapped[str] = mapped_column(String(64), nullable=False, default="PENDING_REVIEW")
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, default=utcnow)

    shipment: Mapped["Shipment"] = relationship(back_populates="inspections")
    product: Mapped["Product"] = relationship(back_populates="inspections")
    human_decision: Mapped["HumanDecision | None"] = relationship(
        back_populates="inspection", uselist=False, cascade="all, delete-orphan"
    )
    blockchain_records: Mapped[list["BlockchainRecord"]] = relationship(
        back_populates="inspection",
        order_by="BlockchainRecord.recorded_at",
        cascade="all, delete-orphan",
    )


class HumanDecision(Base):
    """Stage-2 human inspector sign-off linked to an inspection."""

    __tablename__ = "human_decisions"

    decision_id: Mapped[str] = mapped_column(String(64), primary_key=True)
    inspection_id: Mapped[str] = mapped_column(
        String(64), ForeignKey("inspections.inspection_id"), nullable=False, unique=True, index=True
    )
    inspector_id: Mapped[str] = mapped_column(String(128), nullable=False)
    final_decision: Mapped[str] = mapped_column(String(32), nullable=False)
    comment: Mapped[str] = mapped_column(Text, nullable=False, default="")
    decision_hash: Mapped[str] = mapped_column(String(66), nullable=False)
    decided_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, default=utcnow)

    inspection: Mapped["Inspection"] = relationship(back_populates="human_decision")


class BlockchainRecord(Base):
    """Audit trail of Stage-1 (`INFERENCE`) and Stage-2 (`DECISION`) on-chain transactions."""

    __tablename__ = "blockchain_records"

    record_id: Mapped[str] = mapped_column(String(64), primary_key=True)
    inspection_id: Mapped[str] = mapped_column(
        String(64), ForeignKey("inspections.inspection_id"), nullable=False, index=True
    )
    stage: Mapped[str] = mapped_column(String(32), nullable=False)
    tx_hash: Mapped[str | None] = mapped_column(String(128), nullable=True)
    block_number: Mapped[int | None] = mapped_column(Integer, nullable=True)
    status: Mapped[str] = mapped_column(String(32), nullable=False, default="CONFIRMED")
    contract_address: Mapped[str | None] = mapped_column(String(64), nullable=True)
    error_message: Mapped[str | None] = mapped_column(Text, nullable=True)
    recorded_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, default=utcnow)

    inspection: Mapped["Inspection"] = relationship(back_populates="blockchain_records")


DEFAULT_PRODUCT_PROFILES = [
    ("PCB-001", "pcb1", "PCB Assembly Type 1 (VisA PCB1)"),
    ("PCB-002", "pcb2", "PCB Assembly Type 2 (VisA PCB2)"),
    ("PCB-003", "pcb3", "PCB Assembly Type 3 (VisA PCB3)"),
    ("PCB-004", "pcb4", "PCB Assembly Type 4 (VisA PCB4)"),
]


def _parse_csv_value(raw: str) -> Any:
    """Parse CSV cell into int, float, or None when empty/NaN."""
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
        return None if math.isnan(val) else val
    except ValueError:
        return text


def seed_initial_data(
    db: Session,
    *,
    thresholds_path: Path | None = None,
    metrics_csv_path: Path | None = None,
) -> dict[str, int]:
    """
    Idempotently seed the 4 VisA PCB product profiles from calibrated_thresholds.json
    and the EfficientAD + PatchCore model_versions from model_comparison_metrics.csv.
    """
    eval_dir = PROJECT_ROOT / "artifacts" / "evaluation"
    thresholds_file = thresholds_path or (eval_dir / "calibrated_thresholds.json")
    metrics_file = metrics_csv_path or (eval_dir / "model_comparison_metrics.csv")

    if not thresholds_file.exists():
        raise FileNotFoundError(f"Missing calibrated thresholds file: {thresholds_file}")
    if not metrics_file.exists():
        raise FileNotFoundError(f"Missing model comparison metrics CSV: {metrics_file}")

    thresholds_data = json.loads(thresholds_file.read_text(encoding="utf-8"))
    efficientad_thresholds = thresholds_data["efficientad"]

    seeded_products = 0
    for product_id, subset, name in DEFAULT_PRODUCT_PROFILES:
        if db.get(Product, product_id) is None:
            th = efficientad_thresholds[subset]
            db.add(
                Product(
                    product_id=product_id,
                    name=name,
                    pcb_subset=subset,
                    active_model_version=f"efficientad-{subset}-v1",
                    policy_version="triage-v1",
                    t_low=float(th["t_low"]),
                    t_high=float(th["t_high"]),
                    t_opt=float(th["t_opt"]),
                    t_pix=float(th["t_pix"]),
                    status="ACTIVE",
                )
            )
            seeded_products += 1

    seeded_models = 0
    with metrics_file.open("r", encoding="utf-8", newline="") as handle:
        reader = csv.DictReader(handle)
        for raw_row in reader:
            arch = raw_row["model"].strip()
            subset = raw_row["subset"].strip()
            if subset not in {"pcb1", "pcb2", "pcb3", "pcb4"}:
                continue

            arch_slug = arch.lower()
            model_version = f"{arch_slug}-{subset}-v1"
            if db.get(ModelVersion, model_version) is not None:
                continue

            metrics_payload = {k: _parse_csv_value(v) for k, v in raw_row.items()}
            if all(metrics_payload.get(k) is not None for k in ("tn", "fp", "fn", "tp")):
                from src.evaluation.compile_metrics_pack import compute_confusion_derived_metrics

                derived = compute_confusion_derived_metrics(
                    int(metrics_payload["tn"]),
                    int(metrics_payload["fp"]),
                    int(metrics_payload["fn"]),
                    int(metrics_payload["tp"]),
                )
                metrics_payload["accuracy"] = derived["accuracy"]
                metrics_payload["specificity"] = derived["specificity"]
                metrics_payload["balanced_accuracy"] = derived["balanced_accuracy"]
                metrics_payload["mcc"] = derived["mcc"]
            ckpt_rel = f"exported_models/{arch_slug}/{subset}/exported/model.onnx"
            db.add(
                ModelVersion(
                    model_version=model_version,
                    architecture=arch,
                    pcb_subset=subset,
                    checkpoint_path=ckpt_rel,
                    metrics_json=metrics_payload,
                )
            )
            seeded_models += 1

    db.commit()
    return {"products_seeded": seeded_products, "model_versions_seeded": seeded_models}
