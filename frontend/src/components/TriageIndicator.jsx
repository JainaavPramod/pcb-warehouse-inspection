import { AlertTriangle, CheckCircle2, Eye } from "lucide-react";

const ZONE_CONFIG = {
  ACCEPT_RECOMMENDED: {
    label: "ACCEPT RECOMMENDED",
    zoneTag: "ZONE 1 · AUTO-PASS",
    subtitle: "Below calibrated T_low — High confidence normal board",
    badgeClass: "border-emerald-300 bg-emerald-50/90 text-emerald-950",
    pillClass: "bg-emerald-600 text-white",
    pinClass: "bg-emerald-600 ring-emerald-200",
    Icon: CheckCircle2,
  },
  HUMAN_VERIFICATION: {
    label: "HUMAN VERIFICATION",
    zoneTag: "ZONE 2 · ESCALATION BAND",
    subtitle: "Borderline [T_low, T_high] — QA engineer sign-off required",
    badgeClass: "border-amber-300 bg-amber-50/90 text-amber-950",
    pillClass: "bg-amber-500 text-white",
    pinClass: "bg-amber-500 ring-amber-200",
    Icon: Eye,
  },
  HOLD_REJECT_RECOMMENDED: {
    label: "HOLD / REJECT RECOMMENDED",
    zoneTag: "ZONE 3 · DEFECT ALERT",
    subtitle: "Above calibrated T_high — Strong anomaly signal detected",
    badgeClass: "border-rose-300 bg-rose-50/90 text-rose-950",
    pillClass: "bg-rose-600 text-white",
    pinClass: "bg-rose-600 ring-rose-200",
    Icon: AlertTriangle,
  },
};

export default function TriageIndicator({
  recommendation,
  score,
  tLow,
  tHigh,
  tOpt,
  compact = false,
}) {
  const cfg = ZONE_CONFIG[recommendation] || ZONE_CONFIG.HUMAN_VERIFICATION;
  const Icon = cfg.Icon;

  if (compact) {
    return (
      <span
        className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${cfg.badgeClass}`}
      >
        <Icon className="h-3 w-3 shrink-0" aria-hidden="true" />
        <span>{recommendation}</span>
      </span>
    );
  }

  const numScore = Number(score);
  const validScore = score != null && Number.isFinite(numScore);
  const numLow = Number(tLow);
  const numHigh = Number(tHigh);
  const numOpt = Number(tOpt);
  const validBounds =
    tLow != null && tHigh != null && Number.isFinite(numLow) && Number.isFinite(numHigh);
  const validOpt = tOpt != null && Number.isFinite(numOpt);

  const maxAxis = Math.max(
    1.0,
    validScore ? numScore * 1.12 : 0,
    validBounds ? numHigh * 1.35 : 0.6
  );
  const toFraction = (val) => Math.max(0, Math.min(100, (Number(val || 0) / maxAxis) * 100));
  const pct = (val) => `${toFraction(val)}%`;

  return (
    <div className={`rounded-xl border p-4 shadow-2xs ${cfg.badgeClass}`}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-start gap-2.5">
          <div className={`mt-0.5 rounded-lg p-1.5 ${cfg.pillClass}`}>
            <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-sm font-bold tracking-tight">{cfg.label}</span>
              <span className="rounded border border-black/10 bg-white/75 px-1.5 py-0.5 font-mono text-[10px] font-bold tracking-wider">
                {cfg.zoneTag}
              </span>
            </div>
            <div className="mt-0.5 text-xs opacity-85">{cfg.subtitle}</div>
          </div>
        </div>
        <div className="rounded-lg border border-black/10 bg-white/80 px-3 py-1.5 text-right">
          <div className="font-mono text-[10px] font-semibold uppercase tracking-wider text-slate-500">
            Anomaly Score
          </div>
          <div className="font-mono text-xl font-bold tabular-nums text-slate-900">
            {validScore ? numScore.toFixed(4) : "—"}
          </div>
        </div>
      </div>

      {validBounds && (
        <div className="mt-5">
          {/* Score Pin Callout above gauge */}
          <div className="relative mb-1.5 h-5">
            {validScore && (
              <div
                className="absolute -translate-x-1/2 whitespace-nowrap rounded bg-slate-900 px-1.5 py-0.5 font-mono text-[10px] font-bold text-white tabular-nums shadow-xs"
                style={{ left: `clamp(8%, ${toFraction(numScore)}%, 92%)` }}
              >
                {numScore.toFixed(4)}
              </div>
            )}
          </div>

          {/* 3-Zone Gauge Track */}
          <div className="relative h-4 w-full rounded-full bg-white ring-1 ring-inset ring-slate-300">
            <div
              className="absolute inset-y-0 left-0 rounded-l-full bg-emerald-400/45"
              style={{ width: pct(numLow) }}
            />
            <div
              className="absolute inset-y-0 bg-amber-400/50"
              style={{
                left: pct(numLow),
                width: `${Math.max(0, toFraction(numHigh) - toFraction(numLow))}%`,
              }}
            />
            <div
              className="absolute inset-y-0 right-0 rounded-r-full bg-rose-400/45"
              style={{ left: pct(numHigh) }}
            />

            {/* T_low vertical tick */}
            <div
              className="absolute -top-1 -bottom-1 w-0.5 -translate-x-1/2 bg-emerald-800"
              style={{ left: pct(numLow) }}
              title={`T_low: ${numLow.toFixed(6)}`}
            />

            {/* T_opt subtle tick */}
            {validOpt && (
              <div
                className="absolute top-0.5 bottom-0.5 w-px -translate-x-1/2 border-l border-dashed border-slate-700"
                style={{ left: pct(numOpt) }}
                title={`T_opt: ${numOpt.toFixed(6)}`}
              />
            )}

            {/* T_high vertical tick */}
            <div
              className="absolute -top-1 -bottom-1 w-0.5 -translate-x-1/2 bg-rose-800"
              style={{ left: pct(numHigh) }}
              title={`T_high: ${numHigh.toFixed(6)}`}
            />

            {/* Anomaly Score Pin */}
            {validScore && (
              <div
                className={`absolute top-1/2 h-5 w-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white shadow-sm ring-2 ${cfg.pinClass}`}
                style={{ left: pct(numScore) }}
                aria-label={`Anomaly score pin ${numScore.toFixed(4)}`}
              />
            )}
          </div>

          <div className="mt-2 grid grid-cols-3 items-center font-mono text-[11px] tabular-nums">
            <div className="text-left text-emerald-900">
              <span className="opacity-70">T_low </span>
              <span className="font-bold">{numLow.toFixed(4)}</span>
            </div>
            <div className="text-center text-slate-700">
              {validOpt ? (
                <>
                  <span className="opacity-70">T_opt </span>
                  <span className="font-semibold">{numOpt.toFixed(4)}</span>
                </>
              ) : (
                <span>Zone 2 Band</span>
              )}
            </div>
            <div className="text-right text-rose-900">
              <span className="opacity-70">T_high </span>
              <span className="font-bold">{numHigh.toFixed(4)}</span>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
