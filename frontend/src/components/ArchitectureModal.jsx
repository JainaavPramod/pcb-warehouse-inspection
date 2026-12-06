import { useEffect, useId, useRef } from "react";
import {
  ArrowRight,
  Cpu,
  FileCheck2,
  GitBranch,
  Layers,
  Lock,
  ScanLine,
  ShieldCheck,
  UserCheck,
  X,
} from "lucide-react";

const PIPELINE_STAGES = [
  {
    step: "01",
    title: "VisA 256×256 RGB",
    subtitle: "Deterministic Ingestion",
    detail:
      "Incoming board photo resized bilinearly to 256×256 RGB, scaled [0, 1] NCHW float32 tensor. Zero-leakage train/cal/test protocol across PCB1–PCB4.",
    icon: ScanLine,
    tone: "sky",
  },
  {
    step: "02",
    title: "EfficientAD ONNX",
    subtitle: "47.34 ms · 71.72 MB",
    detail:
      "Distilled Student-Teacher + Autoencoder model running on CPUExecutionProvider. Outputs image-level anomaly score + 256×256 pixel defect localization map.",
    icon: Cpu,
    tone: "indigo",
  },
  {
    step: "03",
    title: "3-Zone Calibrated Triage",
    subtitle: "Selective Prediction [T_low, T_high]",
    detail:
      "Calibrated on held-out 30% validation split: score < T_low -> Auto-Accept; T_low <= score <= T_high -> Human Review; score > T_high -> Hold/Reject.",
    icon: Layers,
    tone: "amber",
  },
  {
    step: "04",
    title: "Stage 1 On-Chain Lock",
    subtitle: "registerInspection()",
    detail:
      "Canonical SHA-256 hash of raw image bytes + deterministic inspection metadata anchored immediately to InspectionProvenance.sol before human review.",
    icon: Lock,
    tone: "emerald",
  },
  {
    step: "05",
    title: "Human-in-the-Loop",
    subtitle: "Interactive Heatmap Sign-Off",
    detail:
      "QA engineer inspects original PCB vs. blended defect heatmap and threshold mask, then records ACCEPT, HOLD, or REJECT with inspector ID & notes.",
    icon: UserCheck,
    tone: "violet",
  },
  {
    step: "06",
    title: "Stage 2 Final Decision",
    subtitle: "recordFinalDecision()",
    detail:
      "Decision hash anchored immutably on-chain, closing the provenance loop and enabling real-time cryptographic tamper detection (VERIFIED vs TAMPERED).",
    icon: ShieldCheck,
    tone: "emerald",
  },
];

const TONE_MAP = {
  sky: "border-sky-200 bg-sky-50/70 text-sky-900",
  indigo: "border-indigo-200 bg-indigo-50/70 text-indigo-900",
  amber: "border-amber-200 bg-amber-50/70 text-amber-900",
  emerald: "border-emerald-200 bg-emerald-50/70 text-emerald-900",
  violet: "border-violet-200 bg-violet-50/70 text-violet-900",
};

export function attachDialogLightDismiss(dialogEl) {
  if (!dialogEl || "closedBy" in HTMLDialogElement.prototype) return () => {};
  const isOutside = (e) => {
    const r = dialogEl.getBoundingClientRect();
    return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
  };
  let pressedOutside = false;
  const onDown = (e) => {
    pressedOutside = isOutside(e);
  };
  const onUp = (e) => {
    if (pressedOutside && isOutside(e)) dialogEl.close();
  };
  dialogEl.addEventListener("pointerdown", onDown);
  dialogEl.addEventListener("pointerup", onUp);
  return () => {
    dialogEl.removeEventListener("pointerdown", onDown);
    dialogEl.removeEventListener("pointerup", onUp);
  };
}

export default function ArchitectureModal({ open, onClose }) {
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
    const detach = attachDialogLightDismiss(dialog);
    const handleClose = () => {
      dialog.returnValue = "";
      onClose?.();
    };
    dialog.addEventListener("close", handleClose);
    return () => {
      detach();
      dialog.removeEventListener("close", handleClose);
    };
  }, [onClose]);

  return (
    <dialog
      ref={dialogRef}
      closedby="any"
      aria-labelledby={`${uid}-arch-title`}
      className="m-auto max-h-[90vh] w-[min(96vw,64rem)] rounded-2xl border border-slate-200 bg-white p-0 shadow-2xl"
    >
      <div className="border-b border-slate-200 bg-slate-950 px-6 py-4 text-slate-100">
        <div className="flex items-start justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-lg border border-sky-500/30 bg-sky-500/10 text-sky-400">
              <GitBranch className="h-4.5 w-4.5" aria-hidden="true" />
            </div>
            <div>
              <h1 id={`${uid}-arch-title`} className="text-base font-bold tracking-tight text-white">
                End-to-End System Architecture &amp; Inspection Pipeline
              </h1>
              <p className="text-xs text-slate-400">
                EfficientAD ONNX Selective Prediction + Two-Stage Solidity Provenance Ledger
              </p>
            </div>
          </div>
          <form method="dialog">
            <button
              type="submit"
              autofocus
              aria-label="Close architecture modal"
              className="inline-flex min-h-8 items-center gap-1 rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1 text-xs font-semibold text-slate-200 hover:bg-slate-800"
            >
              <X className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Close</span>
            </button>
          </form>
        </div>
      </div>

      <div className="max-h-[75vh] space-y-5 overflow-y-auto p-6">
        {/* Visual 6-stage flow strip */}
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-3">
          {PIPELINE_STAGES.map((stage, idx) => {
            const Icon = stage.icon;
            return (
              <div
                key={stage.step}
                className="relative flex flex-col justify-between rounded-xl border border-slate-200 bg-slate-50/70 p-4"
              >
                <div>
                  <div className="mb-2.5 flex items-center justify-between gap-2">
                    <span
                      className={`inline-flex items-center gap-1.5 rounded-md border px-2 py-0.5 font-mono text-[11px] font-bold ${TONE_MAP[stage.tone]}`}
                    >
                      <Icon className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>STAGE {stage.step}</span>
                    </span>
                    {idx < PIPELINE_STAGES.length - 1 && (
                      <ArrowRight
                        className="hidden h-4 w-4 text-slate-300 lg:block"
                        aria-hidden="true"
                      />
                    )}
                  </div>
                  <h2 className="text-sm font-bold text-slate-900">{stage.title}</h2>
                  <div className="mt-0.5 font-mono text-[11px] font-semibold text-sky-700">
                    {stage.subtitle}
                  </div>
                  <p className="mt-2 text-xs leading-relaxed text-slate-600">{stage.detail}</p>
                </div>
              </div>
            );
          })}
        </div>

        {/* Cryptographic & Protocol Spec Footer */}
        <div className="grid grid-cols-1 gap-4 rounded-xl border border-slate-200 bg-slate-950 p-4 text-xs text-slate-200 md:grid-cols-2">
          <div>
            <div className="flex items-center gap-1.5 font-mono text-[11px] font-bold uppercase tracking-wider text-sky-400">
              <FileCheck2 className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Zero-Leakage Evaluation Protocol</span>
            </div>
            <p className="mt-1.5 leading-relaxed text-slate-300">
              VisA PCB1–PCB4 splits strictly isolate <strong className="text-white">Normal-Only Training</strong>{" "}
              (3,614 images), <strong className="text-white">30% Calibration</strong> (240 images for{" "}
              <code className="font-mono text-sky-300">T_low, T_opt, T_high, T_pix</code>), and{" "}
              <strong className="text-white">70% Held-Out Test</strong> (562 images).
            </p>
          </div>
          <div>
            <div className="flex items-center gap-1.5 font-mono text-[11px] font-bold uppercase tracking-wider text-emerald-400">
              <Lock className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Canonical Cryptographic Commitment</span>
            </div>
            <p className="mt-1.5 font-mono text-[11px] leading-relaxed text-slate-300">
              evidence_hash = SHA256( SHA256(image_bytes) || SHA256(canonical_json(id, shipment,
              product, subset, model, policy, score, recommendation)) )
            </p>
          </div>
        </div>
      </div>
    </dialog>
  );
}
