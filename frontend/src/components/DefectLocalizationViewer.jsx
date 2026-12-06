import { useEffect, useId, useState } from "react";
import { Columns2, Layers, Maximize2, SlidersHorizontal, Sparkles } from "lucide-react";

const CANVAS_SIZE = 256;

function loadImageElement(src) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error(`Failed to load ${src}`));
    img.src = src;
  });
}

/**
 * Compute a binary high-anomaly hotspot overlay PNG data URL by comparing the
 * calibrated JET heatmap overlay against the original PCB image.
 * Backend renders: overlay = 0.55 * orig + 0.45 * COLORMAP_JET(norm).
 */
function buildThresholdMaskDataUrl(origImg, heatImg) {
  const cOrig = document.createElement("canvas");
  cOrig.width = CANVAS_SIZE;
  cOrig.height = CANVAS_SIZE;
  const ctxOrig = cOrig.getContext("2d", { willReadFrequently: true });
  ctxOrig.drawImage(origImg, 0, 0, CANVAS_SIZE, CANVAS_SIZE);

  const cHeat = document.createElement("canvas");
  cHeat.width = CANVAS_SIZE;
  cHeat.height = CANVAS_SIZE;
  const ctxHeat = cHeat.getContext("2d", { willReadFrequently: true });
  ctxHeat.drawImage(heatImg, 0, 0, CANVAS_SIZE, CANVAS_SIZE);

  const origData = ctxOrig.getImageData(0, 0, CANVAS_SIZE, CANVAS_SIZE).data;
  const heatData = ctxHeat.getImageData(0, 0, CANVAS_SIZE, CANVAS_SIZE).data;

  const outCanvas = document.createElement("canvas");
  outCanvas.width = CANVAS_SIZE;
  outCanvas.height = CANVAS_SIZE;
  const outCtx = outCanvas.getContext("2d");
  const outImg = outCtx.createImageData(CANVAS_SIZE, CANVAS_SIZE);
  const dst = outImg.data;

  const hotFlags = new Uint8Array(CANVAS_SIZE * CANVAS_SIZE);

  for (let i = 0; i < CANVAS_SIZE * CANVAS_SIZE; i += 1) {
    const p = i * 4;
    // Invert 0.45 JET blend to approximate the JET RGB color
    const jr = Math.max(0, Math.min(255, (heatData[p] - 0.55 * origData[p]) / 0.45));
    const jg = Math.max(0, Math.min(255, (heatData[p + 1] - 0.55 * origData[p + 1]) / 0.45));
    const jb = Math.max(0, Math.min(255, (heatData[p + 2] - 0.55 * origData[p + 2]) / 0.45));

    // In OpenCV COLORMAP_JET, warm hotspot regions (yellow -> orange -> red) satisfy high jr & jr > jb
    const warmth = jr - jb;
    if (jr >= 165 && warmth >= 85 && jr + jg >= 240) {
      hotFlags[i] = 1;
    }
  }

  // Color hotspot fill + crisp 1px contour border
  for (let y = 0; y < CANVAS_SIZE; y += 1) {
    for (let x = 0; x < CANVAS_SIZE; x += 1) {
      const idx = y * CANVAS_SIZE + x;
      if (!hotFlags[idx]) continue;

      const isEdge =
        x === 0 ||
        y === 0 ||
        x === CANVAS_SIZE - 1 ||
        y === CANVAS_SIZE - 1 ||
        !hotFlags[idx - 1] ||
        !hotFlags[idx + 1] ||
        !hotFlags[idx - CANVAS_SIZE] ||
        !hotFlags[idx + CANVAS_SIZE];

      const p = idx * 4;
      if (isEdge) {
        // High-contrast bright cyan-white/rose contour
        dst[p] = 255;
        dst[p + 1] = 240;
        dst[p + 2] = 64;
        dst[p + 3] = 240;
      } else {
        dst[p] = 244;
        dst[p + 1] = 63;
        dst[p + 2] = 94;
        dst[p + 3] = 105;
      }
    }
  }

  outCtx.putImageData(outImg, 0, 0);
  return outCanvas.toDataURL("image/png");
}

export default function DefectLocalizationViewer({
  inspectionId,
  imageUrl,
  heatmapUrl,
  onZoom,
}) {
  const uid = useId();
  const [viewMode, setViewMode] = useState("side-by-side"); // 'side-by-side' | 'blend'
  const [blendOpacity, setBlendOpacity] = useState(70);
  const [showThresholdMask, setShowThresholdMask] = useState(false);
  const [maskDataUrl, setMaskDataUrl] = useState("");
  const [maskError, setMaskError] = useState(false);

  useEffect(() => {
    setMaskDataUrl("");
    setMaskError(false);
    if (!showThresholdMask || !imageUrl || !heatmapUrl) return undefined;

    let cancelled = false;
    Promise.all([loadImageElement(imageUrl), loadImageElement(heatmapUrl)])
      .then(([origImg, heatImg]) => {
        if (cancelled) return;
        try {
          const url = buildThresholdMaskDataUrl(origImg, heatImg);
          setMaskDataUrl(url);
        } catch {
          setMaskError(true);
        }
      })
      .catch(() => {
        if (!cancelled) setMaskError(true);
      });

    return () => {
      cancelled = true;
    };
  }, [showThresholdMask, imageUrl, heatmapUrl]);

  return (
    <div className="mt-5 space-y-3">
      {/* Viewer Mode Header */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2">
        <div className="flex items-center gap-2 text-xs font-semibold text-slate-700">
          <Layers className="h-4 w-4 text-sky-700" aria-hidden="true" />
          <span>Defect Localization Viewer</span>
        </div>

        <div
          role="group"
          aria-label="Defect viewer display mode"
          className="inline-flex rounded-lg border border-slate-200 bg-white p-0.5"
        >
          <button
            type="button"
            aria-pressed={viewMode === "side-by-side"}
            onClick={() => setViewMode("side-by-side")}
            className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-semibold transition ${
              viewMode === "side-by-side"
                ? "bg-slate-900 text-white shadow-2xs"
                : "text-slate-600 hover:text-slate-900"
            }`}
          >
            <Columns2 className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Side-by-Side</span>
          </button>
          <button
            type="button"
            aria-pressed={viewMode === "blend"}
            onClick={() => setViewMode("blend")}
            className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-semibold transition ${
              viewMode === "blend"
                ? "bg-slate-900 text-white shadow-2xs"
                : "text-slate-600 hover:text-slate-900"
            }`}
          >
            <SlidersHorizontal className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Interactive Blend</span>
          </button>
        </div>
      </div>

      {viewMode === "side-by-side" ? (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <figure className="overflow-hidden rounded-xl border border-slate-200 bg-slate-950">
            <div className="flex items-center justify-between border-b border-slate-200 bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-700">
              <span>Original Uploaded PCB</span>
              <button
                type="button"
                onClick={() => onZoom(imageUrl, "Original Uploaded PCB")}
                aria-label="Zoom original PCB image"
                className="inline-flex items-center gap-1 text-sky-700 hover:underline"
              >
                <Maximize2 className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Zoom</span>
              </button>
            </div>
            <img
              src={imageUrl}
              alt={`Original PCB uploaded for ${inspectionId}`}
              className="aspect-square w-full bg-slate-950 object-contain"
            />
          </figure>

          <figure className="overflow-hidden rounded-xl border border-slate-200 bg-slate-950">
            <div className="flex items-center justify-between border-b border-slate-200 bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-700">
              <span>Anomaly Heatmap Overlay</span>
              <button
                type="button"
                onClick={() =>
                  onZoom(heatmapUrl, "EfficientAD Anomaly Localization Heatmap")
                }
                aria-label="Zoom anomaly localization heatmap"
                className="inline-flex items-center gap-1 text-sky-700 hover:underline"
              >
                <Maximize2 className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Zoom</span>
              </button>
            </div>
            <img
              src={heatmapUrl}
              alt={`EfficientAD defect heatmap overlay for ${inspectionId}`}
              className="aspect-square w-full bg-slate-950 object-contain"
            />
          </figure>
        </div>
      ) : (
        <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
          {/* Interactive Blend Toolbar */}
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs">
            <div className="flex min-w-52 flex-1 items-center gap-3">
              <label
                htmlFor={`${uid}-blend-range`}
                className="font-semibold whitespace-nowrap text-slate-700"
              >
                Heatmap Opacity
              </label>
              <input
                id={`${uid}-blend-range`}
                type="range"
                min={0}
                max={100}
                value={blendOpacity}
                onChange={(e) => setBlendOpacity(Number(e.target.value))}
                className="qc-slider h-2 w-full max-w-56 cursor-pointer"
              />
              <span className="w-11 text-right font-mono font-bold tabular-nums text-sky-700">
                {blendOpacity}%
              </span>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                aria-pressed={showThresholdMask}
                onClick={() => setShowThresholdMask((v) => !v)}
                className={`inline-flex min-h-8 items-center gap-1.5 rounded-lg border px-2.5 py-1 font-semibold transition ${
                  showThresholdMask
                    ? "border-rose-300 bg-rose-50 text-rose-800"
                    : "border-slate-300 bg-white text-slate-700 hover:bg-slate-100"
                }`}
              >
                <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Threshold Mask {showThresholdMask ? "ON" : "OFF"}</span>
              </button>
              <button
                type="button"
                onClick={() =>
                  onZoom(heatmapUrl, "EfficientAD Anomaly Localization Heatmap")
                }
                aria-label="Zoom heatmap overlay"
                className="inline-flex min-h-8 items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1 font-semibold text-sky-700 hover:bg-slate-100"
              >
                <Maximize2 className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Zoom</span>
              </button>
            </div>
          </div>

          {/* Synchronized Blended Viewport */}
          <div className="qc-checker-dark relative mx-auto aspect-square max-h-[26rem] w-full overflow-hidden">
            <img
              src={imageUrl}
              alt={`Original PCB base layer for ${inspectionId}`}
              className="absolute inset-0 h-full w-full object-contain"
            />
            <img
              src={heatmapUrl}
              alt={`Blended anomaly heatmap layer for ${inspectionId}`}
              className="absolute inset-0 h-full w-full object-contain transition-opacity duration-75"
              style={{ opacity: blendOpacity / 100 }}
            />
            {showThresholdMask && maskDataUrl && (
              <img
                src={maskDataUrl}
                alt="High-anomaly threshold contour mask"
                className="pointer-events-none absolute inset-0 h-full w-full object-contain"
              />
            )}

            <div className="pointer-events-none absolute bottom-2.5 left-2.5 flex flex-wrap items-center gap-1.5">
              <span className="rounded-md bg-slate-950/85 px-2 py-1 font-mono text-[10px] font-semibold text-slate-200 backdrop-blur-xs">
                Base 100% + Heatmap {blendOpacity}%
              </span>
              {showThresholdMask && (
                <span className="rounded-md border border-rose-400/50 bg-rose-950/85 px-2 py-1 font-mono text-[10px] font-semibold text-rose-200 backdrop-blur-xs">
                  {maskError ? "Mask unavailable" : "Hotspot Mask Highlight"}
                </span>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
