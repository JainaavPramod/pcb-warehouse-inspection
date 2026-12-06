import { useEffect, useId, useMemo, useRef, useState } from "react";
import {
  Award,
  BarChart3,
  Download,
  Grid2x2,
  HardDrive,
  Maximize2,
  ShieldCheck,
  TrendingDown,
  X,
  Zap,
} from "lucide-react";
import {
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import {
  fetchAnalyticsFigures,
  fetchEvaluationAnalytics,
  resolveAssetUrl,
} from "../api";
import { attachDialogLightDismiss } from "./ArchitectureModal";

function toFiniteNum(val, digits = 4) {
  if (val === null || val === undefined || val === "") return null;
  const n = Number(val);
  return Number.isFinite(n) ? Number(n.toFixed(digits)) : null;
}

function fmtMetric(val, digits = 4) {
  if (val === null || val === undefined || val === "") return "—";
  const n = Number(val);
  return Number.isFinite(n) ? n.toFixed(digits) : "—";
}

function fmtPct(val, digits = 2) {
  if (val === null || val === undefined || val === "") return "—";
  const n = Number(val);
  return Number.isFinite(n) ? `${(n * 100).toFixed(digits)}%` : "—";
}

const SUBSET_ORDER = { pcb1: 0, pcb2: 1, pcb3: 2, pcb4: 3, overall_macro: 4 };
const MODEL_ORDER = { EfficientAD: 0, PatchCore: 1 };

const BENCHMARK_COLUMNS = [
  { key: "accuracy", label: "Acc", digits: 4, dir: "max" },
  { key: "balanced_accuracy", label: "Bal Acc", digits: 4, dir: "max" },
  { key: "specificity", label: "Spec", digits: 4, dir: "max" },
  { key: "image_auroc", label: "Img AUROC", digits: 4, dir: "max" },
  { key: "f1_score", label: "F1", digits: 4, dir: "max" },
  { key: "mcc", label: "MCC", digits: 4, dir: "max" },
  { key: "far", label: "FAR", digits: 4, dir: "min" },
  { key: "frr", label: "FRR", digits: 4, dir: "min" },
  { key: "pixel_auroc", label: "Pix AUROC", digits: 4, dir: "max" },
  { key: "pixel_dice", label: "Pix Dice", digits: 4, dir: "max" },
  { key: "pixel_iou", label: "Pix IoU", digits: 4, dir: "max" },
  { key: "avg_inference_ms", label: "Latency (ms)", digits: 2, dir: "min" },
  { key: "model_disk_mb", label: "Disk (MB)", digits: 2, dir: "min" },
];

export default function EvaluationAnalyticsTab() {
  const uid = useId();
  const lightboxRef = useRef(null);

  const [evalData, setEvalData] = useState(null);
  const [figures, setFigures] = useState([]);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState("");

  const [cmModel, setCmModel] = useState("EfficientAD");
  const [cmSubset, setCmSubset] = useState("overall_macro");
  const [lossSubset, setLossSubset] = useState("pcb1");
  const [rcSubset, setRcSubset] = useState("overall_pooled");
  const [rcMetric, setRcMetric] = useState("far");
  const [figFilter, setFigFilter] = useState("all");
  const [lightboxFig, setLightboxFig] = useState(null);

  useEffect(() => {
    let active = true;
    async function load() {
      setLoading(true);
      setErrorMsg("");
      try {
        const [ev, figs] = await Promise.all([
          fetchEvaluationAnalytics(),
          fetchAnalyticsFigures(),
        ]);
        if (!active) return;
        setEvalData(ev);
        setFigures(figs.figures || []);
      } catch (err) {
        if (active) setErrorMsg(err.message || "Failed to load evaluation metrics");
      } finally {
        if (active) setLoading(false);
      }
    }
    load();
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    const dialog = lightboxRef.current;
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

  const orderedComparisonRows = useMemo(() => {
    const rows = evalData?.model_comparison || [];
    return [...rows].sort((a, b) => {
      const ma = MODEL_ORDER[a.model] ?? 99;
      const mb = MODEL_ORDER[b.model] ?? 99;
      if (ma !== mb) return ma - mb;
      return (SUBSET_ORDER[a.subset] ?? 99) - (SUBSET_ORDER[b.subset] ?? 99);
    });
  }, [evalData]);

  // Precompute best value per subset + metric column for clean highlight badges
  const bestBySubsetAndCol = useMemo(() => {
    const bestMap = new Map();
    const bySubset = new Map();
    for (const row of orderedComparisonRows) {
      if (!bySubset.has(row.subset)) bySubset.set(row.subset, []);
      bySubset.get(row.subset).push(row);
    }
    for (const [subset, subsetRows] of bySubset.entries()) {
      const colWinners = {};
      for (const col of BENCHMARK_COLUMNS) {
        const vals = subsetRows
          .map((r) => ({ model: r.model, val: Number(r[col.key]) }))
          .filter((item) => Number.isFinite(item.val));
        if (vals.length < 2) continue;
        const bestVal =
          col.dir === "max"
            ? Math.max(...vals.map((v) => v.val))
            : Math.min(...vals.map((v) => v.val));
        // Only highlight if there is a strict winner (not an exact tie)
        const winners = vals.filter((v) => Math.abs(v.val - bestVal) < 1e-9);
        if (winners.length === 1) {
          colWinners[col.key] = winners[0].model;
        }
      }
      bestMap.set(subset, colWinners);
    }
    return bestMap;
  }, [orderedComparisonRows]);

  const macroRows = useMemo(() => {
    const rows = evalData?.model_comparison || [];
    return {
      efficientad:
        evalData?.macro_summary?.EfficientAD ||
        rows.find((r) => r.model === "EfficientAD" && r.subset === "overall_macro"),
      patchcore:
        evalData?.macro_summary?.PatchCore ||
        rows.find((r) => r.model === "PatchCore" && r.subset === "overall_macro"),
    };
  }, [evalData]);

  const splitTotals = useMemo(() => {
    const splits = evalData?.dataset_splits || [];
    if (splits.length === 0) {
      return { train: 3614, cal: 240, test: 562 };
    }
    return splits.reduce(
      (acc, s) => ({
        train: acc.train + Number(s.train_normal || 0),
        cal: acc.cal + Number(s.calibration_total || 0),
        test: acc.test + Number(s.test_total || 0),
      }),
      { train: 0, cal: 0, test: 0 }
    );
  }, [evalData]);

  const selectedCmRow = useMemo(() => {
    const rows = evalData?.model_comparison || [];
    const match = rows.find((r) => r.model === cmModel && r.subset === cmSubset);
    if (match) return match;
    if (cmSubset === "overall_macro") {
      return cmModel === "EfficientAD" ? macroRows.efficientad : macroRows.patchcore;
    }
    return null;
  }, [evalData, cmModel, cmSubset, macroRows]);

  const lossSeries = useMemo(() => {
    const rows = evalData?.training_losses || [];
    return rows
      .filter((r) => r.subset === lossSubset && Number.isFinite(Number(r.epoch)))
      .sort((a, b) => Number(a.epoch) - Number(b.epoch))
      .map((r) => ({
        epoch: Number(r.epoch),
        train_loss: toFiniteNum(r.train_loss, 4),
        train_st: toFiniteNum(r.train_st, 4),
        train_ae: toFiniteNum(r.train_ae, 4),
        train_stae: toFiniteNum(r.train_stae, 4),
      }));
  }, [evalData, lossSubset]);

  const riskCoverageSeries = useMemo(() => {
    const rows = (evalData?.risk_coverage || []).filter((r) => r.subset === rcSubset);
    const byCov = new Map();
    for (const row of rows) {
      const covNum = Number(row.target_coverage);
      if (!Number.isFinite(covNum)) continue;
      const covPct = Math.round(covNum * 100);
      if (!byCov.has(covPct)) {
        byCov.set(covPct, { targetPct: `${covPct}%`, coverageNum: covPct });
      }
      const entry = byCov.get(covPct);
      const prefix = row.model === "EfficientAD" ? "ead" : "pc";
      const pctOrNull = (v) => {
        if (v === null || v === undefined || v === "") return null;
        const n = Number(v);
        return Number.isFinite(n) ? Number((n * 100).toFixed(2)) : null;
      };
      if (rcMetric === "far") {
        entry[`${prefix}_direct`] = pctOrNull(row.direct_ai_far);
        entry[`${prefix}_h100`] = pctOrNull(row.triage_human100_far);
        entry[`${prefix}_h95`] = pctOrNull(row.triage_human95_far_mean);
      } else {
        entry[`${prefix}_direct`] = pctOrNull(row.direct_ai_frr);
        entry[`${prefix}_h100`] = pctOrNull(row.triage_human100_frr);
        entry[`${prefix}_h95`] = pctOrNull(row.triage_human95_frr_mean);
      }
    }
    return Array.from(byCov.values()).sort((a, b) => a.coverageNum - b.coverageNum);
  }, [evalData, rcSubset, rcMetric]);

  const filteredFigures = useMemo(() => {
    if (figFilter === "all") return figures;
    return figures.filter((f) => f.category === figFilter);
  }, [figures, figFilter]);

  function handleDownloadCsv() {
    if (orderedComparisonRows.length === 0) return;
    const headers = [
      "model",
      "subset",
      ...BENCHMARK_COLUMNS.map((c) => c.key),
      "tn",
      "fp",
      "fn",
      "tp",
    ];
    const csvLines = [
      headers.join(","),
      ...orderedComparisonRows.map((row) =>
        headers
          .map((h) => {
            const v = row[h];
            return v == null ? "" : String(v);
          })
          .join(",")
      ),
    ];
    const blob = new Blob([csvLines.join("\n")], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = "pcb_model_benchmark_comparison.csv";
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  }

  function openLightbox(fig) {
    setLightboxFig(fig);
    lightboxRef.current?.showModal();
  }

  if (loading) {
    return (
      <div className="rounded-2xl border border-slate-200 bg-white p-10 text-center text-sm text-slate-500">
        Loading Phase 2 evaluation benchmarks and figures...
      </div>
    );
  }

  if (errorMsg) {
    return (
      <div role="alert" className="rounded-2xl border border-rose-200 bg-rose-50 p-6 text-sm text-rose-800">
        {errorMsg}
      </div>
    );
  }

  const ead = macroRows.efficientad;
  const pc = macroRows.patchcore;
  const speedup =
    ead?.avg_inference_ms && pc?.avg_inference_ms
      ? (pc.avg_inference_ms / ead.avg_inference_ms).toFixed(2)
      : "2.37";
  const sizeRatio =
    ead?.model_disk_mb && pc?.model_disk_mb
      ? (pc.model_disk_mb / ead.model_disk_mb).toFixed(2)
      : "8.88";

  const cmTn = Number(selectedCmRow?.tn ?? 0);
  const cmFp = Number(selectedCmRow?.fp ?? 0);
  const cmFn = Number(selectedCmRow?.fn ?? 0);
  const cmTp = Number(selectedCmRow?.tp ?? 0);
  const cmTotal = Math.max(1, cmTn + cmFp + cmFn + cmTp);
  const cmActualNorm = Math.max(1, cmTn + cmFp);
  const cmActualAnom = Math.max(1, cmFn + cmTp);

  return (
    <div className="space-y-6">
      {/* Executive Summary Strip */}
      <section
        aria-label="Executive evaluation headline summary"
        className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4"
      >
        <div className="rounded-2xl border border-sky-200 bg-gradient-to-br from-slate-950 to-slate-900 p-4 text-white shadow-sm">
          <div className="flex items-center justify-between font-mono text-[11px] font-semibold uppercase tracking-wider text-sky-300">
            <span>EfficientAD Macro Accuracy</span>
            <Award className="h-4 w-4 text-sky-400" aria-hidden="true" />
          </div>
          <div className="mt-2 flex items-baseline gap-2.5">
            <span className="font-mono text-2xl font-bold tabular-nums text-white">
              {fmtPct(ead?.accuracy, 2)}
            </span>
            <span className="rounded bg-sky-500/20 px-1.5 py-0.5 font-mono text-xs font-semibold tabular-nums text-sky-200">
              AUROC {fmtMetric(ead?.image_auroc, 4)}
            </span>
          </div>
          <div className="mt-1.5 font-mono text-[11px] text-slate-300 tabular-nums">
            BalAcc {fmtPct(ead?.balanced_accuracy, 2)} · MCC {fmtMetric(ead?.mcc, 4)} (vs PC{" "}
            {fmtMetric(pc?.image_auroc, 4)})
          </div>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs">
          <div className="flex items-center justify-between font-mono text-[11px] font-semibold uppercase tracking-wider text-slate-500">
            <span>Inference Speedup</span>
            <Zap className="h-4 w-4 text-amber-500" aria-hidden="true" />
          </div>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="font-mono text-2xl font-bold tabular-nums text-slate-950">
              {speedup}× Faster
            </span>
            <span className="rounded bg-emerald-50 px-1.5 py-0.5 font-mono text-xs font-bold tabular-nums text-emerald-700">
              {fmtMetric(ead?.avg_inference_ms, 2)} ms
            </span>
          </div>
          <div className="mt-1.5 font-mono text-[11px] text-slate-500 tabular-nums">
            EfficientAD ({fmtMetric(ead?.avg_inference_ms, 2)} ms) vs. PatchCore (
            {fmtMetric(pc?.avg_inference_ms, 2)} ms)
          </div>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs">
          <div className="flex items-center justify-between font-mono text-[11px] font-semibold uppercase tracking-wider text-slate-500">
            <span>Model Footprint</span>
            <HardDrive className="h-4 w-4 text-indigo-600" aria-hidden="true" />
          </div>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="font-mono text-2xl font-bold tabular-nums text-slate-950">
              {sizeRatio}× Smaller
            </span>
            <span className="rounded bg-indigo-50 px-1.5 py-0.5 font-mono text-xs font-bold tabular-nums text-indigo-700">
              {fmtMetric(ead?.model_disk_mb, 2)} MB
            </span>
          </div>
          <div className="mt-1.5 font-mono text-[11px] text-slate-500 tabular-nums">
            EfficientAD ({fmtMetric(ead?.model_disk_mb, 2)} MB) vs. PatchCore (
            {fmtMetric(pc?.model_disk_mb, 2)} MB)
          </div>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs">
          <div className="flex items-center justify-between font-mono text-[11px] font-semibold uppercase tracking-wider text-slate-500">
            <span>Zero-Leakage Protocol</span>
            <ShieldCheck className="h-4 w-4 text-emerald-600" aria-hidden="true" />
          </div>
          <div className="mt-2 font-mono text-sm font-bold text-slate-950">
            Train Normal-Only | 30% Cal | 70% Test
          </div>
          <div className="mt-2 font-mono text-[11px] tabular-nums text-slate-600">
            {splitTotals.train.toLocaleString()} Train · {splitTotals.cal} Cal · {splitTotals.test}{" "}
            Held-Out Test
          </div>
        </div>
      </section>

      {/* Full Benchmark Table */}
      <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 id={`${uid}-cmp-cap`} className="text-base font-bold text-slate-900">
              EfficientAD vs. PatchCore Benchmark (70% Held-Out VisA PCB Test Split)
            </h2>
            <p className="text-xs text-slate-500">
              Best metric per subset highlighted in emerald · Macro rows aggregate PCB1–PCB4
            </p>
          </div>
          <button
            type="button"
            onClick={handleDownloadCsv}
            disabled={orderedComparisonRows.length === 0}
            className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 shadow-2xs transition hover:bg-slate-50 disabled:opacity-50"
          >
            <Download className="h-3.5 w-3.5 text-sky-700" aria-hidden="true" />
            <span>Download CSV</span>
          </button>
        </div>

        <div tabIndex={0} role="region" aria-labelledby={`${uid}-cmp-cap`} className="overflow-x-auto">
          <table className="min-w-full border-separate border-spacing-0 text-left text-xs">
            <caption className="sr-only">Model comparison metrics across PCB1 through PCB4</caption>
            <thead className="bg-slate-100 font-mono text-[11px] font-bold uppercase tracking-wider text-slate-600">
              <tr>
                <th scope="col" className="border-b border-slate-200 px-2.5 py-2.5">
                  Model
                </th>
                <th scope="col" className="border-b border-slate-200 px-2.5 py-2.5">
                  Subset
                </th>
                {BENCHMARK_COLUMNS.map((col) => (
                  <th
                    key={col.key}
                    scope="col"
                    className="whitespace-nowrap border-b border-slate-200 px-2.5 py-2.5 text-right"
                  >
                    {col.label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {orderedComparisonRows.map((row) => {
                const isMacro = row.subset === "overall_macro";
                const winners = bestBySubsetAndCol.get(row.subset) || {};
                return (
                  <tr
                    key={`${row.model}-${row.subset}`}
                    className={
                      isMacro
                        ? "bg-sky-50/75 font-semibold"
                        : "hover:bg-slate-50"
                    }
                  >
                    <th
                      scope="row"
                      className="whitespace-nowrap px-2.5 py-2 font-semibold text-slate-900"
                    >
                      {row.model}
                    </th>
                    <td className="whitespace-nowrap px-2.5 py-2 font-mono uppercase text-slate-700">
                      {isMacro ? "MACRO" : row.subset}
                    </td>
                    {BENCHMARK_COLUMNS.map((col) => {
                      const isBest = winners[col.key] === row.model;
                      return (
                        <td
                          key={col.key}
                          className={`whitespace-nowrap px-2.5 py-2 text-right font-mono tabular-nums ${
                            isBest
                              ? "font-bold text-emerald-700"
                              : "text-slate-700"
                          }`}
                        >
                          <span
                            className={
                              isBest
                                ? "rounded bg-emerald-100/80 px-1.5 py-0.5"
                                : undefined
                            }
                          >
                            {fmtMetric(row[col.key], col.digits)}
                          </span>
                        </td>
                      );
                    })}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      {/* Interactive Confusion Matrix + Derived Telemetry */}
      <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="flex items-center gap-2 text-base font-bold text-slate-900">
              <Grid2x2 className="h-4.5 w-4.5 text-sky-700" aria-hidden="true" />
              <span>Interactive 2×2 Confusion Matrix Visualizer</span>
            </h2>
            <p className="text-xs text-slate-500">
              Inspect true/false classification counts and class-normalized rates on the 70% held-out test set
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div
              role="group"
              aria-label="Confusion matrix model selector"
              className="inline-flex rounded-lg border border-slate-200 bg-slate-50 p-0.5"
            >
              {["EfficientAD", "PatchCore"].map((m) => (
                <button
                  key={m}
                  type="button"
                  aria-pressed={cmModel === m}
                  onClick={() => setCmModel(m)}
                  className={`rounded-md px-3 py-1 text-xs font-semibold transition ${
                    cmModel === m
                      ? "bg-slate-900 text-white shadow-2xs"
                      : "text-slate-600 hover:text-slate-900"
                  }`}
                >
                  {m}
                </button>
              ))}
            </div>
            <select
              aria-label="Confusion matrix subset selector"
              value={cmSubset}
              onChange={(e) => setCmSubset(e.target.value)}
              className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 font-mono text-xs font-semibold text-slate-800"
            >
              <option value="overall_macro">MACRO (All 562 PCBs)</option>
              <option value="pcb1">PCB1 (140)</option>
              <option value="pcb2">PCB2 (140)</option>
              <option value="pcb3">PCB3 (141)</option>
              <option value="pcb4">PCB4 (141)</option>
            </select>
          </div>
        </div>

        {selectedCmRow ? (
          <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
            {/* 2x2 Matrix Grid */}
            <div className="lg:col-span-7">
              <div className="grid grid-cols-[auto_1fr_1fr] gap-2 text-center text-xs">
                <div />
                <div className="rounded-lg bg-slate-100 px-3 py-1.5 font-mono text-[11px] font-bold uppercase text-slate-600">
                  Predicted: Normal
                </div>
                <div className="rounded-lg bg-slate-100 px-3 py-1.5 font-mono text-[11px] font-bold uppercase text-slate-600">
                  Predicted: Anomalous
                </div>

                {/* Actual Normal Row */}
                <div className="flex items-center justify-end rounded-lg bg-slate-100 px-3 py-2 font-mono text-[11px] font-bold uppercase text-slate-600">
                  Actual: Normal
                </div>
                <div className="rounded-xl border-2 border-emerald-300 bg-emerald-50 p-4 text-emerald-950">
                  <div className="font-mono text-[11px] font-bold uppercase tracking-wider text-emerald-700">
                    True Negative (TN)
                  </div>
                  <div className="mt-1 font-mono text-3xl font-bold tabular-nums">{cmTn}</div>
                  <div className="mt-1 font-mono text-[11px] tabular-nums text-emerald-800">
                    {((cmTn / cmActualNorm) * 100).toFixed(1)}% of Normal ·{" "}
                    {((cmTn / cmTotal) * 100).toFixed(1)}% total
                  </div>
                </div>
                <div className="rounded-xl border border-amber-300 bg-amber-50 p-4 text-amber-950">
                  <div className="font-mono text-[11px] font-bold uppercase tracking-wider text-amber-700">
                    False Positive (FP)
                  </div>
                  <div className="mt-1 font-mono text-3xl font-bold tabular-nums">{cmFp}</div>
                  <div className="mt-1 font-mono text-[11px] tabular-nums text-amber-800">
                    {((cmFp / cmActualNorm) * 100).toFixed(1)}% false alarm ·{" "}
                    {((cmFp / cmTotal) * 100).toFixed(1)}% total
                  </div>
                </div>

                {/* Actual Anomalous Row */}
                <div className="flex items-center justify-end rounded-lg bg-slate-100 px-3 py-2 font-mono text-[11px] font-bold uppercase text-slate-600">
                  Actual: Anomalous
                </div>
                <div className="rounded-xl border-2 border-rose-300 bg-rose-50 p-4 text-rose-950">
                  <div className="font-mono text-[11px] font-bold uppercase tracking-wider text-rose-700">
                    False Negative (FN)
                  </div>
                  <div className="mt-1 font-mono text-3xl font-bold tabular-nums">{cmFn}</div>
                  <div className="mt-1 font-mono text-[11px] tabular-nums text-rose-800">
                    {((cmFn / cmActualAnom) * 100).toFixed(1)}% escaped ·{" "}
                    {((cmFn / cmTotal) * 100).toFixed(1)}% total
                  </div>
                </div>
                <div className="rounded-xl border-2 border-sky-300 bg-sky-50 p-4 text-sky-950">
                  <div className="font-mono text-[11px] font-bold uppercase tracking-wider text-sky-700">
                    True Positive (TP)
                  </div>
                  <div className="mt-1 font-mono text-3xl font-bold tabular-nums">{cmTp}</div>
                  <div className="mt-1 font-mono text-[11px] tabular-nums text-sky-800">
                    {((cmTp / cmActualAnom) * 100).toFixed(1)}% recall ·{" "}
                    {((cmTp / cmTotal) * 100).toFixed(1)}% total
                  </div>
                </div>
              </div>
            </div>

            {/* Derived Statistics Breakdown */}
            <div className="grid grid-cols-2 gap-3 rounded-xl border border-slate-200 bg-slate-50/80 p-4 text-xs lg:col-span-5">
              <div>
                <div className="text-[11px] text-slate-500">Accuracy</div>
                <div className="mt-0.5 font-mono text-lg font-bold tabular-nums text-slate-950">
                  {fmtPct(selectedCmRow.accuracy, 2)}
                </div>
              </div>
              <div>
                <div className="text-[11px] text-slate-500">Balanced Accuracy</div>
                <div className="mt-0.5 font-mono text-lg font-bold tabular-nums text-slate-950">
                  {fmtPct(selectedCmRow.balanced_accuracy, 2)}
                </div>
              </div>
              <div>
                <div className="text-[11px] text-slate-500">Specificity (TNR)</div>
                <div className="mt-0.5 font-mono text-base font-bold tabular-nums text-emerald-700">
                  {fmtPct(selectedCmRow.specificity, 2)}
                </div>
              </div>
              <div>
                <div className="text-[11px] text-slate-500">Sensitivity / Recall (TPR)</div>
                <div className="mt-0.5 font-mono text-base font-bold tabular-nums text-sky-700">
                  {fmtPct(selectedCmRow.recall, 2)}
                </div>
              </div>
              <div>
                <div className="text-[11px] text-slate-500">F1 Score</div>
                <div className="mt-0.5 font-mono text-base font-bold tabular-nums text-slate-900">
                  {fmtMetric(selectedCmRow.f1_score, 4)}
                </div>
              </div>
              <div>
                <div className="text-[11px] text-slate-500">Matthews Corr. (MCC)</div>
                <div className="mt-0.5 font-mono text-base font-bold tabular-nums text-slate-900">
                  {fmtMetric(selectedCmRow.mcc, 4)}
                </div>
              </div>
              <div className="col-span-2 border-t border-slate-200 pt-2 font-mono text-[11px] tabular-nums text-slate-600">
                Sample Support: {cmTotal} PCBs ({cmActualNorm} Normal · {cmActualAnom} Anomalous)
              </div>
            </div>
          </div>
        ) : (
          <div className="rounded-xl border border-slate-200 bg-slate-50 p-6 text-center text-xs text-slate-500">
            Confusion matrix counts unavailable for {cmModel} / {cmSubset}.
          </div>
        )}
      </section>

      {/* Interactive Recharts Row */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        {/* EfficientAD Training Loss Curves */}
        <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="flex items-center gap-1.5 text-sm font-bold text-slate-900">
                <BarChart3 className="h-4 w-4 text-sky-700" aria-hidden="true" />
                <span>EfficientAD 20-Epoch Training Loss Curves</span>
              </h2>
              <p className="text-xs text-slate-500">
                Backpropagation convergence across Student-Teacher &amp; Autoencoder losses
              </p>
            </div>
            <div>
              <label htmlFor={`${uid}-loss-subset`} className="sr-only">
                Select PCB subset for training loss
              </label>
              <select
                id={`${uid}-loss-subset`}
                value={lossSubset}
                onChange={(e) => setLossSubset(e.target.value)}
                className="rounded-lg border border-slate-300 bg-white px-2.5 py-1 font-mono text-xs font-semibold text-slate-800"
              >
                <option value="pcb1">PCB1</option>
                <option value="pcb2">PCB2</option>
                <option value="pcb3">PCB3</option>
                <option value="pcb4">PCB4</option>
              </select>
            </div>
          </div>

          <div className="h-72 w-full">
            {lossSeries.length === 0 ? (
              <div className="flex h-full items-center justify-center text-xs text-slate-500">
                No training loss series available for {lossSubset.toUpperCase()}.
              </div>
            ) : (
              <ResponsiveContainer width="100%" height="100%" minWidth={0}>
                <LineChart data={lossSeries} margin={{ top: 8, right: 16, left: 0, bottom: 4 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                  <XAxis dataKey="epoch" tick={{ fontSize: 11 }} />
                  <YAxis tick={{ fontSize: 11 }} />
                  <Tooltip />
                  <Legend wrapperStyle={{ fontSize: 11 }} />
                  <Line
                    type="monotone"
                    dataKey="train_loss"
                    name="Total Loss"
                    stroke="#0f172a"
                    strokeWidth={2.2}
                    dot={false}
                  />
                  <Line
                    type="monotone"
                    dataKey="train_st"
                    name="Student-Teacher"
                    stroke="#0284c7"
                    strokeWidth={1.8}
                    dot={false}
                  />
                  <Line
                    type="monotone"
                    dataKey="train_ae"
                    name="Autoencoder"
                    stroke="#d97706"
                    strokeWidth={1.8}
                    dot={false}
                  />
                  <Line
                    type="monotone"
                    dataKey="train_stae"
                    name="ST-AE Consistency"
                    stroke="#059669"
                    strokeWidth={1.8}
                    dot={false}
                  />
                </LineChart>
              </ResponsiveContainer>
            )}
          </div>
        </section>

        {/* Risk-Coverage Selective Prediction Chart */}
        <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="flex items-center gap-1.5 text-sm font-bold text-slate-900">
                <TrendingDown className="h-4 w-4 text-emerald-700" aria-hidden="true" />
                <span>Selective Prediction Risk-Coverage (0%–40%)</span>
              </h2>
              <p className="text-xs text-slate-500">
                FAR &amp; FRR reduction under 100% ideal vs. 95% realistic human inspection
              </p>
            </div>
            <div className="flex items-center gap-2">
              <select
                aria-label="Risk-Coverage metric"
                value={rcMetric}
                onChange={(e) => setRcMetric(e.target.value)}
                className="rounded-lg border border-slate-300 bg-white px-2.5 py-1 font-mono text-xs font-semibold text-slate-800"
              >
                <option value="far">FAR (%)</option>
                <option value="frr">FRR (%)</option>
              </select>
              <select
                aria-label="Risk-Coverage subset"
                value={rcSubset}
                onChange={(e) => setRcSubset(e.target.value)}
                className="rounded-lg border border-slate-300 bg-white px-2.5 py-1 font-mono text-xs font-semibold text-slate-800"
              >
                <option value="overall_pooled">Overall Pooled</option>
                <option value="pcb1">PCB1</option>
                <option value="pcb2">PCB2</option>
                <option value="pcb3">PCB3</option>
                <option value="pcb4">PCB4</option>
              </select>
            </div>
          </div>

          <div className="h-72 w-full">
            {riskCoverageSeries.length === 0 ? (
              <div className="flex h-full items-center justify-center text-xs text-slate-500">
                No risk-coverage data available for {rcSubset}.
              </div>
            ) : (
              <ResponsiveContainer width="100%" height="100%" minWidth={0}>
                <LineChart
                  data={riskCoverageSeries}
                  margin={{ top: 8, right: 16, left: 0, bottom: 4 }}
                >
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                  <XAxis dataKey="targetPct" tick={{ fontSize: 11 }} />
                  <YAxis unit="%" tick={{ fontSize: 11 }} />
                  <Tooltip formatter={(val) => (val == null ? "—" : `${val}%`)} />
                  <Legend wrapperStyle={{ fontSize: 11 }} />
                  <Line
                    type="monotone"
                    dataKey="ead_direct"
                    name="EfficientAD Direct AI"
                    stroke="#94a3b8"
                    strokeDasharray="5 5"
                    dot={false}
                  />
                  <Line
                    type="monotone"
                    dataKey="ead_h100"
                    name="EfficientAD Triage (100% Human)"
                    stroke="#0284c7"
                    strokeWidth={2.2}
                  />
                  <Line
                    type="monotone"
                    dataKey="ead_h95"
                    name="EfficientAD Triage (95% Human)"
                    stroke="#38bdf8"
                    strokeDasharray="3 3"
                    strokeWidth={2}
                  />
                  <Line
                    type="monotone"
                    dataKey="pc_h100"
                    name="PatchCore Triage (100% Human)"
                    stroke="#d97706"
                    strokeWidth={1.8}
                  />
                  <Line
                    type="monotone"
                    dataKey="pc_h95"
                    name="PatchCore Triage (95% Human)"
                    stroke="#f59e0b"
                    strokeDasharray="3 3"
                    strokeWidth={1.8}
                  />
                </LineChart>
              </ResponsiveContainer>
            )}
          </div>
        </section>
      </div>

      {/* Phase 2 Static Figures Gallery */}
      <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-bold text-slate-900">
              Phase 2 Experimental Figures Gallery ({filteredFigures.length})
            </h2>
            <p className="text-xs text-slate-500">
              Loss curves, confusion matrices, qualitative defect heatmaps, and VisA dataset mask audits
            </p>
          </div>
          <div
            className="flex flex-wrap gap-1.5"
            role="group"
            aria-label="Filter figures by category"
          >
            {[
              { id: "all", label: "All Figures" },
              { id: "evaluation", label: "Loss Curves & Evaluation" },
              { id: "heatmaps", label: "Qualitative Defect Heatmaps" },
              { id: "dataset", label: "Dataset Audits" },
            ].map((cat) => (
              <button
                key={cat.id}
                type="button"
                aria-pressed={figFilter === cat.id}
                onClick={() => setFigFilter(cat.id)}
                className={`rounded-lg border px-3 py-1.5 text-xs font-semibold transition ${
                  figFilter === cat.id
                    ? "border-slate-900 bg-slate-900 text-white"
                    : "border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100"
                }`}
              >
                {cat.label}
              </button>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {filteredFigures.map((fig) => (
            <figure
              key={fig.filename}
              className="overflow-hidden rounded-xl border border-slate-200 bg-slate-50 transition hover:border-sky-300"
            >
              <div className="flex items-center justify-between gap-2 border-b border-slate-200 bg-white px-3 py-2">
                <figcaption className="truncate text-xs font-semibold text-slate-800">
                  {fig.title}
                </figcaption>
                <button
                  type="button"
                  onClick={() => openLightbox(fig)}
                  aria-label={`Open full view of ${fig.title}`}
                  className="inline-flex shrink-0 items-center gap-1 text-xs font-semibold text-sky-700 hover:underline"
                >
                  <Maximize2 className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Expand</span>
                </button>
              </div>
              <img
                src={resolveAssetUrl(fig.url)}
                alt={fig.title}
                loading="lazy"
                className="aspect-video w-full cursor-zoom-in bg-white object-contain p-2"
                onClick={() => openLightbox(fig)}
              />
            </figure>
          ))}
        </div>
      </section>

      <dialog
        ref={lightboxRef}
        closedby="any"
        aria-labelledby={`${uid}-lightbox-title`}
        className="m-auto max-h-[92vh] max-w-5xl rounded-2xl border border-slate-200 bg-white p-4 shadow-2xl"
      >
        {lightboxFig && (
          <div className="space-y-3">
            <div className="flex items-center justify-between gap-4">
              <h1 id={`${uid}-lightbox-title`} className="text-sm font-bold text-slate-900">
                {lightboxFig.title}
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
              src={resolveAssetUrl(lightboxFig.url)}
              alt={lightboxFig.title}
              className="max-h-[80vh] w-full rounded-xl bg-white object-contain"
            />
          </div>
        )}
      </dialog>
    </div>
  );
}
