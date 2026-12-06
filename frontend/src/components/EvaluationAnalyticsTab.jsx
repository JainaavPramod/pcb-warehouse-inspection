import { useEffect, useId, useMemo, useRef, useState } from "react";
import {
  BarChart3,
  HardDrive,
  Image as ImageIcon,
  Maximize2,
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

export default function EvaluationAnalyticsTab() {
  const uid = useId();
  const lightboxRef = useRef(null);

  const [evalData, setEvalData] = useState(null);
  const [figures, setFigures] = useState([]);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState("");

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

  const macroRows = useMemo(() => {
    const rows = evalData?.model_comparison || [];
    return {
      efficientad: rows.find((r) => r.model === "EfficientAD" && r.subset === "overall_macro"),
      patchcore: rows.find((r) => r.model === "PatchCore" && r.subset === "overall_macro"),
    };
  }, [evalData]);

  const lossSeries = useMemo(() => {
    const rows = evalData?.training_losses || [];
    return rows
      .filter((r) => r.subset === lossSubset)
      .sort((a, b) => Number(a.epoch) - Number(b.epoch))
      .map((r) => ({
        epoch: Number(r.epoch),
        train_loss: Number(r.train_loss?.toFixed(4) ?? 0),
        train_st: Number(r.train_st?.toFixed(4) ?? 0),
        train_ae: Number(r.train_ae?.toFixed(4) ?? 0),
        train_stae: Number(r.train_stae?.toFixed(4) ?? 0),
      }));
  }, [evalData, lossSubset]);

  const riskCoverageSeries = useMemo(() => {
    const rows = (evalData?.risk_coverage || []).filter((r) => r.subset === rcSubset);
    const byCov = new Map();
    for (const row of rows) {
      const covPct = Math.round(Number(row.target_coverage) * 100);
      if (!byCov.has(covPct)) {
        byCov.set(covPct, { targetPct: `${covPct}%`, coverageNum: covPct });
      }
      const entry = byCov.get(covPct);
      const prefix = row.model === "EfficientAD" ? "ead" : "pc";
      if (rcMetric === "far") {
        entry[`${prefix}_direct`] = Number((Number(row.direct_ai_far) * 100).toFixed(2));
        entry[`${prefix}_h100`] = Number((Number(row.triage_human100_far) * 100).toFixed(2));
        entry[`${prefix}_h95`] = Number((Number(row.triage_human95_far_mean) * 100).toFixed(2));
      } else {
        entry[`${prefix}_direct`] = Number((Number(row.direct_ai_frr) * 100).toFixed(2));
        entry[`${prefix}_h100`] = Number((Number(row.triage_human100_frr) * 100).toFixed(2));
        entry[`${prefix}_h95`] = Number((Number(row.triage_human95_frr_mean) * 100).toFixed(2));
      }
    }
    return Array.from(byCov.values()).sort((a, b) => a.coverageNum - b.coverageNum);
  }, [evalData, rcSubset, rcMetric]);

  const filteredFigures = useMemo(() => {
    if (figFilter === "all") return figures;
    return figures.filter((f) => f.category === figFilter);
  }, [figures, figFilter]);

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

  return (
    <div className="space-y-6">
      {/* Macro KPI Cards */}
      <section aria-label="Macro model comparison summary" className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs">
          <div className="flex items-center justify-between text-xs font-semibold text-slate-500">
            <span>Image AUROC (Macro)</span>
            <BarChart3 className="h-4 w-4 text-sky-600" aria-hidden="true" />
          </div>
          <div className="mt-2 font-mono text-2xl font-bold text-slate-900">
            {ead ? ead.image_auroc.toFixed(4) : "—"}
          </div>
          <div className="mt-1 text-xs text-slate-500">
            EfficientAD vs PatchCore ({pc ? pc.image_auroc.toFixed(4) : "—"})
          </div>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs">
          <div className="flex items-center justify-between text-xs font-semibold text-slate-500">
            <span>Pixel AUROC (Macro)</span>
            <ImageIcon className="h-4 w-4 text-emerald-600" aria-hidden="true" />
          </div>
          <div className="mt-2 font-mono text-2xl font-bold text-slate-900">
            {ead ? ead.pixel_auroc.toFixed(4) : "—"}
          </div>
          <div className="mt-1 text-xs text-slate-500">
            PatchCore baseline: {pc ? pc.pixel_auroc.toFixed(4) : "—"}
          </div>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs">
          <div className="flex items-center justify-between text-xs font-semibold text-slate-500">
            <span>Inference Latency</span>
            <Zap className="h-4 w-4 text-amber-600" aria-hidden="true" />
          </div>
          <div className="mt-2 font-mono text-2xl font-bold text-slate-900">
            {ead ? `${ead.avg_inference_ms.toFixed(2)} ms` : "—"}
          </div>
          <div className="mt-1 text-xs text-emerald-700 font-medium">
            2.4× faster than PatchCore ({pc ? `${pc.avg_inference_ms.toFixed(1)} ms` : "—"})
          </div>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs">
          <div className="flex items-center justify-between text-xs font-semibold text-slate-500">
            <span>Checkpoint Footprint</span>
            <HardDrive className="h-4 w-4 text-indigo-600" aria-hidden="true" />
          </div>
          <div className="mt-2 font-mono text-2xl font-bold text-slate-900">
            {ead ? `${ead.model_disk_mb.toFixed(1)} MB` : "—"}
          </div>
          <div className="mt-1 text-xs text-emerald-700 font-medium">
            8.9× smaller than PatchCore ({pc ? `${pc.model_disk_mb.toFixed(1)} MB` : "—"})
          </div>
        </div>
      </section>

      {/* Per-Subset Model Comparison Table */}
      <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
        <h2 id={`${uid}-cmp-cap`} className="mb-3 text-base font-bold text-slate-900">
          EfficientAD vs. PatchCore Benchmark (70% Held-Out VisA PCB Test Split)
        </h2>
        <div tabIndex={0} role="region" aria-labelledby={`${uid}-cmp-cap`} className="overflow-x-auto">
          <table className="min-w-full border-separate border-spacing-0 text-left text-xs">
            <caption className="sr-only">Model comparison metrics across PCB1 through PCB4</caption>
            <thead className="bg-slate-100 text-[11px] font-bold uppercase tracking-wider text-slate-600">
              <tr>
                <th scope="col" className="border-b border-slate-200 px-3 py-2.5">Model</th>
                <th scope="col" className="border-b border-slate-200 px-3 py-2.5">Subset</th>
                <th scope="col" className="border-b border-slate-200 px-3 py-2.5 text-right">Img AUROC</th>
                <th scope="col" className="border-b border-slate-200 px-3 py-2.5 text-right">F1-Score</th>
                <th scope="col" className="border-b border-slate-200 px-3 py-2.5 text-right">Pix AUROC</th>
                <th scope="col" className="border-b border-slate-200 px-3 py-2.5 text-right">Pix Dice</th>
                <th scope="col" className="border-b border-slate-200 px-3 py-2.5 text-right">FAR</th>
                <th scope="col" className="border-b border-slate-200 px-3 py-2.5 text-right">FRR</th>
                <th scope="col" className="border-b border-slate-200 px-3 py-2.5 text-right">Latency (ms)</th>
                <th scope="col" className="border-b border-slate-200 px-3 py-2.5 text-right">Disk (MB)</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {(evalData?.model_comparison || []).map((row) => {
                const isMacro = row.subset === "overall_macro";
                return (
                  <tr
                    key={`${row.model}-${row.subset}`}
                    className={isMacro ? "bg-sky-50/70 font-semibold" : "hover:bg-slate-50"}
                  >
                    <th scope="row" className="px-3 py-2 font-semibold text-slate-900">
                      {row.model}
                    </th>
                    <td className="px-3 py-2 font-mono uppercase text-slate-700">{row.subset}</td>
                    <td className="px-3 py-2 text-right font-mono">{row.image_auroc?.toFixed(4)}</td>
                    <td className="px-3 py-2 text-right font-mono">{row.f1_score?.toFixed(4)}</td>
                    <td className="px-3 py-2 text-right font-mono">{row.pixel_auroc?.toFixed(4)}</td>
                    <td className="px-3 py-2 text-right font-mono">{row.pixel_dice?.toFixed(4)}</td>
                    <td className="px-3 py-2 text-right font-mono">{row.far?.toFixed(4)}</td>
                    <td className="px-3 py-2 text-right font-mono">{row.frr?.toFixed(4)}</td>
                    <td className="px-3 py-2 text-right font-mono">{row.avg_inference_ms?.toFixed(2)}</td>
                    <td className="px-3 py-2 text-right font-mono">{row.model_disk_mb?.toFixed(2)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      {/* Interactive Recharts Row */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        {/* EfficientAD Training Loss Curves */}
        <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-bold text-slate-900">
                EfficientAD 20-Epoch Training Loss Curves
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
                className="rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs font-semibold text-slate-800"
              >
                <option value="pcb1">PCB1</option>
                <option value="pcb2">PCB2</option>
                <option value="pcb3">PCB3</option>
                <option value="pcb4">PCB4</option>
              </select>
            </div>
          </div>

          <div className="h-72 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={lossSeries} margin={{ top: 8, right: 16, left: 0, bottom: 4 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                <XAxis dataKey="epoch" tick={{ fontSize: 11 }} />
                <YAxis tick={{ fontSize: 11 }} />
                <Tooltip />
                <Legend wrapperStyle={{ fontSize: 11 }} />
                <Line type="monotone" dataKey="train_loss" name="Total Loss" stroke="#0f172a" strokeWidth={2.2} dot={false} />
                <Line type="monotone" dataKey="train_st" name="Student-Teacher" stroke="#2563eb" strokeWidth={1.8} dot={false} />
                <Line type="monotone" dataKey="train_ae" name="Autoencoder" stroke="#d97706" strokeWidth={1.8} dot={false} />
                <Line type="monotone" dataKey="train_stae" name="ST-AE Consistency" stroke="#059669" strokeWidth={1.8} dot={false} />
              </LineChart>
            </ResponsiveContainer>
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
                Escaped defect rate (FAR) &amp; false alarm rate (FRR) vs. human review coverage
              </p>
            </div>
            <div className="flex items-center gap-2">
              <select
                aria-label="Risk-Coverage metric"
                value={rcMetric}
                onChange={(e) => setRcMetric(e.target.value)}
                className="rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs font-semibold text-slate-800"
              >
                <option value="far">FAR (%)</option>
                <option value="frr">FRR (%)</option>
              </select>
              <select
                aria-label="Risk-Coverage subset"
                value={rcSubset}
                onChange={(e) => setRcSubset(e.target.value)}
                className="rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs font-semibold text-slate-800"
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
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={riskCoverageSeries} margin={{ top: 8, right: 16, left: 0, bottom: 4 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                <XAxis dataKey="targetPct" tick={{ fontSize: 11 }} />
                <YAxis unit="%" tick={{ fontSize: 11 }} />
                <Tooltip formatter={(val) => `${val}%`} />
                <Legend wrapperStyle={{ fontSize: 11 }} />
                <Line type="monotone" dataKey="ead_direct" name="EfficientAD Direct AI" stroke="#94a3b8" strokeDasharray="5 5" dot={false} />
                <Line type="monotone" dataKey="ead_h100" name="EfficientAD Triage (100% Human)" stroke="#2563eb" strokeWidth={2.2} />
                <Line type="monotone" dataKey="ead_h95" name="EfficientAD Triage (95% Human)" stroke="#0284c7" strokeDasharray="3 3" strokeWidth={2} />
                <Line type="monotone" dataKey="pc_h100" name="PatchCore Triage (100% Human)" stroke="#d97706" strokeWidth={1.8} />
                <Line type="monotone" dataKey="pc_h95" name="PatchCore Triage (95% Human)" stroke="#f59e0b" strokeDasharray="3 3" strokeWidth={1.8} />
              </LineChart>
            </ResponsiveContainer>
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
              Static evaluation plots, confusion matrices, and qualitative localization overlays
            </p>
          </div>
          <div className="flex flex-wrap gap-1.5" role="group" aria-label="Filter figures by category">
            {[
              { id: "all", label: "All Figures" },
              { id: "evaluation", label: "Evaluation & Curves" },
              { id: "heatmaps", label: "Qualitative Heatmaps" },
              { id: "dataset", label: "Dataset Mask Audit" },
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
              className="overflow-hidden rounded-xl border border-slate-200 bg-slate-50"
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
                className="aspect-video w-full bg-white object-contain p-2"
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
