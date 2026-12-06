"""Pydantic request and response schemas for the PCB warehouse inspection API."""

from __future__ import annotations

from datetime import datetime
import math
from typing import Any, Literal

from pydantic import AliasChoices, BaseModel, ConfigDict, Field, field_validator

VALID_SUBSETS = {"pcb1", "pcb2", "pcb3", "pcb4"}
DECISION_ALIASES = {
    "ACCEPT": "ACCEPT",
    "ACCEPTED": "ACCEPT",
    "REJECT": "REJECT",
    "REJECTED": "REJECT",
    "HOLD": "HOLD",
}


class ProductCreate(BaseModel):
    product_id: str = Field(..., min_length=1, max_length=64)
    name: str = Field(..., min_length=1, max_length=255)
    pcb_subset: str = Field(..., min_length=1, max_length=32)
    active_model_version: str | None = Field(default=None, max_length=128)
    policy_version: str = Field(default="triage-v1", max_length=64)
    t_low: float | None = Field(default=None, ge=0.0)
    t_high: float | None = Field(default=None, ge=0.0)
    t_opt: float | None = Field(default=None, ge=0.0)
    t_pix: float | None = Field(default=None, ge=0.0)
    status: str = Field(default="ACTIVE", max_length=32)

    @field_validator("product_id", "name")
    @classmethod
    def require_non_blank(cls, value: str) -> str:
        cleaned = value.strip()
        if not cleaned:
            raise ValueError("Field cannot be blank")
        return cleaned

    @field_validator("pcb_subset")
    @classmethod
    def validate_subset(cls, value: str) -> str:
        cleaned = value.strip().lower()
        if cleaned not in VALID_SUBSETS:
            raise ValueError(f"pcb_subset must be one of {sorted(VALID_SUBSETS)}")
        return cleaned

    @field_validator("t_low", "t_high", "t_opt", "t_pix")
    @classmethod
    def require_finite_threshold(cls, value: float | None) -> float | None:
        if value is not None and not math.isfinite(value):
            raise ValueError("Threshold must be a finite number")
        return value

    @field_validator("status")
    @classmethod
    def normalize_status(cls, value: str) -> str:
        cleaned = value.strip().upper()
        return cleaned or "ACTIVE"


class ProductOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    product_id: str
    name: str
    pcb_subset: str
    active_model_version: str
    policy_version: str
    t_low: float
    t_high: float
    t_opt: float
    t_pix: float
    status: str
    created_at: datetime


class ShipmentCreate(BaseModel):
    shipment_id: str | None = Field(default=None, max_length=64)
    supplier_name: str = Field(..., min_length=1, max_length=255)
    received_at: datetime | None = None
    notes: str = Field(default="")

    @field_validator("shipment_id")
    @classmethod
    def normalize_shipment_id(cls, value: str | None) -> str | None:
        if value is None:
            return None
        cleaned = value.strip()
        return cleaned or None

    @field_validator("supplier_name")
    @classmethod
    def require_supplier_name(cls, value: str) -> str:
        cleaned = value.strip()
        if not cleaned:
            raise ValueError("supplier_name cannot be blank")
        return cleaned


class ShipmentOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    shipment_id: str
    supplier_name: str
    received_at: datetime
    notes: str
    inspection_count: int = 0


class BlockchainRecordOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    record_id: str
    inspection_id: str
    stage: str
    tx_hash: str | None = None
    block_number: int | None = None
    status: str
    contract_address: str | None = None
    error_message: str | None = None
    recorded_at: datetime


class HumanDecisionCreate(BaseModel):
    model_config = ConfigDict(populate_by_name=True)

    final_decision: str = Field(..., min_length=1)
    inspector_id: str = Field(
        ...,
        min_length=1,
        max_length=128,
        validation_alias=AliasChoices("inspector_id", "inspector_name"),
    )
    comments: str = Field(
        default="",
        validation_alias=AliasChoices("comments", "comment"),
    )

    @field_validator("final_decision")
    @classmethod
    def normalize_decision(cls, value: str) -> str:
        key = value.strip().upper()
        if key not in DECISION_ALIASES:
            raise ValueError("final_decision must be ACCEPT, REJECT, or HOLD")
        return DECISION_ALIASES[key]

    @field_validator("inspector_id")
    @classmethod
    def strip_inspector(cls, value: str) -> str:
        cleaned = value.strip()
        if not cleaned:
            raise ValueError("inspector_id cannot be blank")
        return cleaned


class HumanDecisionOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    decision_id: str
    inspection_id: str
    inspector_id: str
    final_decision: str
    comments: str = Field(validation_alias="comment")
    decision_hash: str
    decided_at: datetime


class InspectionOut(BaseModel):
    inspection_id: str
    shipment_id: str
    product_id: str
    pcb_subset: str
    model_version: str
    policy_version: str
    image_path: str
    heatmap_path: str
    image_url: str
    heatmap_url: str
    anomaly_score: float
    inference_ms: float
    ai_recommendation: str
    evidence_hash: str
    status: str
    created_at: datetime
    t_low: float | None = None
    t_high: float | None = None
    t_opt: float | None = None
    t_pix: float | None = None
    blockchain_status: str | None = None
    has_tamper_backup: bool = False
    human_decision: HumanDecisionOut | None = None
    blockchain_records: list[BlockchainRecordOut] = Field(default_factory=list)


class DemoSampleOut(BaseModel):
    product_id: str
    subset: str
    label: Literal["Normal", "Anomalous"]
    filename: str
    preview_url: str


class TamperDemoOut(BaseModel):
    inspection_id: str
    tamper_active: bool
    backup_exists: bool
    message: str


class VerifyInspectionOut(BaseModel):
    inspection_id: str
    verdict: Literal["VERIFIED", "TAMPERED"]
    verified: bool
    verification_scope: str
    stored_evidence_hash: str
    recomputed_evidence_hash: str
    recomputed_image_hash: str
    recomputed_metadata_hash: str
    db_hash_matches: bool
    on_chain_verified: bool | None = None
    blockchain_connected: bool
    contract_address: str | None = None
    on_chain_record: dict[str, Any] | None = None
    details: str


class HealthOut(BaseModel):
    status: str
    api: str
    database: dict[str, Any]
    onnx_models: dict[str, Any]
    blockchain: dict[str, Any]
