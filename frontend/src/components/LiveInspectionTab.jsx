import { useEffect, useId, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Cpu,
  Image as ImageIcon,
  Link2,
  Plus,
  Send,
  ShieldAlert,
  Sparkles,
  Upload,
  X,
} from "lucide-react";
import {
  createShipment,
  fetchTestSamples,
  resolveAssetUrl,
  runInspection,
  submitDecision,
} from "../api";
import { attachDialogLightDismiss } from "./ArchitectureModal";
import CopyButton from "./CopyButton";
import DefectLocalizationViewer from "./DefectLocalizationViewer";
import TriageIndicator from "./TriageIndicator";

export default function LiveInspectionTab({
  products,
  shipments,
  onShipmentCreated,
  onInspectionUpdated,
}) {
  const uid = useId();
  const fileInputRef = useRef(null);
  const zoomDialogRef = useRef(null);

  const [selectedShipmentId, setSelectedShipmentId] = useState("");
  const [selectedProductId, setSelectedProductId] = useState("");
  const [selectedFile, setSelectedFile] = useState(null);
  const [previewUrl, setPreviewUrl] = useState("");
  const [dragActive, setDragActive] = useState(false);

  const [testSamples, setTestSamples] = useState([]);
  const [loadingSampleName, setLoadingSampleName] = useState("");
  const [activeSampleFilename, setActiveSampleFilename] = useState("");

  const [showNewShipment, setShowNewShipment] = useState(false);
  const [newShipId, setNewShipId] = useState("");
  const [newSupplier, setNewSupplier] = useState("");
  const [newPoNumber, setNewPoNumber] = useState("");
  const [creatingShipment, setCreatingShipment] = useState(false);

  const [runningInference, setRunningInference] = useState(false);
  const [errorMsg, setErrorMsg] = useState("");
  const [statusMsg, setStatusMsg] = useState("");
  const [result, setResult] = useState(null);

  // Stage 2 human review state
  const [inspectorId, setInspectorId] = useState("inspector-01");
  const [comments, setComments] = useState("");
  const [submittingDecision, setSubmittingDecision] = useState(false);
  const [zoomAsset, setZoomAsset] = useState(null);

  useEffect(() => {
    let active = true;
    fetchTestSamples()
      .then((list) => {
        if (active && Array.isArray(list)) setTestSamples(list);
      })
      .catch(() => {
        // Held-out test samples panel gracefully hides if unavailable
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    const dialog = zoomDialogRef.current;
    if (!dialog) return undefined;
    const detach = attachDialogLightDismiss(dialog);
    const onClose = () => {
      dialog.returnValue = "";
    };
    dialog.addEventListener("close", onClose);
    return () => {
      detach();
      dialog.removeEventListener("close", onClose);
    };
  }, []);

  useEffect(() => {
    if (!selectedProductId && products.length > 0) {
      setSelectedProductId(products[0].product_id);
    }
  }, [products, selectedProductId]);

  useEffect(() => {
    if (!selectedShipmentId && shipments.length > 0) {
      setSelectedShipmentId(shipments[0].shipment_id);
    }
  }, [shipments, selectedShipmentId]);

  useEffect(() => {
    if (!selectedFile) {
      setPreviewUrl("");
      return undefined;
    }
    const objUrl = URL.createObjectURL(selectedFile);
    setPreviewUrl(objUrl);
    return () => URL.revokeObjectURL(objUrl);
  }, [selectedFile]);

  const activeProduct = products.find((p) => p.product_id === selectedProductId) || null;

  const filteredTestSamples = useMemo(() => {
    if (!activeProduct) return [];
    return testSamples.filter((s) => s.subset === activeProduct.pcb_subset);
  }, [testSamples, activeProduct]);

  const groupedTestSamples = useMemo(() => {
    const normal = [];
    const defective = [];
    for (const sample of filteredTestSamples) {
      if (sample.label === "Normal") {
        normal.push(sample);
      } else {
        defective.push(sample);
      }
    }
    return { normal, defective };
  }, [filteredTestSamples]);

  function handleFilePicked(file) {
    if (!file) return;
    setSelectedFile(file);
    setActiveSampleFilename("");
    setErrorMsg("");
  }

  function handleDrop(e) {
    e.preventDefault();
    setDragActive(false);
    const file = e.dataTransfer?.files?.[0];
    if (file) handleFilePicked(file);
  }

  async function handleQuickLoadSample(sample) {
    setLoadingSampleName(sample.filename);
    setErrorMsg("");
    try {
      const url = resolveAssetUrl(sample.preview_url);
      const response = await fetch(url);
      if (!response.ok) {
        throw new Error(`Failed to fetch sample image (${response.status})`);
      }
      const blob = await response.blob();
      const file = new File([blob], sample.filename, {
        type: blob.type || "image/jpeg",
      });
      setSelectedFile(file);
      setActiveSampleFilename(`${sample.subset}/${sample.filename}`);
      setStatusMsg(
        `Loaded held-out unseen VisA ${sample.subset.toUpperCase()} ${sample.label} sample (${sample.filename}).`
      );
    } catch (err) {
      setErrorMsg(err.message || "Could not load held-out sample");
    } finally {
      setLoadingSampleName("");
    }
  }

  async function handleCreateQuickShipment(e) {
    e.preventDefault();
    if (!newSupplier.trim()) {
      setErrorMsg("Supplier name is required for a new shipment.");
      return;
    }
    setCreatingShipment(true);
    setErrorMsg("");
    try {
      const payload = {
        shipment_id: newShipId.trim() || null,
        supplier_name: newSupplier.trim(),
        notes: newPoNumber.trim() ? `PO: ${newPoNumber.trim()}` : "",
      };
      const created = await createShipment(payload);
      await onShipmentCreated(created);
      setSelectedShipmentId(created.shipment_id);
      setNewShipId("");
      setNewSupplier("");
      setNewPoNumber("");
      setShowNewShipment(false);
      setStatusMsg(`Registered shipment ${created.shipment_id}.`);
    } catch (err) {
      setErrorMsg(err.message || "Failed to register shipment");
    } finally {
      setCreatingShipment(false);
    }
  }

  async function handleRunInspection(e) {
    e.preventDefault();
    if (!selectedShipmentId) {
      setErrorMsg("Please select or create a shipment first.");
      return;
    }
    if (!selectedProductId) {
      setErrorMsg("Please select a PCB product profile.");
      return;
    }
    if (!selectedFile) {
      setErrorMsg("Please upload a PCB image or select a held-out test sample to inspect.");
      return;
    }

    setRunningInference(true);
    setErrorMsg("");
    setStatusMsg("");
    try {
      const inspection = await runInspection({
        shipmentId: selectedShipmentId,
        productId: selectedProductId,
        file: selectedFile,
      });
      setResult(inspection);
      setComments("");
      setStatusMsg(
        `Completed inference for ${inspection.inspection_id}: ${inspection.ai_recommendation}.`
      );
      await onInspectionUpdated();
    } catch (err) {
      setErrorMsg(err.message || "CNN inference failed");
    } finally {
      setRunningInference(false);
    }
  }

  async function handleHumanDecision(decisionValue) {
    if (!result) return;
    if (!inspectorId.trim()) {
      setErrorMsg("Inspector ID is required to record a final decision.");
      return;
    }
    setSubmittingDecision(true);
    setErrorMsg("");
    try {
      const updated = await submitDecision(result.inspection_id, {
        final_decision: decisionValue,
        inspector_id: inspectorId.trim(),
        comments: comments.trim(),
      });
      setResult(updated);
      setStatusMsg(
        `Anchored final human decision (${updated.human_decision?.final_decision}) for ${updated.inspection_id}.`
      );
      await onInspectionUpdated();
    } catch (err) {
      setErrorMsg(err.message || "Failed to record decision");
    } finally {
      setSubmittingDecision(false);
    }
  }

  function openZoom(url, title) {
    setZoomAsset({ url, title });
    zoomDialogRef.current?.showModal();
  }

  const stage1Record = result?.blockchain_records?.find((r) => r.stage === "INFERENCE");
  const stage2Record = result?.blockchain_records?.find((r) => r.stage === "DECISION");

  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
      {/* Left Intake Column */}
      <section className="space-y-5 lg:col-span-5" aria-labelledby={`${uid}-intake-heading`}>
        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
          <div className="mb-4 flex items-center justify-between gap-2 border-b border-slate-100 pb-3">
            <div>
              <h2 id={`${uid}-intake-heading`} className="text-base font-bold text-slate-900">
                1. Receiving Intake &amp; CNN Dispatch
              </h2>
              <p className="text-xs text-slate-500">
                Select batch, calibrated profile, and inspect incoming PCB image
              </p>
            </div>
            <button
              type="button"
              onClick={() => setShowNewShipment((v) => !v)}
              aria-expanded={showNewShipment}
              className="inline-flex min-h-8 items-center gap-1 rounded-lg border border-sky-200 bg-sky-50 px-2.5 py-1 text-xs font-semibold text-sky-800 hover:bg-sky-100"
            >
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{showNewShipment ? "Close Form" : "New Shipment"}</span>
            </button>
          </div>

          {showNewShipment && (
            <form
              onSubmit={handleCreateQuickShipment}
              className="mb-5 space-y-3 rounded-xl border border-sky-200 bg-sky-50/50 p-3.5"
            >
              <h3 className="font-mono text-[11px] font-bold uppercase tracking-wider text-sky-900">
                Quick Register Shipment
              </h3>
              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                <div>
                  <label
                    htmlFor={`${uid}-new-ship-id`}
                    className="mb-1 block text-xs font-medium text-slate-700"
                  >
                    Shipment ID (optional)
                  </label>
                  <input
                    id={`${uid}-new-ship-id`}
                    type="text"
                    value={newShipId}
                    onChange={(e) => setNewShipId(e.target.value)}
                    placeholder="SHIP-2026-001"
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 font-mono text-xs text-slate-900"
                  />
                </div>
                <div>
                  <label
                    htmlFor={`${uid}-new-po`}
                    className="mb-1 block text-xs font-medium text-slate-700"
                  >
                    PO Number
                  </label>
                  <input
                    id={`${uid}-new-po`}
                    type="text"
                    value={newPoNumber}
                    onChange={(e) => setNewPoNumber(e.target.value)}
                    placeholder="PO-88412"
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 font-mono text-xs text-slate-900"
                  />
                </div>
              </div>
              <div>
                <label
                  htmlFor={`${uid}-new-supplier`}
                  className="mb-1 block text-xs font-medium text-slate-700"
                >
                  Supplier Name *
                </label>
                <input
                  id={`${uid}-new-supplier`}
                  type="text"
                  required
                  value={newSupplier}
                  onChange={(e) => setNewSupplier(e.target.value)}
                  placeholder="Precision Circuits Manufacturing Ltd."
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-900"
                />
              </div>
              <div className="flex justify-end">
                <button
                  type="submit"
                  disabled={creatingShipment}
                  className="inline-flex min-h-9 items-center gap-1.5 rounded-lg bg-sky-700 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-sky-800 disabled:opacity-50"
                >
                  {creatingShipment ? "Saving..." : "Create & Select Shipment"}
                </button>
              </div>
            </form>
          )}

          <form onSubmit={handleRunInspection} className="space-y-4">
            <div>
              <label
                htmlFor={`${uid}-shipment`}
                className="mb-1.5 block font-mono text-[11px] font-semibold uppercase tracking-wider text-slate-600"
              >
                Receiving Shipment
              </label>
              <select
                id={`${uid}-shipment`}
                value={selectedShipmentId}
                onChange={(e) => setSelectedShipmentId(e.target.value)}
                required
                className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
              >
                {shipments.length === 0 ? (
                  <option value="">No shipments yet — click + New Shipment</option>
                ) : (
                  shipments.map((s) => (
                    <option key={s.shipment_id} value={s.shipment_id}>
                      {s.shipment_id} — {s.supplier_name}
                      {s.notes ? ` (${s.notes})` : ""}
                    </option>
                  ))
                )}
              </select>
            </div>

            <div>
              <label
                htmlFor={`${uid}-product`}
                className="mb-1.5 block font-mono text-[11px] font-semibold uppercase tracking-wider text-slate-600"
              >
                PCB Product Profile &amp; Threshold Calibration
              </label>
              <select
                id={`${uid}-product`}
                value={selectedProductId}
                onChange={(e) => {
                  setSelectedProductId(e.target.value);
                  setActiveSampleFilename("");
                }}
                required
                className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
              >
                {products.map((p) => (
                  <option key={p.product_id} value={p.product_id}>
                    {p.product_id} ({p.pcb_subset.toUpperCase()}) — {p.name}
                  </option>
                ))}
              </select>

              {activeProduct && (
                <div className="mt-2.5 grid grid-cols-2 gap-2 rounded-xl border border-slate-200 bg-slate-50/90 p-3 text-xs sm:grid-cols-4">
                  <div>
                    <div className="text-[11px] text-slate-500">T_low (Accept)</div>
                    <div className="font-mono font-bold tabular-nums text-emerald-700">
                      {Number.isFinite(Number(activeProduct.t_low))
                        ? Number(activeProduct.t_low).toFixed(4)
                        : "—"}
                    </div>
                  </div>
                  <div>
                    <div className="text-[11px] text-slate-500">T_opt (F1)</div>
                    <div className="font-mono font-semibold tabular-nums text-slate-800">
                      {Number.isFinite(Number(activeProduct.t_opt))
                        ? Number(activeProduct.t_opt).toFixed(4)
                        : "—"}
                    </div>
                  </div>
                  <div>
                    <div className="text-[11px] text-slate-500">T_high (Reject)</div>
                    <div className="font-mono font-bold tabular-nums text-rose-700">
                      {Number.isFinite(Number(activeProduct.t_high))
                        ? Number(activeProduct.t_high).toFixed(4)
                        : "—"}
                    </div>
                  </div>
                  <div>
                    <div className="text-[11px] text-slate-500">T_pix (Map)</div>
                    <div className="font-mono font-semibold tabular-nums text-slate-800">
                      {Number.isFinite(Number(activeProduct.t_pix))
                        ? Number(activeProduct.t_pix).toFixed(4)
                        : "—"}
                    </div>
                  </div>
                </div>
              )}
            </div>

            {/* Held-Out VisA Test Samples Panel */}
            {filteredTestSamples.length > 0 && (
              <div className="rounded-xl border border-sky-200/80 bg-sky-50/45 p-3">
                <div className="mb-2.5 flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 text-xs font-bold text-slate-800">
                    <Sparkles className="h-3.5 w-3.5 text-sky-600" aria-hidden="true" />
                    <span>Held-Out VisA Test Samples</span>
                  </div>
                  <span className="rounded bg-white px-1.5 py-0.5 font-mono text-[10px] font-semibold uppercase text-sky-800 ring-1 ring-sky-200">
                    {activeProduct?.pcb_subset} · {filteredTestSamples.length} unseen
                  </span>
                </div>
                <div className="max-h-64 space-y-2.5 overflow-y-auto overscroll-contain pr-0.5">
                  {[
                    { key: "normal", title: "Normal", items: groupedTestSamples.normal, isNormal: true },
                    { key: "defective", title: "Defective", items: groupedTestSamples.defective, isNormal: false },
                  ]
                    .filter((grp) => grp.items.length > 0)
                    .map((grp) => (
                      <div key={grp.key}>
                        <div className="mb-1 flex items-center gap-1 font-mono text-[10px] font-bold uppercase tracking-wider text-slate-600">
                          {grp.isNormal ? (
                            <CheckCircle2 className="h-3 w-3 text-emerald-600" aria-hidden="true" />
                          ) : (
                            <AlertTriangle className="h-3 w-3 text-rose-600" aria-hidden="true" />
                          )}
                          <span>
                            {grp.title} ({grp.items.length})
                          </span>
                        </div>
                        <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-3">
                          {grp.items.map((sample) => {
                            const sampleKey = `${sample.subset}/${sample.filename}`;
                            const isActive = activeSampleFilename === sampleKey;
                            const isLoading = loadingSampleName === sample.filename;
                            const shortName = sample.filename.replace(/^(normal|anomaly)_/i, "");
                            return (
                              <button
                                key={sampleKey}
                                type="button"
                                disabled={Boolean(loadingSampleName)}
                                onClick={() => handleQuickLoadSample(sample)}
                                title={`Load ${grp.title} test sample (${sample.filename})`}
                                className={`flex min-w-0 items-center gap-2 rounded-lg border p-1.5 text-left transition ${
                                  isActive
                                    ? "border-sky-600 bg-white ring-2 ring-sky-200"
                                    : "border-slate-200 bg-white hover:border-sky-300 hover:bg-slate-50"
                                }`}
                              >
                                <img
                                  src={resolveAssetUrl(sample.preview_url)}
                                  alt={`${grp.title} ${sample.subset} test sample ${sample.filename}`}
                                  className="h-9 w-9 shrink-0 rounded border border-slate-200 bg-slate-950 object-cover"
                                />
                                <div className="min-w-0 flex-1">
                                  <div
                                    className={`truncate text-[11px] font-bold ${
                                      grp.isNormal ? "text-emerald-800" : "text-rose-800"
                                    }`}
                                  >
                                    {grp.title}
                                  </div>
                                  <div className="truncate font-mono text-[10px] text-slate-500">
                                    {isLoading ? "Loading..." : shortName}
                                  </div>
                                </div>
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    ))}
                </div>
              </div>
            )}

            <div>
              <label
                htmlFor={`${uid}-pcb-file`}
                className="mb-1.5 block font-mono text-[11px] font-semibold uppercase tracking-wider text-slate-600"
              >
                Incoming PCB Board Image
              </label>
              <div
                onDragOver={(e) => {
                  e.preventDefault();
                  setDragActive(true);
                }}
                onDragLeave={() => setDragActive(false)}
                onDrop={handleDrop}
                className={`relative rounded-xl border-2 border-dashed p-5 text-center transition ${
                  dragActive
                    ? "border-sky-500 bg-sky-50"
                    : "border-slate-300 bg-slate-50/70 hover:border-slate-400"
                }`}
              >
                <input
                  ref={fileInputRef}
                  id={`${uid}-pcb-file`}
                  type="file"
                  accept="image/*"
                  onChange={(e) => handleFilePicked(e.target.files?.[0])}
                  className="sr-only"
                />
                {previewUrl ? (
                  <div className="space-y-3">
                    <img
                      src={previewUrl}
                      alt="Selected incoming PCB board preview"
                      className="mx-auto max-h-48 rounded-lg border border-slate-200 bg-slate-950 object-contain shadow-xs"
                    />
                    <div className="flex flex-wrap items-center justify-center gap-2 text-xs text-slate-700">
                      <span className="font-mono font-semibold">{selectedFile?.name}</span>
                      <span className="font-mono text-slate-400 tabular-nums">
                        ({Math.round((selectedFile?.size || 0) / 1024)} KB)
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedFile(null);
                          setActiveSampleFilename("");
                          if (fileInputRef.current) fileInputRef.current.value = "";
                        }}
                        className="inline-flex items-center gap-1 rounded-md border border-slate-300 bg-white px-2 py-0.5 text-slate-700 hover:bg-slate-100"
                      >
                        <X className="h-3 w-3" aria-hidden="true" />
                        <span>Clear</span>
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="space-y-2 py-2">
                    <Upload className="mx-auto h-8 w-8 text-slate-400" aria-hidden="true" />
                    <p className="text-sm font-medium text-slate-700">
                      Drag and drop a PCB image here
                    </p>
                    <p className="text-xs text-slate-500">
                      Supports PNG, JPG, BMP, WebP (preprocessed to 256×256 RGB)
                    </p>
                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      className="mt-1 inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 shadow-2xs hover:bg-slate-100"
                    >
                      <ImageIcon className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Browse PCB Image</span>
                    </button>
                  </div>
                )}
              </div>
            </div>

            {errorMsg && (
              <div
                role="alert"
                className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-medium text-rose-800"
              >
                {errorMsg}
              </div>
            )}

            {statusMsg && !errorMsg && (
              <div
                aria-live="polite"
                className="rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs font-medium text-emerald-800"
              >
                {statusMsg}
              </div>
            )}

            <button
              type="submit"
              disabled={runningInference || !selectedShipmentId || !selectedProductId || !selectedFile}
              className="flex min-h-11 w-full items-center justify-center gap-2 rounded-xl bg-slate-950 px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-50"
            >
              <Cpu className="h-4 w-4 text-sky-400" aria-hidden="true" />
              <span>{runningInference ? "Running EfficientAD ONNX..." : "Run CNN Inspection"}</span>
            </button>
          </form>
        </div>
      </section>

      {/* Right Result & Two-Stage Provenance Column */}
      <section className="space-y-5 lg:col-span-7" aria-labelledby={`${uid}-result-heading`}>
        {!result ? (
          <div className="flex h-full min-h-[28rem] flex-col items-center justify-center rounded-2xl border border-dashed border-slate-300 bg-white p-8 text-center">
            <div className="mb-3 flex h-14 w-14 items-center justify-center rounded-2xl border border-slate-200 bg-slate-50 text-slate-400">
              <Cpu className="h-7 w-7" aria-hidden="true" />
            </div>
            <h2 id={`${uid}-result-heading`} className="text-base font-bold text-slate-800">
              Ready for Incoming PCB Inspection
            </h2>
            <p className="mt-1.5 max-w-md text-xs leading-relaxed text-slate-500">
              Select a shipment and PCB profile on the left, select a{" "}
              <strong className="text-slate-700">Normal</strong> or{" "}
              <strong className="text-slate-700">Defective</strong> held-out VisA test sample (or
              upload your own board image), and run live EfficientAD ONNX inference with automatic
              Stage-1 blockchain anchoring.
            </p>
          </div>
        ) : (
          <div className="space-y-5">
            <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
              <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 id={`${uid}-result-heading`} className="text-base font-bold text-slate-900">
                    2. Inspection Diagnostics —{" "}
                    <span className="font-mono text-sky-700">{result.inspection_id}</span>
                  </h2>
                  <p className="text-xs text-slate-500">
                    Shipment <span className="font-mono">{result.shipment_id}</span> · Profile{" "}
                    <span className="font-mono">{result.product_id}</span> (
                    {result.pcb_subset.toUpperCase()})
                  </p>
                </div>
                <div className="flex items-center gap-2 text-xs text-slate-700">
                  <span className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 font-mono font-semibold tabular-nums">
                    <Clock className="h-3.5 w-3.5 text-sky-600" aria-hidden="true" />
                    {Number.isFinite(Number(result.inference_ms))
                      ? `${Number(result.inference_ms).toFixed(2)} ms`
                      : "—"}
                  </span>
                  <span className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 font-mono font-medium">
                    {result.model_version}
                  </span>
                </div>
              </div>

              <TriageIndicator
                recommendation={result.ai_recommendation}
                score={result.anomaly_score}
                tLow={result.t_low}
                tHigh={result.t_high}
                tOpt={result.t_opt}
              />

              <DefectLocalizationViewer
                inspectionId={result.inspection_id}
                imageUrl={resolveAssetUrl(result.image_url)}
                heatmapUrl={resolveAssetUrl(result.heatmap_url)}
                onZoom={openZoom}
              />
            </div>

            {/* Stage 1 On-Chain Provenance Card */}
            <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
              <div className="mb-3 flex items-center justify-between gap-2">
                <h3 className="flex items-center gap-2 text-sm font-bold text-slate-900">
                  <Link2 className="h-4 w-4 text-sky-700" aria-hidden="true" />
                  <span>Stage 1 On-Chain Provenance (registerInspection)</span>
                </h3>
                <span
                  className={`rounded-full px-2.5 py-0.5 font-mono text-[11px] font-bold ${
                    stage1Record?.status === "CONFIRMED"
                      ? "bg-emerald-100 text-emerald-800"
                      : "bg-amber-100 text-amber-800"
                  }`}
                >
                  {stage1Record?.status || result.blockchain_status || "UNKNOWN"}
                </span>
              </div>

              <dl className="grid grid-cols-1 gap-3 rounded-xl border border-slate-200/80 bg-slate-50 p-3.5 text-xs sm:grid-cols-2">
                <div className="sm:col-span-2">
                  <dt className="flex items-center justify-between text-slate-500">
                    <span>Canonical SHA-256 Evidence Hash</span>
                    <CopyButton
                      value={result.evidence_hash}
                      label="Copy canonical SHA-256 evidence hash"
                    />
                  </dt>
                  <dd className="mt-1 break-all font-mono font-semibold text-slate-900">
                    {result.evidence_hash}
                  </dd>
                </div>
                <div>
                  <dt className="flex items-center justify-between text-slate-500">
                    <span>Stage 1 Transaction Hash</span>
                    {stage1Record?.tx_hash && (
                      <CopyButton
                        value={stage1Record.tx_hash}
                        label="Copy Stage 1 transaction hash"
                        compact
                      />
                    )}
                  </dt>
                  <dd className="mt-1 break-all font-mono text-slate-800">
                    {stage1Record?.tx_hash || "N/A (Hardhat node offline)"}
                  </dd>
                </div>
                <div>
                  <dt className="text-slate-500">Block / Contract</dt>
                  <dd className="mt-1 font-mono tabular-nums text-slate-800">
                    {stage1Record?.block_number != null
                      ? `Block #${stage1Record.block_number}`
                      : "Pending local node"}{" "}
                    {stage1Record?.contract_address
                      ? `· ${stage1Record.contract_address.slice(0, 10)}...`
                      : ""}
                  </dd>
                </div>
              </dl>
              {stage1Record?.error_message && (
                <p className="mt-2 text-xs text-amber-700">{stage1Record.error_message}</p>
              )}
            </div>

            {/* Stage 2 Human-in-the-Loop Sign-Off */}
            <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
              <h3 className="mb-3 flex items-center gap-2 text-sm font-bold text-slate-900">
                <CheckCircle2 className="h-4 w-4 text-emerald-700" aria-hidden="true" />
                <span>Stage 2 Human-in-the-Loop Sign-Off (recordFinalDecision)</span>
              </h3>

              {result.human_decision ? (
                <div className="space-y-3 rounded-xl border border-emerald-200 bg-emerald-50/70 p-4 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-bold text-emerald-900">
                      Final Decision Recorded: {result.human_decision.final_decision}
                    </span>
                    <span className="rounded-full bg-white px-2.5 py-0.5 font-mono font-semibold text-emerald-800 ring-1 ring-emerald-200">
                      Status: {result.status}
                    </span>
                  </div>
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                    <div>
                      <span className="text-slate-600">Inspector ID: </span>
                      <span className="font-mono font-semibold text-slate-900">
                        {result.human_decision.inspector_id}
                      </span>
                    </div>
                    <div>
                      <span className="text-slate-600">Stage 2 Chain Status: </span>
                      <span className="font-mono font-semibold text-slate-900">
                        {stage2Record?.status || "RECORDED"}
                      </span>
                    </div>
                    <div className="sm:col-span-2">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-slate-600">Decision Hash:</span>
                        <CopyButton
                          value={result.human_decision.decision_hash}
                          label="Copy decision hash"
                          compact
                        />
                      </div>
                      <div className="mt-0.5 break-all font-mono text-slate-900">
                        {result.human_decision.decision_hash}
                      </div>
                    </div>
                    {stage2Record?.tx_hash && (
                      <div className="sm:col-span-2">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-slate-600">Stage 2 Tx Hash:</span>
                          <CopyButton
                            value={stage2Record.tx_hash}
                            label="Copy Stage 2 transaction hash"
                            compact
                          />
                        </div>
                        <div className="mt-0.5 break-all font-mono text-slate-900">
                          {stage2Record.tx_hash} (Block #{stage2Record.block_number})
                        </div>
                      </div>
                    )}
                    {result.human_decision.comments && (
                      <div className="sm:col-span-2">
                        <span className="text-slate-600">Inspector Notes: </span>
                        <span className="text-slate-900">{result.human_decision.comments}</span>
                      </div>
                    )}
                  </div>
                </div>
              ) : (
                <div className="space-y-3">
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div>
                      <label
                        htmlFor={`${uid}-inspector`}
                        className="mb-1 block text-xs font-medium text-slate-700"
                      >
                        Inspector ID *
                      </label>
                      <input
                        id={`${uid}-inspector`}
                        type="text"
                        value={inspectorId}
                        onChange={(e) => setInspectorId(e.target.value)}
                        required
                        className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-xs text-slate-900"
                      />
                    </div>
                    <div>
                      <label
                        htmlFor={`${uid}-comments`}
                        className="mb-1 block text-xs font-medium text-slate-700"
                      >
                        Inspection Comments
                      </label>
                      <input
                        id={`${uid}-comments`}
                        type="text"
                        value={comments}
                        onChange={(e) => setComments(e.target.value)}
                        placeholder="Verified trace damage / solder bridge / clean board..."
                        className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
                      />
                    </div>
                  </div>

                  <div className="flex flex-wrap gap-2.5 pt-1">
                    <button
                      type="button"
                      disabled={submittingDecision}
                      onClick={() => handleHumanDecision("ACCEPT")}
                      className="inline-flex min-h-10 flex-1 items-center justify-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-bold text-white shadow-2xs transition hover:bg-emerald-700 disabled:opacity-50"
                    >
                      <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                      <span>ACCEPT</span>
                    </button>
                    <button
                      type="button"
                      disabled={submittingDecision}
                      onClick={() => handleHumanDecision("HOLD")}
                      className="inline-flex min-h-10 flex-1 items-center justify-center gap-1.5 rounded-xl bg-amber-500 px-4 py-2 text-xs font-bold text-white shadow-2xs transition hover:bg-amber-600 disabled:opacity-50"
                    >
                      <Send className="h-4 w-4" aria-hidden="true" />
                      <span>HOLD</span>
                    </button>
                    <button
                      type="button"
                      disabled={submittingDecision}
                      onClick={() => handleHumanDecision("REJECT")}
                      className="inline-flex min-h-10 flex-1 items-center justify-center gap-1.5 rounded-xl bg-rose-600 px-4 py-2 text-xs font-bold text-white shadow-2xs transition hover:bg-rose-700 disabled:opacity-50"
                    >
                      <ShieldAlert className="h-4 w-4" aria-hidden="true" />
                      <span>REJECT</span>
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        )}
      </section>

      <dialog
        ref={zoomDialogRef}
        closedby="any"
        aria-labelledby={`${uid}-zoom-title`}
        className="m-auto max-h-[90vh] max-w-3xl rounded-2xl border border-slate-200 bg-white p-4 shadow-2xl"
      >
        {zoomAsset && (
          <div className="space-y-3">
            <div className="flex items-center justify-between gap-4">
              <h1 id={`${uid}-zoom-title`} className="text-sm font-bold text-slate-900">
                {zoomAsset.title}
              </h1>
              <form method="dialog">
                <button
                  type="submit"
                  autofocus
                  className="inline-flex min-h-8 items-center gap-1 rounded-lg border border-slate-300 px-2.5 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-100"
                >
                  <X className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Close</span>
                </button>
              </form>
            </div>
            <img
              src={zoomAsset.url}
              alt={zoomAsset.title}
              className="max-h-[75vh] w-full rounded-xl bg-slate-950 object-contain"
            />
          </div>
        )}
      </dialog>
    </div>
  );
}
