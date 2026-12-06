"""FastAPI application for PCB warehouse receiving inspection and provenance."""

from __future__ import annotations

import csv
import json
import math
import os
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Any
from uuid import uuid4

from fastapi import Depends, FastAPI, File, Form, HTTPException, Query, UploadFile, status
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles
from sqlalchemy import func, select, text
from sqlalchemy.orm import Session, selectinload

from src.backend import database, models
from src.backend.database import PROJECT_ROOT, get_db, init_db
from src.backend.models import (
    BlockchainRecord,
    HumanDecision,
    Inspection,
    Product,
    Shipment,
    seed_initial_data,
)
from src.backend.schemas import (
    HealthOut,
    HumanDecisionCreate,
    InspectionOut,
    ProductCreate,
    ProductOut,
    ShipmentCreate,
    ShipmentOut,
    TamperTestOut,
    TestSampleOut,
    VerifyInspectionOut,
)
from src.blockchain.client import (
    InspectionBlockchainClient,
    blockchain_client,
    build_evidence_metadata,
    compute_decision_hash,
    compute_evidence_hash_components,
)
from src.evaluation.compile_metrics_pack import enrich_model_comparison_rows
from src.models.onnx_inference import (
    RECOMMENDATION_ACCEPT,
    EfficientADOnnxService,
    UPLOADS_DIR,
    onnx_service,
)

ALLOWED_IMAGE_EXTENSIONS = {".png", ".jpg", ".jpeg", ".bmp", ".webp", ".tif", ".tiff"}
EVAL_DIR = PROJECT_ROOT / "artifacts" / "evaluation"
FIGURES_DIR = PROJECT_ROOT / "artifacts" / "figures"
TEST_SAMPLES_DIR = PROJECT_ROOT / "data" / "test_samples"
SUBSET_TO_PRODUCT_ID = {
    "pcb1": "PCB-001",
    "pcb2": "PCB-002",
    "pcb3": "PCB-003",
    "pcb4": "PCB-004",
}


def get_test_samples_dir() -> Path:
    """Resolve held-out VisA test samples directory (supports overriding via environment)."""
    env_dir = os.getenv("TEST_SAMPLES_DIR")
    return Path(env_dir) if env_dir else TEST_SAMPLES_DIR


def get_uploads_dir() -> Path:
    """Resolve runtime uploads directory (supports overriding via environment)."""
    env_dir = os.getenv("INSPECTION_UPLOADS_DIR")
    base = Path(env_dir) if env_dir else UPLOADS_DIR
    (base / "images").mkdir(parents=True, exist_ok=True)
    (base / "heatmaps").mkdir(parents=True, exist_ok=True)
    return base


def get_onnx_service() -> EfficientADOnnxService:
    """Dependency returning the shared cached ONNX inference service."""
    return onnx_service


def get_blockchain_client() -> InspectionBlockchainClient:
    """Dependency returning the Web3.py smart contract client."""
    return blockchain_client


def _resolve_stored_path(path_str: str) -> Path:
    candidate = Path(path_str)
    if candidate.is_absolute():
        return candidate
    return PROJECT_ROOT / candidate


def _to_relative_storage_path(abs_path: Path) -> str:
    try:
        return str(abs_path.resolve().relative_to(PROJECT_ROOT.resolve()))
    except ValueError:
        return str(abs_path)


def _to_static_url(stored_path: str, kind: str) -> str:
    filename = Path(stored_path).name
    return f"/static/uploads/{kind}/{filename}"


def _serialize_inspection(insp: Inspection) -> InspectionOut:
    product = insp.product
    bc_records = list(insp.blockchain_records or [])
    latest_bc_status = bc_records[-1].status if bc_records else None
    img_file = _resolve_stored_path(insp.image_path)
    has_tamper_backup = img_file.with_name(f"{img_file.name}.orig.bak").exists()
    return InspectionOut(
        inspection_id=insp.inspection_id,
        shipment_id=insp.shipment_id,
        product_id=insp.product_id,
        pcb_subset=insp.pcb_subset,
        model_version=insp.model_version,
        policy_version=insp.policy_version,
        image_path=insp.image_path,
        heatmap_path=insp.heatmap_path,
        image_url=_to_static_url(insp.image_path, "images"),
        heatmap_url=_to_static_url(insp.heatmap_path, "heatmaps"),
        anomaly_score=insp.anomaly_score,
        inference_ms=insp.inference_ms,
        ai_recommendation=insp.ai_recommendation,
        evidence_hash=insp.evidence_hash,
        status=insp.status,
        created_at=insp.created_at,
        t_low=product.t_low if product else None,
        t_high=product.t_high if product else None,
        t_opt=product.t_opt if product else None,
        t_pix=product.t_pix if product else None,
        blockchain_status=latest_bc_status,
        has_tamper_backup=has_tamper_backup,
        human_decision=insp.human_decision,
        blockchain_records=bc_records,
    )


def _load_inspection_or_404(db: Session, inspection_id: str) -> Inspection:
    stmt = (
        select(Inspection)
        .options(
            selectinload(Inspection.product),
            selectinload(Inspection.human_decision),
            selectinload(Inspection.blockchain_records),
        )
        .where(Inspection.inspection_id == inspection_id)
    )
    insp = db.scalar(stmt)
    if insp is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Inspection '{inspection_id}' not found",
        )
    return insp


def _parse_eval_cell(raw: str) -> Any:
    text_val = raw.strip()
    if text_val == "":
        return None
    try:
        if "." not in text_val and "e" not in text_val.lower():
            return int(text_val)
    except ValueError:
        pass
    try:
        fval = float(text_val)
        return None if math.isnan(fval) else fval
    except ValueError:
        return text_val


def _read_csv_records(path: Path) -> list[dict[str, Any]]:
    if not path.exists():
        return []
    with path.open("r", encoding="utf-8", newline="") as handle:
        reader = csv.DictReader(handle)
        return [{k: _parse_eval_cell(v) for k, v in row.items()} for row in reader]


def _sanitize_json_numbers(obj: Any) -> Any:
    if isinstance(obj, float):
        return None if math.isnan(obj) or math.isinf(obj) else obj
    if isinstance(obj, list):
        return [_sanitize_json_numbers(item) for item in obj]
    if isinstance(obj, dict):
        return {k: _sanitize_json_numbers(v) for k, v in obj.items()}
    return obj


def _startup_bootstrap() -> None:
    get_uploads_dir()
    init_db()
    with database.SessionLocal() as db:
        seed_initial_data(db)


@asynccontextmanager
async def lifespan(_app: FastAPI):
    _startup_bootstrap()
    yield


def create_app() -> FastAPI:
    """Application factory creating the FastAPI app with CORS, routes, and static uploads."""
    uploads_dir = get_uploads_dir()

    application = FastAPI(
        title="PCB Warehouse Receiving Inspection API",
        version="1.0.0",
        description=(
            "CNN-based visual anomaly detection (EfficientAD ONNX) with selective-prediction "
            "triage and two-stage Hardhat/Solidity inspection provenance."
        ),
        lifespan=lifespan,
    )

    cors_origins_env = os.getenv("CORS_ALLOW_ORIGINS", "")
    cors_origins = [o.strip() for o in cors_origins_env.split(",") if o.strip()] or [
        "http://localhost:5173",
        "http://127.0.0.1:5173",
        "http://localhost:3000",
        "http://127.0.0.1:3000",
        "http://localhost:4173",
        "http://127.0.0.1:4173",
    ]
    application.add_middleware(
        CORSMiddleware,
        allow_origins=cors_origins,
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
    )

    application.mount(
        "/static/uploads",
        StaticFiles(directory=str(uploads_dir)),
        name="static_uploads",
    )

    FIGURES_DIR.mkdir(parents=True, exist_ok=True)
    application.mount(
        "/static/figures",
        StaticFiles(directory=str(FIGURES_DIR)),
        name="static_figures",
    )

    test_samples_dir = get_test_samples_dir()
    if test_samples_dir.exists():
        application.mount(
            "/static/test_samples",
            StaticFiles(directory=str(test_samples_dir)),
            name="static_test_samples",
        )

    @application.get("/api/health", response_model=HealthOut, tags=["System"])
    def health_check(
        db: Session = Depends(get_db),
        inference_svc: EfficientADOnnxService = Depends(get_onnx_service),
        bc_client: InspectionBlockchainClient = Depends(get_blockchain_client),
    ) -> HealthOut:
        db_connected = False
        db_error = None
        dialect_name = database.engine.dialect.name
        product_count = 0
        try:
            db.execute(text("SELECT 1"))
            product_count = int(db.scalar(select(func.count()).select_from(Product)) or 0)
            db_connected = True
        except Exception as exc:
            db_error = str(exc)

        bc_status = bc_client.health_status()
        return HealthOut(
            status="ok" if db_connected else "degraded",
            api="healthy",
            database={
                "connected": db_connected,
                "dialect": dialect_name,
                "seeded_products": product_count,
                "error": db_error,
            },
            onnx_models={
                "available_subsets": inference_svc.available_subsets(),
                "loaded_subsets": inference_svc.loaded_subsets(),
                "provider": "CPUExecutionProvider",
            },
            blockchain=bc_status,
        )

    @application.get("/api/products", response_model=list[ProductOut], tags=["Products"])
    def list_products(db: Session = Depends(get_db)) -> list[Product]:
        return list(db.scalars(select(Product).order_by(Product.product_id)).all())

    @application.post(
        "/api/products",
        response_model=ProductOut,
        status_code=status.HTTP_201_CREATED,
        tags=["Products"],
    )
    def create_product(
        payload: ProductCreate,
        db: Session = Depends(get_db),
        inference_svc: EfficientADOnnxService = Depends(get_onnx_service),
    ) -> Product:
        if db.get(Product, payload.product_id) is not None:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail=f"Product '{payload.product_id}' already exists",
            )

        defaults = inference_svc.get_thresholds(payload.pcb_subset)
        product = Product(
            product_id=payload.product_id.strip(),
            name=payload.name.strip(),
            pcb_subset=payload.pcb_subset,
            active_model_version=payload.active_model_version
            or f"efficientad-{payload.pcb_subset}-v1",
            policy_version=payload.policy_version,
            t_low=float(defaults["t_low"] if payload.t_low is None else payload.t_low),
            t_high=float(defaults["t_high"] if payload.t_high is None else payload.t_high),
            t_opt=float(defaults["t_opt"] if payload.t_opt is None else payload.t_opt),
            t_pix=float(defaults["t_pix"] if payload.t_pix is None else payload.t_pix),
            status=payload.status.strip().upper(),
        )
        if product.t_low > product.t_high:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
                detail="t_low must be <= t_high",
            )

        db.add(product)
        db.commit()
        db.refresh(product)
        return product

    @application.get("/api/shipments", response_model=list[ShipmentOut], tags=["Shipments"])
    def list_shipments(db: Session = Depends(get_db)) -> list[ShipmentOut]:
        shipments = list(db.scalars(select(Shipment).order_by(Shipment.received_at.desc())).all())
        counts = dict(
            db.execute(
                select(Inspection.shipment_id, func.count(Inspection.inspection_id)).group_by(
                    Inspection.shipment_id
                )
            ).all()
        )
        return [
            ShipmentOut(
                shipment_id=s.shipment_id,
                supplier_name=s.supplier_name,
                received_at=s.received_at,
                notes=s.notes,
                inspection_count=int(counts.get(s.shipment_id, 0)),
            )
            for s in shipments
        ]

    @application.post(
        "/api/shipments",
        response_model=ShipmentOut,
        status_code=status.HTTP_201_CREATED,
        tags=["Shipments"],
    )
    def create_shipment(payload: ShipmentCreate, db: Session = Depends(get_db)) -> ShipmentOut:
        shipment_id = (payload.shipment_id or f"SHIP-{uuid4().hex[:8].upper()}").strip()
        if db.get(Shipment, shipment_id) is not None:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail=f"Shipment '{shipment_id}' already exists",
            )

        kwargs: dict[str, Any] = {
            "shipment_id": shipment_id,
            "supplier_name": payload.supplier_name.strip(),
            "notes": payload.notes.strip(),
        }
        if payload.received_at is not None:
            kwargs["received_at"] = payload.received_at

        shipment = Shipment(**kwargs)
        db.add(shipment)
        db.commit()
        db.refresh(shipment)
        return ShipmentOut(
            shipment_id=shipment.shipment_id,
            supplier_name=shipment.supplier_name,
            received_at=shipment.received_at,
            notes=shipment.notes,
            inspection_count=0,
        )

    @application.post(
        "/api/inspections",
        response_model=InspectionOut,
        status_code=status.HTTP_201_CREATED,
        tags=["Inspections"],
    )
    async def create_inspection(
        shipment_id: str = Form(...),
        product_id: str = Form(...),
        file: UploadFile | None = File(default=None),
        image: UploadFile | None = File(default=None),
        db: Session = Depends(get_db),
        inference_svc: EfficientADOnnxService = Depends(get_onnx_service),
        bc_client: InspectionBlockchainClient = Depends(get_blockchain_client),
    ) -> InspectionOut:
        upload = file or image
        if upload is None:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
                detail="An image file upload ('file' or 'image') is required",
            )

        shipment = db.get(Shipment, shipment_id.strip())
        if shipment is None:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail=f"Shipment '{shipment_id}' not found",
            )

        product = db.get(Product, product_id.strip())
        if product is None:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail=f"Product '{product_id}' not found",
            )

        raw_image_bytes = await upload.read()
        try:
            inference_svc.preprocess_image(raw_image_bytes)
        except ValueError as exc:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=str(exc),
            ) from exc

        inspection_id = f"INSP-{uuid4().hex[:12].upper()}"
        ext = Path(upload.filename or "board.png").suffix.lower()
        if ext not in ALLOWED_IMAGE_EXTENSIONS:
            ext = ".png"

        runtime_uploads = get_uploads_dir()
        image_abs_path = runtime_uploads / "images" / f"{inspection_id}{ext}"
        image_abs_path.write_bytes(raw_image_bytes)

        try:
            inf_result = inference_svc.run_inference(
                raw_image_bytes=raw_image_bytes,
                pcb_subset=product.pcb_subset,
                inspection_id=inspection_id,
                t_low=product.t_low,
                t_high=product.t_high,
                t_pix=product.t_pix,
                heatmaps_dir=runtime_uploads / "heatmaps",
            )
        except Exception:
            image_abs_path.unlink(missing_ok=True)
            raise

        metadata = build_evidence_metadata(
            inspection_id=inspection_id,
            shipment_id=shipment.shipment_id,
            product_id=product.product_id,
            pcb_subset=product.pcb_subset,
            model_version=product.active_model_version,
            policy_version=product.policy_version,
            anomaly_score=inf_result.anomaly_score,
            ai_recommendation=inf_result.ai_recommendation,
        )
        hash_components = compute_evidence_hash_components(raw_image_bytes, metadata)
        evidence_hash = hash_components["evidence_hash"]

        initial_status = (
            "AUTO_ACCEPTED"
            if inf_result.ai_recommendation == RECOMMENDATION_ACCEPT
            else "PENDING_REVIEW"
        )

        insp = Inspection(
            inspection_id=inspection_id,
            shipment_id=shipment.shipment_id,
            product_id=product.product_id,
            pcb_subset=product.pcb_subset,
            model_version=product.active_model_version,
            policy_version=product.policy_version,
            image_path=_to_relative_storage_path(image_abs_path),
            heatmap_path=_to_relative_storage_path(inf_result.heatmap_path),
            anomaly_score=inf_result.anomaly_score,
            inference_ms=inf_result.inference_ms,
            ai_recommendation=inf_result.ai_recommendation,
            evidence_hash=evidence_hash,
            status=initial_status,
        )
        db.add(insp)
        db.flush()

        # Stage 1 on-chain provenance immediately after CNN inference
        bc_res = bc_client.register_inspection(
            inspection_id=inspection_id,
            shipment_id=shipment.shipment_id,
            product_id=product.product_id,
            model_version=product.active_model_version,
            policy_version=product.policy_version,
            ai_recommendation=inf_result.ai_recommendation,
            evidence_hash=evidence_hash,
        )
        db.add(
            BlockchainRecord(
                record_id=f"BC-{uuid4().hex[:12].upper()}",
                inspection_id=inspection_id,
                stage="INFERENCE",
                tx_hash=bc_res.tx_hash,
                block_number=bc_res.block_number,
                status=bc_res.status,
                contract_address=bc_res.contract_address,
                error_message=bc_res.error_message,
            )
        )
        db.commit()
        db.expire_all()

        loaded = _load_inspection_or_404(db, inspection_id)
        return _serialize_inspection(loaded)

    @application.get("/api/inspections", response_model=list[InspectionOut], tags=["Inspections"])
    def list_inspections(
        shipment_id: str | None = Query(default=None),
        product_id: str | None = Query(default=None),
        status_filter: str | None = Query(default=None, alias="status"),
        ai_recommendation: str | None = Query(default=None),
        db: Session = Depends(get_db),
    ) -> list[InspectionOut]:
        stmt = (
            select(Inspection)
            .options(
                selectinload(Inspection.product),
                selectinload(Inspection.human_decision),
                selectinload(Inspection.blockchain_records),
            )
            .order_by(Inspection.created_at.desc())
        )
        if shipment_id:
            stmt = stmt.where(Inspection.shipment_id == shipment_id)
        if product_id:
            stmt = stmt.where(Inspection.product_id == product_id)
        if status_filter:
            stmt = stmt.where(Inspection.status == status_filter)
        if ai_recommendation:
            stmt = stmt.where(Inspection.ai_recommendation == ai_recommendation)

        rows = db.scalars(stmt).all()
        return [_serialize_inspection(r) for r in rows]

    @application.get(
        "/api/inspections/{inspection_id}",
        response_model=InspectionOut,
        tags=["Inspections"],
    )
    def get_inspection(inspection_id: str, db: Session = Depends(get_db)) -> InspectionOut:
        insp = _load_inspection_or_404(db, inspection_id)
        return _serialize_inspection(insp)

    @application.post(
        "/api/inspections/{inspection_id}/decision",
        response_model=InspectionOut,
        tags=["Inspections"],
    )
    def record_human_decision(
        inspection_id: str,
        payload: HumanDecisionCreate,
        db: Session = Depends(get_db),
        bc_client: InspectionBlockchainClient = Depends(get_blockchain_client),
    ) -> InspectionOut:
        insp = _load_inspection_or_404(db, inspection_id)
        if insp.human_decision is not None:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail=f"Human decision already recorded for '{inspection_id}'",
            )

        decision_hash = compute_decision_hash(
            inspection_id=insp.inspection_id,
            final_decision=payload.final_decision,
            inspector_id=payload.inspector_id,
            comments=payload.comments,
            evidence_hash=insp.evidence_hash,
        )

        decision_row = HumanDecision(
            decision_id=f"DEC-{uuid4().hex[:12].upper()}",
            inspection_id=insp.inspection_id,
            inspector_id=payload.inspector_id,
            final_decision=payload.final_decision,
            comment=payload.comments,
            decision_hash=decision_hash,
        )
        db.add(decision_row)

        status_map = {"ACCEPT": "ACCEPTED", "REJECT": "REJECTED", "HOLD": "HOLD"}
        insp.status = status_map[payload.final_decision]

        bc_res = bc_client.record_final_decision(
            inspection_id=insp.inspection_id,
            final_decision=payload.final_decision,
            inspector_id=payload.inspector_id,
            decision_hash=decision_hash,
        )
        db.add(
            BlockchainRecord(
                record_id=f"BC-{uuid4().hex[:12].upper()}",
                inspection_id=insp.inspection_id,
                stage="DECISION",
                tx_hash=bc_res.tx_hash,
                block_number=bc_res.block_number,
                status=bc_res.status,
                contract_address=bc_res.contract_address,
                error_message=bc_res.error_message,
            )
        )
        db.commit()
        db.expire_all()

        updated = _load_inspection_or_404(db, inspection_id)
        return _serialize_inspection(updated)

    @application.get(
        "/api/inspections/{inspection_id}/verify",
        response_model=VerifyInspectionOut,
        tags=["Provenance"],
    )
    def verify_inspection_provenance(
        inspection_id: str,
        db: Session = Depends(get_db),
        bc_client: InspectionBlockchainClient = Depends(get_blockchain_client),
    ) -> VerifyInspectionOut:
        insp = _load_inspection_or_404(db, inspection_id)
        img_file = _resolve_stored_path(insp.image_path)

        if not img_file.exists():
            bc_check = bc_client.verify_evidence_hash(inspection_id, insp.evidence_hash)
            return VerifyInspectionOut(
                inspection_id=inspection_id,
                verdict="TAMPERED",
                verified=False,
                verification_scope="missing_image_file",
                stored_evidence_hash=insp.evidence_hash,
                recomputed_evidence_hash="0x" + ("0" * 64),
                recomputed_image_hash="0x" + ("0" * 64),
                recomputed_metadata_hash="0x" + ("0" * 64),
                db_hash_matches=False,
                on_chain_verified=False if bc_check["blockchain_connected"] else None,
                blockchain_connected=bool(bc_check["blockchain_connected"]),
                contract_address=bc_check["contract_address"],
                on_chain_record=bc_check["on_chain_record"],
                details=f"Stored image file is missing on disk: {insp.image_path}",
            )

        raw_image_bytes = img_file.read_bytes()
        metadata = build_evidence_metadata(
            inspection_id=insp.inspection_id,
            shipment_id=insp.shipment_id,
            product_id=insp.product_id,
            pcb_subset=insp.pcb_subset,
            model_version=insp.model_version,
            policy_version=insp.policy_version,
            anomaly_score=insp.anomaly_score,
            ai_recommendation=insp.ai_recommendation,
        )
        recomputed = compute_evidence_hash_components(raw_image_bytes, metadata)
        recomputed_hash = recomputed["evidence_hash"]
        db_hash_matches = recomputed_hash == insp.evidence_hash

        bc_check = bc_client.verify_evidence_hash(inspection_id, recomputed_hash)
        bc_connected = bool(bc_check["blockchain_connected"])
        on_chain_record = bc_check["on_chain_record"]
        on_chain_verified = bc_check["on_chain_verified"]

        has_confirmed_chain_registration = any(
            r.stage == "INFERENCE" and r.status == "CONFIRMED" for r in insp.blockchain_records
        )

        if bc_connected and (on_chain_record is not None or has_confirmed_chain_registration):
            verified = bool(on_chain_verified) and db_hash_matches
            scope = "on_chain_and_off_chain"
            if verified:
                details = (
                    "Recomputed canonical SHA-256 hash matches both the stored DB record "
                    "and the immutable on-chain InspectionProvenance hash."
                )
            elif not on_chain_verified and db_hash_matches:
                details = (
                    "TAMPER DETECTED: Off-chain image/DB evidence hash differs from the "
                    "immutable hash anchored on-chain."
                )
            else:
                details = (
                    "TAMPER DETECTED: Recomputed SHA-256 hash does not match stored evidence "
                    "and/or on-chain provenance hash."
                )
        else:
            verified = db_hash_matches
            scope = "off_chain_only"
            if verified:
                details = (
                    "Recomputed canonical SHA-256 hash matches stored DB evidence_hash "
                    "(blockchain node offline or record not anchored on-chain)."
                )
            else:
                details = (
                    "TAMPER DETECTED: Stored PCB image bytes or inspection metadata were "
                    "modified after initial registration."
                )

        return VerifyInspectionOut(
            inspection_id=inspection_id,
            verdict="VERIFIED" if verified else "TAMPERED",
            verified=verified,
            verification_scope=scope,
            stored_evidence_hash=insp.evidence_hash,
            recomputed_evidence_hash=recomputed_hash,
            recomputed_image_hash=recomputed["image_hash"],
            recomputed_metadata_hash=recomputed["metadata_hash"],
            db_hash_matches=db_hash_matches,
            on_chain_verified=on_chain_verified,
            blockchain_connected=bc_connected,
            contract_address=bc_check["contract_address"],
            on_chain_record=on_chain_record,
            details=details,
        )

    @application.get("/api/test-samples", response_model=list[TestSampleOut], tags=["Test Samples"])
    def list_test_samples() -> list[TestSampleOut]:
        """List held-out unseen VisA test PCB images stored in data/test_samples/{pcb1..pcb4}/."""
        samples_dir = get_test_samples_dir()
        if not samples_dir.exists():
            return []

        samples: list[TestSampleOut] = []
        for subset in ("pcb1", "pcb2", "pcb3", "pcb4"):
            subset_dir = samples_dir / subset
            if not subset_dir.is_dir():
                continue
            product_id = SUBSET_TO_PRODUCT_ID[subset]
            image_files = [
                p
                for p in subset_dir.iterdir()
                if p.is_file() and not p.name.startswith(".") and p.suffix.lower() in ALLOWED_IMAGE_EXTENSIONS
            ]
            image_files.sort(
                key=lambda p: (0 if p.stem.lower().startswith("normal") else 1, p.name.lower())
            )
            for img_path in image_files:
                label = "Normal" if img_path.stem.lower().startswith("normal") else "Anomalous"
                samples.append(
                    TestSampleOut(
                        product_id=product_id,
                        subset=subset,
                        label=label,
                        filename=img_path.name,
                        preview_url=f"/static/test_samples/{subset}/{img_path.name}",
                    )
                )
        return samples

    @application.post(
        "/api/inspections/{inspection_id}/simulate-tamper",
        response_model=TamperTestOut,
        tags=["Provenance"],
    )
    def simulate_inspection_tamper(
        inspection_id: str, db: Session = Depends(get_db)
    ) -> TamperTestOut:
        """
        Safely back up the original image to a sibling `.orig.bak` file (once)
        and flip a single byte so `/verify` catches a live cryptographic hash mismatch.
        """
        insp = _load_inspection_or_404(db, inspection_id)
        img_file = _resolve_stored_path(insp.image_path)
        if not img_file.exists():
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail=f"Stored image file not found on disk: {insp.image_path}",
            )

        bak_file = img_file.with_name(f"{img_file.name}.orig.bak")
        if not bak_file.exists():
            orig_bytes = img_file.read_bytes()
            bak_file.write_bytes(orig_bytes)
        else:
            orig_bytes = bak_file.read_bytes()

        if not orig_bytes:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Stored image file is empty; cannot simulate tamper",
            )

        tampered = bytearray(orig_bytes)
        tampered[-1] ^= 0x01
        img_file.write_bytes(bytes(tampered))

        return TamperTestOut(
            inspection_id=inspection_id,
            tamper_active=True,
            backup_exists=True,
            message="Backed up original image to .orig.bak and flipped 1 byte for evidence integrity verification.",
        )

    @application.post(
        "/api/inspections/{inspection_id}/restore-evidence",
        response_model=TamperTestOut,
        tags=["Provenance"],
    )
    def restore_inspection_evidence(
        inspection_id: str, db: Session = Depends(get_db)
    ) -> TamperTestOut:
        """Restore the exact original image bytes from `.orig.bak` so `/verify` returns VERIFIED."""
        insp = _load_inspection_or_404(db, inspection_id)
        img_file = _resolve_stored_path(insp.image_path)
        bak_file = img_file.with_name(f"{img_file.name}.orig.bak")

        if not bak_file.exists():
            if not img_file.exists():
                raise HTTPException(
                    status_code=status.HTTP_404_NOT_FOUND,
                    detail=f"Neither stored image nor .orig.bak backup exists for '{inspection_id}'",
                )
            return TamperTestOut(
                inspection_id=inspection_id,
                tamper_active=False,
                backup_exists=False,
                message="No .orig.bak backup present; evidence file is already unmodified.",
            )

        orig_bytes = bak_file.read_bytes()
        img_file.write_bytes(orig_bytes)
        bak_file.unlink(missing_ok=True)

        return TamperTestOut(
            inspection_id=inspection_id,
            tamper_active=False,
            backup_exists=False,
            message="Restored exact original evidence bytes from .orig.bak.",
        )

    @application.get("/api/analytics/evaluation", tags=["Analytics"])
    def get_evaluation_analytics(db: Session = Depends(get_db)) -> dict[str, Any]:
        complete_summary_path = EVAL_DIR / "complete_evaluation_summary.json"
        thresholds_path = EVAL_DIR / "calibrated_thresholds.json"
        audit_path = EVAL_DIR / "visa_pcb_audit_summary.json"

        complete_summary = (
            _sanitize_json_numbers(
                json.loads(complete_summary_path.read_text(encoding="utf-8"))
            )
            if complete_summary_path.exists()
            else None
        )

        thresholds_data = (
            complete_summary.get("calibrated_thresholds", {})
            if complete_summary and complete_summary.get("calibrated_thresholds")
            else (
                _sanitize_json_numbers(json.loads(thresholds_path.read_text(encoding="utf-8")))
                if thresholds_path.exists()
                else {}
            )
        )
        audit_data = (
            complete_summary.get("dataset_audit", [])
            if complete_summary and complete_summary.get("dataset_audit")
            else (
                _sanitize_json_numbers(json.loads(audit_path.read_text(encoding="utf-8")))
                if audit_path.exists()
                else []
            )
        )

        if complete_summary and complete_summary.get("model_comparison"):
            model_comparison = complete_summary["model_comparison"]
        else:
            raw_comparison = _read_csv_records(EVAL_DIR / "model_comparison_metrics.csv")
            model_comparison = enrich_model_comparison_rows(raw_comparison) if raw_comparison else []

        macro_summary = (
            complete_summary.get("macro_summary", {})
            if complete_summary and complete_summary.get("macro_summary")
            else {
                row["model"]: row
                for row in model_comparison
                if row.get("subset") == "overall_macro"
            }
        )

        risk_coverage = (
            complete_summary.get("risk_coverage", [])
            if complete_summary and complete_summary.get("risk_coverage")
            else _read_csv_records(EVAL_DIR / "risk_coverage_results.csv")
        )
        risk_coverage_summary = (
            complete_summary.get("risk_coverage_summary", [])
            if complete_summary
            else []
        )
        training_losses = _read_csv_records(EVAL_DIR / "efficientad_training_losses.csv")
        training_loss_summary = (
            complete_summary.get("training_loss_summary", [])
            if complete_summary
            else []
        )
        dataset_splits = (
            complete_summary.get("dataset_splits", [])
            if complete_summary
            else []
        )

        registered_models = [
            {
                "model_version": mv.model_version,
                "architecture": mv.architecture,
                "pcb_subset": mv.pcb_subset,
                "checkpoint_path": mv.checkpoint_path,
                "metrics": _sanitize_json_numbers(mv.metrics_json),
            }
            for mv in db.scalars(
                select(models.ModelVersion).order_by(models.ModelVersion.model_version)
            ).all()
        ]

        return _sanitize_json_numbers(
            {
                "model_comparison": model_comparison,
                "macro_summary": macro_summary,
                "calibrated_thresholds": thresholds_data,
                "risk_coverage": risk_coverage,
                "risk_coverage_summary": risk_coverage_summary,
                "training_losses": training_losses,
                "training_loss_summary": training_loss_summary,
                "dataset_splits": dataset_splits,
                "dataset_audit": audit_data,
                "registered_model_versions": registered_models,
            }
        )

    @application.get("/api/analytics/figures", tags=["Analytics"])
    def list_analytics_figures() -> dict[str, Any]:
        """List available Phase 2 PNG figure filenames and static URLs."""
        if not FIGURES_DIR.exists():
            return {"base_url": "/static/figures", "count": 0, "filenames": [], "figures": []}

        png_files = sorted(
            p.name for p in FIGURES_DIR.iterdir() if p.is_file() and p.suffix.lower() == ".png"
        )
        figures = []
        for name in png_files:
            stem = name[:-4]
            if "qualitative_heatmaps" in stem:
                category = "heatmaps"
            elif "mask_audit" in stem or "overview" in stem:
                category = "dataset"
            else:
                category = "evaluation"
            figures.append(
                {
                    "filename": name,
                    "url": f"/static/figures/{name}",
                    "title": stem.replace("_", " ").title(),
                    "category": category,
                }
            )
        return {
            "base_url": "/static/figures",
            "count": len(png_files),
            "filenames": png_files,
            "figures": figures,
        }

    return application


app = create_app()
