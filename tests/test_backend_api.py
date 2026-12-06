"""Integration tests for FastAPI backend, 6-table DB seeding, ONNX inference, and provenance."""

from __future__ import annotations

import csv
import io
import json
from pathlib import Path

import numpy as np
import pytest
from fastapi.testclient import TestClient
from PIL import Image
from sqlalchemy import select

from src.backend import database
from src.backend.main import create_app
from src.backend.models import BlockchainRecord, HumanDecision, Inspection, ModelVersion
from src.models.onnx_inference import (
    RECOMMENDATION_ACCEPT,
    RECOMMENDATION_HUMAN,
    RECOMMENDATION_REJECT,
    classify_triage_zone,
)

PROJECT_ROOT = Path(__file__).resolve().parents[1]
THRESHOLDS_PATH = PROJECT_ROOT / "artifacts" / "evaluation" / "calibrated_thresholds.json"
METRICS_CSV_PATH = PROJECT_ROOT / "artifacts" / "evaluation" / "model_comparison_metrics.csv"


def _make_test_pcb_png_bytes(seed: int = 42, size: tuple[int, int] = (320, 240)) -> bytes:
    """Create a deterministic synthetic PCB-like RGB PNG image in memory."""
    rng = np.random.default_rng(seed)
    arr = np.zeros((size[1], size[0], 3), dtype=np.uint8)
    arr[:, :] = [24, 92, 52]  # PCB solder-mask green base
    # Add copper traces & solder pads
    arr[40:55, 30:280] = [205, 175, 95]
    arr[110:155, 90:180] = [35, 35, 42]
    arr[175:195, 50:250] = [190, 195, 200]
    noise = rng.integers(-8, 9, size=arr.shape, dtype=np.int16)
    arr = np.clip(arr.astype(np.int16) + noise, 0, 255).astype(np.uint8)

    buf = io.BytesIO()
    Image.fromarray(arr, mode="RGB").save(buf, format="PNG")
    return buf.getvalue()


@pytest.fixture()
def api_context(tmp_path: Path, monkeypatch: pytest.MonkeyPatch):
    """Provide an isolated TestClient backed by a fresh SQLite DB and temp uploads dir."""
    db_path = tmp_path / "test_inspection.db"
    uploads_dir = tmp_path / "uploads"
    missing_deployment = tmp_path / "nonexistent_deployment.json"

    monkeypatch.setenv("DATABASE_URL", f"sqlite:///{db_path}")
    monkeypatch.setenv("INSPECTION_UPLOADS_DIR", str(uploads_dir))
    monkeypatch.setenv("BLOCKCHAIN_DEPLOYMENT_PATH", str(missing_deployment))

    database.configure_database(f"sqlite:///{db_path}")

    # Rebind module-level blockchain client inside main/client for offline graceful test
    from src.blockchain.client import InspectionBlockchainClient
    import src.backend.main as main_mod

    offline_client = InspectionBlockchainClient(
        deployment_path=missing_deployment,
        rpc_url="http://127.0.0.1:59999",
        request_timeout=0.5,
    )
    monkeypatch.setattr(main_mod, "blockchain_client", offline_client)

    app = create_app()
    with TestClient(app) as client:
        yield {
            "client": client,
            "db_path": db_path,
            "uploads_dir": uploads_dir,
            "app": app,
        }

    database.engine.dispose()


def test_seeding_products_and_model_versions(api_context) -> None:
    client: TestClient = api_context["client"]

    resp = client.get("/api/products")
    assert resp.status_code == 200
    products = resp.json()
    assert len(products) == 4

    expected_thresholds = json.loads(THRESHOLDS_PATH.read_text(encoding="utf-8"))["efficientad"]
    by_id = {p["product_id"]: p for p in products}
    assert set(by_id.keys()) == {"PCB-001", "PCB-002", "PCB-003", "PCB-004"}

    for idx, subset in enumerate(["pcb1", "pcb2", "pcb3", "pcb4"], start=1):
        pid = f"PCB-00{idx}"
        prod = by_id[pid]
        assert prod["pcb_subset"] == subset
        assert prod["active_model_version"] == f"efficientad-{subset}-v1"
        assert prod["t_low"] == pytest.approx(expected_thresholds[subset]["t_low"])
        assert prod["t_high"] == pytest.approx(expected_thresholds[subset]["t_high"])
        assert prod["t_opt"] == pytest.approx(expected_thresholds[subset]["t_opt"])
        assert prod["t_pix"] == pytest.approx(expected_thresholds[subset]["t_pix"])

    # Verify model_versions table seeded for both EfficientAD and PatchCore from CSV
    with METRICS_CSV_PATH.open("r", encoding="utf-8", newline="") as handle:
        expected_rows = [
            r for r in csv.DictReader(handle) if r["subset"] in {"pcb1", "pcb2", "pcb3", "pcb4"}
        ]

    with database.SessionLocal() as db:
        mvs = list(db.scalars(select(ModelVersion)).all())
        assert len(mvs) == len(expected_rows) == 8
        architectures = {m.architecture for m in mvs}
        assert architectures == {"EfficientAD", "PatchCore"}
        for mv in mvs:
            assert "image_auroc" in mv.metrics_json
            assert "pixel_auroc" in mv.metrics_json


def test_create_product_and_shipment(api_context) -> None:
    client: TestClient = api_context["client"]

    # Create a custom product profile inheriting calibrated defaults for pcb2
    prod_resp = client.post(
        "/api/products",
        json={
            "product_id": "PCB-CUSTOM-01",
            "name": "Custom Controller Board",
            "pcb_subset": "pcb2",
        },
    )
    assert prod_resp.status_code == 201
    prod_data = prod_resp.json()
    assert prod_data["product_id"] == "PCB-CUSTOM-01"
    assert prod_data["pcb_subset"] == "pcb2"

    # Duplicate product rejected
    dup_resp = client.post(
        "/api/products",
        json={
            "product_id": "PCB-CUSTOM-01",
            "name": "Duplicate",
            "pcb_subset": "pcb2",
        },
    )
    assert dup_resp.status_code == 409

    # Create shipment
    ship_resp = client.post(
        "/api/shipments",
        json={
            "shipment_id": "SHIP-TEST-001",
            "supplier_name": "Precision Circuits Co.",
            "notes": "Lot A receiving batch",
        },
    )
    assert ship_resp.status_code == 201
    ship_data = ship_resp.json()
    assert ship_data["shipment_id"] == "SHIP-TEST-001"
    assert ship_data["supplier_name"] == "Precision Circuits Co."

    list_resp = client.get("/api/shipments")
    assert list_resp.status_code == 200
    assert any(s["shipment_id"] == "SHIP-TEST-001" for s in list_resp.json())


def test_three_zone_triage_logic() -> None:
    t_low, t_high = 0.458798, 0.544834
    assert classify_triage_zone(0.4100, t_low, t_high) == RECOMMENDATION_ACCEPT
    assert classify_triage_zone(t_low, t_low, t_high) == RECOMMENDATION_HUMAN
    assert classify_triage_zone(0.5000, t_low, t_high) == RECOMMENDATION_HUMAN
    assert classify_triage_zone(t_high, t_low, t_high) == RECOMMENDATION_HUMAN
    assert classify_triage_zone(0.6200, t_low, t_high) == RECOMMENDATION_REJECT


def test_real_onnx_inference_decision_and_tamper_verification(api_context) -> None:
    client: TestClient = api_context["client"]
    uploads_dir: Path = api_context["uploads_dir"]

    # 1. Check health reports all 4 ONNX subsets available
    health_resp = client.get("/api/health")
    assert health_resp.status_code == 200
    health = health_resp.json()
    assert health["status"] == "ok"
    assert health["database"]["connected"] is True
    assert set(health["onnx_models"]["available_subsets"]) == {"pcb1", "pcb2", "pcb3", "pcb4"}

    # 2. Register a shipment
    ship_resp = client.post(
        "/api/shipments",
        json={"shipment_id": "SHIP-ONNX-01", "supplier_name": "Acme PCB Ltd."},
    )
    assert ship_resp.status_code == 201

    # 3. Upload a PCB image for real EfficientAD ONNX inference on PCB-001
    png_bytes = _make_test_pcb_png_bytes(seed=7)
    insp_resp = client.post(
        "/api/inspections",
        data={"shipment_id": "SHIP-ONNX-01", "product_id": "PCB-001"},
        files={"file": ("test_board.png", png_bytes, "image/png")},
    )
    assert insp_resp.status_code == 201
    insp = insp_resp.json()
    inspection_id = insp["inspection_id"]

    assert insp["shipment_id"] == "SHIP-ONNX-01"
    assert insp["product_id"] == "PCB-001"
    assert insp["pcb_subset"] == "pcb1"
    assert isinstance(insp["anomaly_score"], float)
    assert 0.0 <= insp["anomaly_score"] <= 1.5
    assert insp["inference_ms"] > 0.0
    assert insp["ai_recommendation"] in {
        RECOMMENDATION_ACCEPT,
        RECOMMENDATION_HUMAN,
        RECOMMENDATION_REJECT,
    }
    assert insp["evidence_hash"].startswith("0x")
    assert len(insp["evidence_hash"]) == 66
    assert insp["blockchain_status"] == "OFFLINE_SKIPPED"

    # Heatmap and uploaded image are saved and served statically
    heatmap_file = uploads_dir / "heatmaps" / Path(insp["heatmap_path"]).name
    image_file = uploads_dir / "images" / Path(insp["image_path"]).name
    assert heatmap_file.exists()
    assert image_file.exists()
    with Image.open(heatmap_file) as hm:
        assert hm.size == (256, 256)

    static_hm = client.get(insp["heatmap_url"])
    assert static_hm.status_code == 200
    assert static_hm.headers["content-type"] == "image/png"

    # Verify ONNX session got cached in /api/health
    health_after = client.get("/api/health").json()
    assert "pcb1" in health_after["onnx_models"]["loaded_subsets"]

    # 4. Verify triage zone transitions via custom product threshold bands
    for suffix, t_low, t_high, expected_rec in [
        ("FORCE_ACCEPT", 2.0, 3.0, RECOMMENDATION_ACCEPT),
        ("FORCE_HUMAN", 0.0, 2.0, RECOMMENDATION_HUMAN),
        ("FORCE_REJECT", 0.0, 0.0001, RECOMMENDATION_REJECT),
    ]:
        p_resp = client.post(
            "/api/products",
            json={
                "product_id": f"PCB-{suffix}",
                "name": f"Threshold Test {suffix}",
                "pcb_subset": "pcb1",
                "t_low": t_low,
                "t_high": t_high,
            },
        )
        assert p_resp.status_code == 201
        tri_resp = client.post(
            "/api/inspections",
            data={"shipment_id": "SHIP-ONNX-01", "product_id": f"PCB-{suffix}"},
            files={"file": ("board.png", png_bytes, "image/png")},
        )
        assert tri_resp.status_code == 201
        assert tri_resp.json()["ai_recommendation"] == expected_rec

    # 5. Record human decision on the primary inspection
    dec_resp = client.post(
        f"/api/inspections/{inspection_id}/decision",
        json={
            "final_decision": "REJECT",
            "inspector_id": "inspector-01",
            "comments": "Confirmed surface anomaly via heatmap overlay.",
        },
    )
    assert dec_resp.status_code == 200
    dec_data = dec_resp.json()
    assert dec_data["status"] == "REJECTED"
    assert dec_data["human_decision"]["final_decision"] == "REJECT"
    assert dec_data["human_decision"]["inspector_id"] == "inspector-01"
    assert dec_data["human_decision"]["decision_hash"].startswith("0x")
    assert len(dec_data["human_decision"]["decision_hash"]) == 66

    # Duplicate decision rejected
    dup_dec = client.post(
        f"/api/inspections/{inspection_id}/decision",
        json={"final_decision": "ACCEPT", "inspector_id": "inspector-02"},
    )
    assert dup_dec.status_code == 409

    # Verify DB rows exist across inspections, human_decisions, blockchain_records
    with database.SessionLocal() as db:
        assert db.get(Inspection, inspection_id) is not None
        dec_row = db.scalar(
            select(HumanDecision).where(HumanDecision.inspection_id == inspection_id)
        )
        assert dec_row is not None
        bc_rows = list(
            db.scalars(
                select(BlockchainRecord).where(BlockchainRecord.inspection_id == inspection_id)
            ).all()
        )
        assert {r.stage for r in bc_rows} == {"INFERENCE", "DECISION"}

    # 6. Verify untampered provenance -> VERIFIED
    verify_ok = client.get(f"/api/inspections/{inspection_id}/verify")
    assert verify_ok.status_code == 200
    v_ok = verify_ok.json()
    assert v_ok["verdict"] == "VERIFIED"
    assert v_ok["verified"] is True
    assert v_ok["db_hash_matches"] is True
    assert v_ok["stored_evidence_hash"] == v_ok["recomputed_evidence_hash"]

    # 7. Simulate tampering A: corrupt stored PCB image file on disk -> TAMPERED
    original_bytes = image_file.read_bytes()
    image_file.write_bytes(original_bytes + b"tamper")
    verify_tampered_img = client.get(f"/api/inspections/{inspection_id}/verify")
    assert verify_tampered_img.status_code == 200
    v_bad_img = verify_tampered_img.json()
    assert v_bad_img["verdict"] == "TAMPERED"
    assert v_bad_img["verified"] is False
    assert v_bad_img["db_hash_matches"] is False

    # Restore original image and simulate tampering B: alter anomaly_score in DB -> TAMPERED
    image_file.write_bytes(original_bytes)
    with database.SessionLocal() as db:
        row = db.get(Inspection, inspection_id)
        assert row is not None
        row.anomaly_score = 0.012345
        db.commit()

    verify_tampered_db = client.get(f"/api/inspections/{inspection_id}/verify")
    assert verify_tampered_db.status_code == 200
    v_bad_db = verify_tampered_db.json()
    assert v_bad_db["verdict"] == "TAMPERED"
    assert v_bad_db["verified"] is False
    assert v_bad_db["db_hash_matches"] is False


def test_all_four_pcb_onnx_profiles(api_context) -> None:
    """Verify real EfficientAD ONNX inference works across all 4 PCB profiles (pcb1-pcb4)."""
    client: TestClient = api_context["client"]
    ship_resp = client.post(
        "/api/shipments",
        json={"shipment_id": "SHIP-ALL-4", "supplier_name": "Multi-Line Supplier"},
    )
    assert ship_resp.status_code == 201

    png_bytes = _make_test_pcb_png_bytes(seed=19)
    for idx, subset in enumerate(["pcb1", "pcb2", "pcb3", "pcb4"], start=1):
        product_id = f"PCB-00{idx}"
        resp = client.post(
            "/api/inspections",
            data={"shipment_id": "SHIP-ALL-4", "product_id": product_id},
            files={"image": (f"{subset}.png", png_bytes, "image/png")},
        )
        assert resp.status_code == 201
        data = resp.json()
        assert data["pcb_subset"] == subset
        assert data["inference_ms"] > 0.0
        assert (api_context["uploads_dir"] / "heatmaps" / Path(data["heatmap_path"]).name).exists()


def test_live_hardhat_on_chain_provenance_and_tamper_check(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    """End-to-end test against live Hardhat localhost node when running on 127.0.0.1:8545."""
    from src.blockchain.client import InspectionBlockchainClient, compute_canonical_evidence_hash, build_evidence_metadata
    import src.backend.main as main_mod

    live_client = InspectionBlockchainClient()
    health_bc = live_client.health_status()
    if not (health_bc["node_connected"] and health_bc["contract_deployed"]):
        pytest.skip("Local Hardhat node with deployed InspectionProvenance is not running")

    db_path = tmp_path / "live_bc_test.db"
    uploads_dir = tmp_path / "uploads_bc"
    monkeypatch.setenv("DATABASE_URL", f"sqlite:///{db_path}")
    monkeypatch.setenv("INSPECTION_UPLOADS_DIR", str(uploads_dir))
    database.configure_database(f"sqlite:///{db_path}")
    monkeypatch.setattr(main_mod, "blockchain_client", live_client)

    app = create_app()
    with TestClient(app) as client:
        assert client.get("/api/health").json()["blockchain"]["contract_deployed"] is True

        assert (
            client.post(
                "/api/shipments",
                json={"shipment_id": "SHIP-CHAIN-01", "supplier_name": "OnChain Electronics"},
            ).status_code
            == 201
        )

        png_bytes = _make_test_pcb_png_bytes(seed=99)
        insp = client.post(
            "/api/inspections",
            data={"shipment_id": "SHIP-CHAIN-01", "product_id": "PCB-002"},
            files={"file": ("board_pcb2.png", png_bytes, "image/png")},
        ).json()
        insp_id = insp["inspection_id"]
        assert insp["blockchain_status"] == "CONFIRMED"
        assert insp["blockchain_records"][0]["stage"] == "INFERENCE"
        assert insp["blockchain_records"][0]["tx_hash"].startswith("0x")
        assert insp["blockchain_records"][0]["block_number"] >= 1

        # Stage 2 human decision on-chain
        dec = client.post(
            f"/api/inspections/{insp_id}/decision",
            json={"final_decision": "ACCEPT", "inspector_id": "qa-lead-1", "comments": "Verified clean"},
        ).json()
        assert dec["status"] == "ACCEPTED"
        assert len(dec["blockchain_records"]) == 2
        assert dec["blockchain_records"][1]["stage"] == "DECISION"
        assert dec["blockchain_records"][1]["status"] == "CONFIRMED"

        # Untampered verification against smart contract
        v_ok = client.get(f"/api/inspections/{insp_id}/verify").json()
        assert v_ok["verdict"] == "VERIFIED"
        assert v_ok["verified"] is True
        assert v_ok["on_chain_verified"] is True
        assert v_ok["verification_scope"] == "on_chain_and_off_chain"
        assert v_ok["on_chain_record"]["finalized"] is True
        assert v_ok["on_chain_record"]["final_decision"] == "ACCEPT"

        # Sophisticated DB+Disk tamper attack: attacker alters BOTH image bytes AND DB evidence_hash
        img_file = uploads_dir / "images" / Path(insp["image_path"]).name
        tampered_bytes = png_bytes + b"\x00TAMPERED"
        img_file.write_bytes(tampered_bytes)
        with database.SessionLocal() as db:
            row = db.get(Inspection, insp_id)
            assert row is not None
            fake_meta = build_evidence_metadata(
                inspection_id=row.inspection_id,
                shipment_id=row.shipment_id,
                product_id=row.product_id,
                pcb_subset=row.pcb_subset,
                model_version=row.model_version,
                policy_version=row.policy_version,
                anomaly_score=row.anomaly_score,
                ai_recommendation=row.ai_recommendation,
            )
            row.evidence_hash = compute_canonical_evidence_hash(tampered_bytes, fake_meta)
            db.commit()

        v_tamper = client.get(f"/api/inspections/{insp_id}/verify").json()
        assert v_tamper["db_hash_matches"] is True
        assert v_tamper["on_chain_verified"] is False
        assert v_tamper["verdict"] == "TAMPERED"
        assert v_tamper["verified"] is False

    database.engine.dispose()


def test_analytics_evaluation_endpoint(api_context) -> None:
    client: TestClient = api_context["client"]
    resp = client.get("/api/analytics/evaluation")
    assert resp.status_code == 200
    assert "NaN" not in resp.text
    assert "Infinity" not in resp.text
    payload = json.loads(resp.text, parse_constant=lambda c: (_ for _ in ()).throw(ValueError(c)))

    assert len(payload["model_comparison"]) == 10
    for row in payload["model_comparison"]:
        for key in ("accuracy", "specificity", "balanced_accuracy", "mcc", "pixel_iou"):
            assert key in row and row[key] is not None
    assert set(payload["macro_summary"].keys()) == {"EfficientAD", "PatchCore"}
    assert payload["macro_summary"]["EfficientAD"]["accuracy"] == pytest.approx(0.8860, abs=1e-4)
    assert payload["macro_summary"]["EfficientAD"]["specificity"] == pytest.approx(0.8758, abs=1e-4)
    assert payload["macro_summary"]["EfficientAD"]["balanced_accuracy"] == pytest.approx(0.8861, abs=1e-4)
    assert payload["macro_summary"]["EfficientAD"]["mcc"] == pytest.approx(0.7730, abs=1e-4)

    assert set(payload["calibrated_thresholds"].keys()) == {"efficientad", "patchcore"}
    assert len(payload["risk_coverage"]) > 0
    assert len(payload["risk_coverage_summary"]) > 0
    assert len(payload["training_losses"]) == 80
    assert len(payload["training_loss_summary"]) == 4
    assert len(payload["registered_model_versions"]) == 8

    fig_resp = client.get("/api/analytics/figures")
    assert fig_resp.status_code == 200
    fig_payload = fig_resp.json()
    assert fig_payload["count"] >= 1
    assert "model_comparison_metrics.png" in fig_payload["filenames"]

    static_fig = client.get("/static/figures/model_comparison_metrics.png")
    assert static_fig.status_code == 200
    assert static_fig.headers["content-type"] == "image/png"


def test_input_validation_rejects_blank_fields_and_inverted_thresholds(api_context) -> None:
    client: TestClient = api_context["client"]

    blank_prod = client.post(
        "/api/products",
        json={"product_id": "   ", "name": "Valid Name", "pcb_subset": "pcb1"},
    )
    assert blank_prod.status_code == 422

    inverted = client.post(
        "/api/products",
        json={
            "product_id": "PCB-INV",
            "name": "Inverted Thresholds",
            "pcb_subset": "pcb1",
            "t_low": 0.6,
            "t_high": 0.4,
        },
    )
    assert inverted.status_code == 422

    blank_ship = client.post(
        "/api/shipments",
        json={"supplier_name": "   ", "notes": "Blank supplier"},
    )
    assert blank_ship.status_code == 422


def test_test_samples_endpoint_present_and_absent(
    api_context, tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    client: TestClient = api_context["client"]
    samples_dir = PROJECT_ROOT / "data" / "test_samples"

    resp = client.get("/api/test-samples")
    assert resp.status_code == 200
    samples = resp.json()

    if samples_dir.exists():
        expected_files = [
            p
            for p in samples_dir.rglob("*")
            if p.is_file() and not p.name.startswith(".") and p.suffix.lower() in {".png", ".jpg", ".jpeg", ".bmp", ".webp", ".tif", ".tiff"}
        ]
        assert len(samples) == len(expected_files)
        assert len(samples) >= 8
        assert {s["product_id"] for s in samples} == {"PCB-001", "PCB-002", "PCB-003", "PCB-004"}
        assert {s["subset"] for s in samples} == {"pcb1", "pcb2", "pcb3", "pcb4"}
        for s in samples:
            assert s["label"] in {"Normal", "Anomalous"}
            assert s["preview_url"].startswith("/static/test_samples/")
            img_resp = client.get(s["preview_url"])
            assert img_resp.status_code == 200
            assert len(img_resp.content) > 0

    # When data/test_samples/ is absent, return empty list cleanly
    monkeypatch.setenv("TEST_SAMPLES_DIR", str(tmp_path / "missing_test_samples"))
    empty_resp = client.get("/api/test-samples")
    assert empty_resp.status_code == 200
    assert empty_resp.json() == []


def test_simulate_tamper_and_restore_roundtrip(api_context) -> None:
    client: TestClient = api_context["client"]
    uploads_dir: Path = api_context["uploads_dir"]

    assert (
        client.post(
            "/api/shipments",
            json={"shipment_id": "SHIP-INTEGRITY-TEST", "supplier_name": "Test Supplier"},
        ).status_code
        == 201
    )

    png_bytes = _make_test_pcb_png_bytes(seed=105)
    insp_resp = client.post(
        "/api/inspections",
        data={"shipment_id": "SHIP-INTEGRITY-TEST", "product_id": "PCB-001"},
        files={"file": ("test_board.png", png_bytes, "image/png")},
    )
    assert insp_resp.status_code == 201
    insp = insp_resp.json()
    insp_id = insp["inspection_id"]
    assert insp["has_tamper_backup"] is False

    # Initial verification is VERIFIED
    v1 = client.get(f"/api/inspections/{insp_id}/verify")
    assert v1.status_code == 200
    assert v1.json()["verdict"] == "VERIFIED"

    # Simulate 1-byte tamper -> creates .orig.bak once and flips 1 byte
    tamper_resp = client.post(f"/api/inspections/{insp_id}/simulate-tamper")
    assert tamper_resp.status_code == 200
    t_data = tamper_resp.json()
    assert t_data["tamper_active"] is True
    assert t_data["backup_exists"] is True

    img_file = uploads_dir / "images" / Path(insp["image_path"]).name
    bak_file = img_file.with_name(f"{img_file.name}.orig.bak")
    assert bak_file.exists()
    assert bak_file.read_bytes() == png_bytes
    assert img_file.read_bytes() != png_bytes

    # Re-calling simulate-tamper remains tampered (idempotent tamper state)
    tamper_resp2 = client.post(f"/api/inspections/{insp_id}/simulate-tamper")
    assert tamper_resp2.status_code == 200
    assert img_file.read_bytes() != png_bytes

    # Verification catches TAMPERED
    v2 = client.get(f"/api/inspections/{insp_id}/verify")
    assert v2.status_code == 200
    assert v2.json()["verdict"] == "TAMPERED"
    assert v2.json()["verified"] is False
    assert v2.json()["db_hash_matches"] is False

    # Inspection detail reflects active tamper backup
    detail_tampered = client.get(f"/api/inspections/{insp_id}")
    assert detail_tampered.status_code == 200
    assert detail_tampered.json()["has_tamper_backup"] is True

    # Restore evidence -> exact original bytes restored and .orig.bak cleaned up
    restore_resp = client.post(f"/api/inspections/{insp_id}/restore-evidence")
    assert restore_resp.status_code == 200
    r_data = restore_resp.json()
    assert r_data["tamper_active"] is False
    assert r_data["backup_exists"] is False
    assert not bak_file.exists()
    assert img_file.read_bytes() == png_bytes

    # Verification returns VERIFIED again
    v3 = client.get(f"/api/inspections/{insp_id}/verify")
    assert v3.status_code == 200
    assert v3.json()["verdict"] == "VERIFIED"
    assert v3.json()["verified"] is True
    assert v3.json()["db_hash_matches"] is True
