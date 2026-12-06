import { useEffect, useId, useRef } from "react";
import { CheckCircle2, Printer, ShieldCheck, X } from "lucide-react";
import { resolveAssetUrl } from "../api";

function CertificateDocument({ inspection, verifyResult }) {
  if (!inspection) return null;

  const stage1 = inspection.blockchain_records?.find((r) => r.stage === "INFERENCE");
  const stage2 = inspection.blockchain_records?.find((r) => r.stage === "DECISION");

  return (
    <article className="mx-auto max-w-4xl bg-white p-6 text-slate-900 print:max-w-none print:p-0">
      {/* Certificate Header */}
      <header className="flex flex-wrap items-start justify-between gap-4 border-b-2 border-slate-900 pb-4">
        <div>
          <div className="font-mono text-[11px] font-bold uppercase tracking-widest text-sky-700">
            Industrial Metrology &amp; Blockchain Provenance Record
          </div>
          <h2 className="mt-1 text-xl font-bold tracking-tight text-slate-950">
            PCB Receiving Quality Inspection Certificate
          </h2>
          <p className="mt-0.5 font-mono text-xs text-slate-600">
            Certificate / Inspection ID: <strong className="text-slate-900">{inspection.inspection_id}</strong>
          </p>
        </div>
        <div className="text-right">
          <div className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-slate-50 px-3 py-1.5 font-mono text-xs font-bold text-slate-900">
            <ShieldCheck className="h-4 w-4 text-sky-700" aria-hidden="true" />
            <span>STATUS: {inspection.status}</span>
          </div>
          <div className="mt-1.5 font-mono text-[11px] text-slate-500">
            Issued: {inspection.created_at ? new Date(inspection.created_at).toLocaleString() : "—"}
          </div>
        </div>
      </header>

      {/* Product, Shipment & Inference Telemetry */}
      <section className="mt-4 grid grid-cols-2 gap-3 rounded-xl border border-slate-200 bg-slate-50/70 p-4 text-xs sm:grid-cols-4">
        <div>
          <div className="text-[11px] text-slate-500">Shipment ID</div>
          <div className="mt-0.5 font-mono font-bold text-slate-900">{inspection.shipment_id}</div>
        </div>
        <div>
          <div className="text-[11px] text-slate-500">Product Profile</div>
          <div className="mt-0.5 font-mono font-bold text-slate-900">
            {inspection.product_id} ({inspection.pcb_subset.toUpperCase()})
          </div>
        </div>
        <div>
          <div className="text-[11px] text-slate-500">Model / Policy</div>
          <div className="mt-0.5 font-mono font-semibold text-slate-900">
            {inspection.model_version} · {inspection.policy_version}
          </div>
        </div>
        <div>
          <div className="text-[11px] text-slate-500">Inference Latency</div>
          <div className="mt-0.5 font-mono font-semibold tabular-nums text-slate-900">
            {Number.isFinite(Number(inspection.inference_ms))
              ? `${Number(inspection.inference_ms).toFixed(2)} ms`
              : "—"}
          </div>
        </div>

        <div>
          <div className="text-[11px] text-slate-500">Anomaly Score</div>
          <div className="mt-0.5 font-mono text-sm font-bold tabular-nums text-slate-950">
            {Number.isFinite(Number(inspection.anomaly_score))
              ? Number(inspection.anomaly_score).toFixed(4)
              : "—"}
          </div>
        </div>
        <div>
          <div className="text-[11px] text-slate-500">Calibrated T_low / T_high</div>
          <div className="mt-0.5 font-mono tabular-nums text-slate-800">
            {inspection.t_low != null ? Number(inspection.t_low).toFixed(4) : "—"} /{" "}
            {inspection.t_high != null ? Number(inspection.t_high).toFixed(4) : "—"}
          </div>
        </div>
        <div className="col-span-2">
          <div className="text-[11px] text-slate-500">AI Selective-Prediction Triage</div>
          <div className="mt-0.5 font-mono font-bold text-slate-900">
            {inspection.ai_recommendation}
          </div>
        </div>
      </section>

      {/* PCB Visual Evidence */}
      <section className="mt-4 grid grid-cols-2 gap-4">
        <figure className="overflow-hidden rounded-xl border border-slate-200">
          <figcaption className="border-b border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-700">
            Original Receiving PCB Image
          </figcaption>
          <img
            src={resolveAssetUrl(inspection.image_url)}
            alt={`Original PCB for ${inspection.inspection_id}`}
            className="aspect-square max-h-60 w-full bg-slate-950 object-contain"
          />
        </figure>
        <figure className="overflow-hidden rounded-xl border border-slate-200">
          <figcaption className="border-b border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-700">
            EfficientAD Defect Localization Heatmap
          </figcaption>
          <img
            src={resolveAssetUrl(inspection.heatmap_url)}
            alt={`Defect heatmap for ${inspection.inspection_id}`}
            className="aspect-square max-h-60 w-full bg-slate-950 object-contain"
          />
        </figure>
      </section>

      {/* Human Sign-Off */}
      <section className="mt-4 rounded-xl border border-slate-200 p-4 text-xs">
        <h3 className="font-mono text-[11px] font-bold uppercase tracking-wider text-slate-600">
          Human-in-the-Loop QA Sign-Off
        </h3>
        {inspection.human_decision ? (
          <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-3">
            <div>
              <span className="text-slate-500">Final Decision: </span>
              <strong className="font-mono text-slate-950">
                {inspection.human_decision.final_decision}
              </strong>
            </div>
            <div>
              <span className="text-slate-500">Inspector ID: </span>
              <span className="font-mono font-semibold text-slate-900">
                {inspection.human_decision.inspector_id}
              </span>
            </div>
            <div>
              <span className="text-slate-500">Signed At: </span>
              <span className="font-mono text-slate-700">
                {inspection.human_decision.decided_at
                  ? new Date(inspection.human_decision.decided_at).toLocaleString()
                  : "—"}
              </span>
            </div>
            <div className="sm:col-span-3">
              <span className="text-slate-500">Inspector Comments: </span>
              <span className="text-slate-900">
                {inspection.human_decision.comments || "No comments recorded."}
              </span>
            </div>
            <div className="sm:col-span-3">
              <span className="text-slate-500">Decision Hash: </span>
              <span className="break-all font-mono text-[11px] text-slate-800">
                {inspection.human_decision.decision_hash}
              </span>
            </div>
          </div>
        ) : (
          <p className="mt-1.5 text-slate-500">Pending human inspector sign-off.</p>
        )}
      </section>

      {/* Cryptographic & Blockchain Provenance */}
      <section className="mt-4 rounded-xl border border-slate-200 p-4 text-xs">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="font-mono text-[11px] font-bold uppercase tracking-wider text-slate-600">
            Cryptographic Hash &amp; On-Chain Provenance Ledger
          </h3>
          {verifyResult && (
            <span
              className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 font-mono text-[11px] font-bold ${
                verifyResult.verdict === "VERIFIED"
                  ? "bg-emerald-100 text-emerald-800"
                  : "bg-rose-100 text-rose-800"
              }`}
            >
              <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
              <span>Audit Verdict: {verifyResult.verdict}</span>
            </span>
          )}
        </div>

        <dl className="mt-2.5 space-y-2 font-mono text-[11px]">
          <div>
            <dt className="text-slate-500">Canonical SHA-256 Evidence Hash</dt>
            <dd className="break-all font-semibold text-slate-950">{inspection.evidence_hash}</dd>
          </div>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <div className="rounded-lg bg-slate-50 p-2.5">
              <dt className="font-sans font-semibold text-slate-700">
                Stage 1: AI Inference Lock ({stage1?.status || "N/A"})
              </dt>
              <dd className="mt-1 break-all text-slate-800">
                Tx: {stage1?.tx_hash || "Not anchored on-chain"}
              </dd>
              <dd className="mt-0.5 text-slate-500">
                Block: {stage1?.block_number != null ? `#${stage1.block_number}` : "—"}
              </dd>
            </div>
            <div className="rounded-lg bg-slate-50 p-2.5">
              <dt className="font-sans font-semibold text-slate-700">
                Stage 2: Human Decision Lock ({stage2?.status || "PENDING"})
              </dt>
              <dd className="mt-1 break-all text-slate-800">
                Tx: {stage2?.tx_hash || "Not yet recorded"}
              </dd>
              <dd className="mt-0.5 text-slate-500">
                Block: {stage2?.block_number != null ? `#${stage2.block_number}` : "—"}
              </dd>
            </div>
          </div>
          {(stage1?.contract_address || stage2?.contract_address) && (
            <div>
              <dt className="text-slate-500">Smart Contract Address (InspectionProvenance)</dt>
              <dd className="break-all text-slate-800">
                {stage1?.contract_address || stage2?.contract_address}
              </dd>
            </div>
          )}
        </dl>
      </section>

      <footer className="mt-4 flex items-center justify-between border-t border-slate-200 pt-3 font-mono text-[10px] text-slate-500">
        <span>Generated by PCB Warehouse Inspection &amp; Provenance Platform</span>
        <span>Printed {new Date().toLocaleString()}</span>
      </footer>
    </article>
  );
}

export default function InspectionCertificateModal({
  open,
  inspection,
  verifyResult,
  onClose,
}) {
  const uid = useId();
  const dialogRef = useRef(null);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return undefined;
    if (open && !dialog.open) {
      dialog.showModal();
    } else if (!open && dialog.open) {
      dialog.close();
    }
    return undefined;
  }, [open]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return undefined;
    const handleClose = () => {
      dialog.returnValue = "";
      onClose?.();
    };
    dialog.addEventListener("close", handleClose);
    return () => dialog.removeEventListener("close", handleClose);
  }, [onClose]);

  return (
    <>
      <dialog
        ref={dialogRef}
        closedby="any"
        aria-labelledby={`${uid}-cert-title`}
        className="no-print m-auto max-h-[92vh] w-[min(96vw,58rem)] rounded-2xl border border-slate-200 bg-white p-0 shadow-2xl"
      >
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 bg-slate-950 px-5 py-3 text-white">
          <div>
            <h1 id={`${uid}-cert-title`} className="text-sm font-bold">
              QA Provenance Certificate Preview
            </h1>
            <p className="font-mono text-[11px] text-slate-400">
              {inspection?.inspection_id}
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              autofocus
              onClick={() => window.print()}
              className="inline-flex min-h-8 items-center gap-1.5 rounded-lg bg-sky-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-sky-500"
            >
              <Printer className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Print / Save as PDF</span>
            </button>
            <form method="dialog">
              <button
                type="submit"
                className="inline-flex min-h-8 items-center gap-1 rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-xs font-semibold text-slate-200 hover:bg-slate-800"
              >
                <X className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Close</span>
              </button>
            </form>
          </div>
        </div>
        <div className="max-h-[78vh] overflow-y-auto p-6">
          <CertificateDocument inspection={inspection} verifyResult={verifyResult} />
        </div>
      </dialog>

      {/* Dedicated print-only full-page sheet rendered outside .no-print */}
      {inspection && (
        <div className="print-only-sheet hidden">
          <CertificateDocument inspection={inspection} verifyResult={verifyResult} />
        </div>
      )}
    </>
  );
}
