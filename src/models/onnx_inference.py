"""Live EfficientAD ONNX inference engine, 3-zone triage, and heatmap generation."""

from __future__ import annotations

import io
import json
import threading
import time
from dataclasses import dataclass
from pathlib import Path

import cv2
import numpy as np
import onnxruntime as ort
from PIL import Image, UnidentifiedImageError

from src.blockchain.hashing import (
    build_evidence_metadata,
    canonical_json,
    compute_canonical_evidence_hash,
    compute_evidence_hash_components,
)

PROJECT_ROOT = Path(__file__).resolve().parents[2]
EXPORTED_MODELS_DIR = PROJECT_ROOT / "exported_models" / "efficientad"
CALIBRATED_THRESHOLDS_PATH = PROJECT_ROOT / "artifacts" / "evaluation" / "calibrated_thresholds.json"
UPLOADS_DIR = PROJECT_ROOT / "data" / "uploads"
HEATMAPS_DIR = UPLOADS_DIR / "heatmaps"
IMAGE_SIZE = (256, 256)
VALID_SUBSETS = ("pcb1", "pcb2", "pcb3", "pcb4")

RECOMMENDATION_ACCEPT = "ACCEPT_RECOMMENDED"
RECOMMENDATION_HUMAN = "HUMAN_VERIFICATION"
RECOMMENDATION_REJECT = "HOLD_REJECT_RECOMMENDED"


@dataclass(frozen=True)
class InferenceResult:
    """Structured result from live EfficientAD ONNX inference."""

    pcb_subset: str
    anomaly_score: float
    ai_recommendation: str
    inference_ms: float
    heatmap_path: Path
    t_low: float
    t_high: float
    t_pix: float


def classify_triage_zone(anomaly_score: float, t_low: float, t_high: float) -> str:
    """
    Apply the 3-zone calibrated selective-prediction triage policy:
      score < t_low          -> ACCEPT_RECOMMENDED
      t_low <= score <= t_high -> HUMAN_VERIFICATION
      score > t_high         -> HOLD_REJECT_RECOMMENDED
    """
    score = float(anomaly_score)
    if score < float(t_low):
        return RECOMMENDATION_ACCEPT
    if score <= float(t_high):
        return RECOMMENDATION_HUMAN
    return RECOMMENDATION_REJECT


class EfficientADOnnxService:
    """Thread-safe cached ONNX Runtime inference service for VisA PCB1-PCB4."""

    def __init__(
        self,
        models_dir: Path | None = None,
        thresholds_path: Path | None = None,
        heatmaps_dir: Path | None = None,
    ) -> None:
        self.models_dir = models_dir or EXPORTED_MODELS_DIR
        self.thresholds_path = thresholds_path or CALIBRATED_THRESHOLDS_PATH
        self.heatmaps_dir = heatmaps_dir or HEATMAPS_DIR
        self._sessions: dict[str, ort.InferenceSession] = {}
        self._lock = threading.Lock()
        self._thresholds_cache: dict[str, dict[str, float]] | None = None

    def load_calibrated_thresholds(self) -> dict[str, dict[str, float]]:
        """Load calibrated EfficientAD thresholds from Phase 2 JSON artifact."""
        if self._thresholds_cache is None:
            if not self.thresholds_path.exists():
                raise FileNotFoundError(f"Calibrated thresholds missing: {self.thresholds_path}")
            payload = json.loads(self.thresholds_path.read_text(encoding="utf-8"))
            self._thresholds_cache = payload["efficientad"]
        return self._thresholds_cache

    def get_thresholds(self, pcb_subset: str) -> dict[str, float]:
        """Return calibrated thresholds dict for a PCB subset."""
        subset = self._normalize_subset(pcb_subset)
        thresholds = self.load_calibrated_thresholds()
        if subset not in thresholds:
            raise ValueError(f"No calibrated thresholds found for subset '{subset}'")
        return thresholds[subset]

    @staticmethod
    def _normalize_subset(pcb_subset: str) -> str:
        subset = pcb_subset.strip().lower()
        if subset not in VALID_SUBSETS:
            raise ValueError(
                f"Unsupported pcb_subset '{pcb_subset}'. Expected one of {VALID_SUBSETS}."
            )
        return subset

    def model_path_for(self, pcb_subset: str) -> Path:
        subset = self._normalize_subset(pcb_subset)
        primary = self.models_dir / subset / "exported" / "model.onnx"
        if primary.exists():
            return primary
        # Fallback for zip exports laid out as exported_models/{subset}/efficientad/model.onnx
        alt_direct = self.models_dir / subset / "model.onnx"
        if alt_direct.exists():
            return alt_direct
        if self.models_dir == EXPORTED_MODELS_DIR:
            alt_notebook = PROJECT_ROOT / "exported_models" / subset / "efficientad" / "model.onnx"
            if alt_notebook.exists():
                return alt_notebook
        return primary

    def available_subsets(self) -> list[str]:
        """Return subsets whose verified EfficientAD ONNX weights exist on disk."""
        return [s for s in VALID_SUBSETS if self.model_path_for(s).exists()]

    def loaded_subsets(self) -> list[str]:
        """Return subsets currently cached in memory."""
        with self._lock:
            return sorted(self._sessions.keys())

    def get_session(self, pcb_subset: str) -> ort.InferenceSession:
        """Return a cached ONNX Runtime CPUExecutionProvider session for `pcb_subset`."""
        subset = self._normalize_subset(pcb_subset)
        with self._lock:
            if subset in self._sessions:
                return self._sessions[subset]

            model_path = self.model_path_for(subset)
            if not model_path.exists():
                raise FileNotFoundError(
                    f"EfficientAD ONNX model missing for '{subset}' at {model_path}"
                )

            opts = ort.SessionOptions()
            opts.graph_optimization_level = ort.GraphOptimizationLevel.ORT_ENABLE_ALL
            session = ort.InferenceSession(
                str(model_path),
                sess_options=opts,
                providers=["CPUExecutionProvider"],
            )
            self._sessions[subset] = session
            return session

    def preload_all(self) -> list[str]:
        """Eagerly load all available PCB ONNX sessions into cache."""
        loaded: list[str] = []
        for subset in self.available_subsets():
            self.get_session(subset)
            loaded.append(subset)
        return loaded

    @staticmethod
    def preprocess_image(raw_image_bytes: bytes) -> tuple[np.ndarray, np.ndarray]:
        """
        Resize image to 256x256 RGB matching Phase 2 training preprocessing.

        Returns:
          tensor_nchw: float32 array of shape (1, 3, 256, 256) scaled to [0.0, 1.0].
          img_rgb_256: uint8 RGB image of shape (256, 256, 3) for heatmap overlay.
        """
        if not raw_image_bytes:
            raise ValueError("Empty image payload")

        try:
            with Image.open(io.BytesIO(raw_image_bytes)) as im:
                im_rgb = im.convert("RGB")
                if im_rgb.size != (IMAGE_SIZE[1], IMAGE_SIZE[0]):
                    im_rgb = im_rgb.resize((IMAGE_SIZE[1], IMAGE_SIZE[0]), Image.BILINEAR)
                img_rgb_256 = np.asarray(im_rgb, dtype=np.uint8)
        except (UnidentifiedImageError, OSError) as exc:
            raise ValueError(f"Invalid or unreadable image file: {exc}") from exc

        arr_float = img_rgb_256.astype(np.float32) / 255.0
        tensor_nchw = np.transpose(arr_float, (2, 0, 1))[np.newaxis, ...]
        return np.ascontiguousarray(tensor_nchw, dtype=np.float32), img_rgb_256

    @staticmethod
    def _extract_score_and_map(outputs: list[np.ndarray]) -> tuple[float, np.ndarray]:
        """
        Extract floating-point image score and 256x256 anomaly map from Anomalib ONNX outputs.

        Note: Anomalib exports (pred_score, pred_label[bool], anomaly_map[float 256x256], pred_mask[bool]),
        so outputs must be matched by floating dtype and spatial dimensions rather than output[1].
        """
        score_val: float | None = None
        amap_2d: np.ndarray | None = None

        for out in outputs:
            arr = np.asarray(out)
            if not np.issubdtype(arr.dtype, np.floating):
                continue
            if arr.ndim <= 2 and arr.size == 1 and score_val is None:
                score_val = float(arr.reshape(-1)[0])
            elif arr.ndim >= 2 and arr.shape[-2:] == IMAGE_SIZE and amap_2d is None:
                squeezed = np.squeeze(arr).astype(np.float32)
                if squeezed.ndim == 3:
                    squeezed = squeezed[0]
                amap_2d = squeezed

        if amap_2d is None:
            for out in outputs:
                arr = np.asarray(out)
                if np.issubdtype(arr.dtype, np.floating) and arr.ndim >= 2 and arr.size >= 256:
                    squeezed = np.squeeze(arr).astype(np.float32)
                    if squeezed.ndim == 3:
                        squeezed = squeezed[0]
                    amap_2d = cv2.resize(
                        squeezed,
                        (IMAGE_SIZE[1], IMAGE_SIZE[0]),
                        interpolation=cv2.INTER_LINEAR,
                    )
                    break

        if amap_2d is None:
            raise RuntimeError("ONNX model did not return a valid 2D floating-point anomaly map")
        if score_val is None:
            score_val = float(np.max(amap_2d))

        return round(float(score_val), 8), amap_2d

    @staticmethod
    def render_heatmap_overlay(
        img_rgb_256: np.ndarray,
        anomaly_map: np.ndarray,
        t_pix: float,
        alpha: float = 0.45,
    ) -> np.ndarray:
        """Render a JET heatmap overlay over the 256x256 RGB PCB image."""
        vmin = float(np.quantile(anomaly_map, 0.01))
        vmax = float(max(float(np.quantile(anomaly_map, 0.995)), float(t_pix), vmin + 1e-6))
        norm = np.clip((anomaly_map - vmin) / max(1e-6, vmax - vmin), 0.0, 1.0)
        heat_bgr = cv2.applyColorMap((norm * 255.0).astype(np.uint8), cv2.COLORMAP_JET)
        heat_rgb = cv2.cvtColor(heat_bgr, cv2.COLOR_BGR2RGB)
        overlay = ((1.0 - alpha) * img_rgb_256.astype(np.float32) + alpha * heat_rgb.astype(np.float32))
        return np.clip(overlay, 0, 255).astype(np.uint8)

    def run_inference(
        self,
        *,
        raw_image_bytes: bytes,
        pcb_subset: str,
        inspection_id: str,
        t_low: float | None = None,
        t_high: float | None = None,
        t_pix: float | None = None,
        heatmaps_dir: Path | None = None,
    ) -> InferenceResult:
        """Run end-to-end ONNX inference, save heatmap PNG, and apply 3-zone triage."""
        subset = self._normalize_subset(pcb_subset)
        cal = self.get_thresholds(subset)
        eff_t_low = float(cal["t_low"] if t_low is None else t_low)
        eff_t_high = float(cal["t_high"] if t_high is None else t_high)
        eff_t_pix = float(cal["t_pix"] if t_pix is None else t_pix)

        tensor_nchw, img_rgb_256 = self.preprocess_image(raw_image_bytes)
        session = self.get_session(subset)
        input_name = session.get_inputs()[0].name

        t0 = time.perf_counter()
        raw_outputs = session.run(None, {input_name: tensor_nchw})
        inference_ms = round((time.perf_counter() - t0) * 1000.0, 3)

        anomaly_score, anomaly_map = self._extract_score_and_map(raw_outputs)
        recommendation = classify_triage_zone(anomaly_score, eff_t_low, eff_t_high)

        overlay_rgb = self.render_heatmap_overlay(img_rgb_256, anomaly_map, eff_t_pix)
        out_dir = heatmaps_dir or self.heatmaps_dir
        out_dir.mkdir(parents=True, exist_ok=True)
        heatmap_path = out_dir / f"{inspection_id}_heatmap.png"
        Image.fromarray(overlay_rgb).save(heatmap_path, format="PNG")

        return InferenceResult(
            pcb_subset=subset,
            anomaly_score=anomaly_score,
            ai_recommendation=recommendation,
            inference_ms=inference_ms,
            heatmap_path=heatmap_path,
            t_low=eff_t_low,
            t_high=eff_t_high,
            t_pix=eff_t_pix,
        )


onnx_service = EfficientADOnnxService()

__all__ = [
    "EfficientADOnnxService",
    "InferenceResult",
    "RECOMMENDATION_ACCEPT",
    "RECOMMENDATION_HUMAN",
    "RECOMMENDATION_REJECT",
    "build_evidence_metadata",
    "canonical_json",
    "classify_triage_zone",
    "compute_canonical_evidence_hash",
    "compute_evidence_hash_components",
    "onnx_service",
]
