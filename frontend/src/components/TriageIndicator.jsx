import { AlertTriangle, CheckCircle2, Eye } from "lucide-react";

const ZONE_CONFIG = {
  ACCEPT_RECOMMENDED: {
    label: "ACCEPT RECOMMENDED",
    subtitle: "Zone 1 · Below calibrated T_low",
    badgeClass: "border-emerald-300 bg-emerald-50 text-emerald-900",
    barClass: "bg-emerald-600",
    Icon: CheckCircle2,
  },
  HUMAN_VERIFICATION: {
    label: "HUMAN VERIFICATION",
    subtitle: "Zone 2 · Borderline [T_low, T_high] escalation band",
    badgeClass: "border-amber-300 bg-amber-50 text-amber-900",
    barClass: "bg-amber-500",
    Icon: Eye,
  },
  HOLD_REJECT_RECOMMENDED: {
    label: "HOLD / REJECT RECOMMENDED",
    subtitle: "Zone 3 · Above calibrated T_high",
    badgeClass: "border-rose-300 bg-rose-50 text-rose-900",
    barClass: "bg-rose-600",
    Icon: AlertTriangle,
  },
};

export default function TriageIndicator({
  recommendation,
  score,
  tLow,
  tHigh,
  compact = false,
}) {
  const cfg = ZONE_CONFIG[recommendation] || ZONE_CONFIG.HUMAN_VERIFICATION;
  const Icon = cfg.Icon;

  if (compact) {
    return (
      <span
        className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-semibold ${cfg.badgeClass}`}
      >
        <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
        <span>{recommendation}</span>
      </span>
    );
  }

  const numScore = Number(score);
  const validScore = score != null && Number.isFinite(numScore);
  const numLow = Number(tLow);
  const numHigh = Number(tHigh);
  const validBounds =
    tLow != null && tHigh != null && Number.isFinite(numLow) && Number.isFinite(numHigh);

  const maxAxis = Math.max(
    1.0,
    validScore ? numScore * 1.1 : 0,
    validBounds ? numHigh * 1.3 : 0.6
  );
  const toFraction = (val) => Math.max(0, Math.min(100, (Number(val || 0) / maxAxis) * 100));
  const pct = (val) => `${toFraction(val)}%`;

  return (
    <div className={`rounded-xl border p-4 ${cfg.badgeClass}`}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-start gap-2.5">
          <Icon className="mt-0.5 h-5 w-5 shrink-0" aria-hidden="true" />
          <div>
            <div className="text-sm font-bold tracking-wide">{cfg.label}</div>
            <div className="text-xs opacity-85">{cfg.subtitle}</div>
          </div>
        </div>
        <div className="text-right">
          <div className="text-[11px] font-medium uppercase tracking-wider opacity-75">
            Anomaly Score
          </div>
          <div className="font-mono text-2xl font-bold tabular-nums">
            {validScore ? numScore.toFixed(4) : "—"}
          </div>
        </div>
      </div>

      {validBounds && (
        <div className="mt-4">
          <div className="relative h-3 w-full overflow-hidden rounded-full bg-white/80 ring-1 ring-inset ring-black/10">
            <div
              className="absolute inset-y-0 left-0 bg-emerald-200/80"
              style={{ width: pct(numLow) }}
            />
            <div
              className="absolute inset-y-0 bg-amber-200/80"
              style={{
                left: pct(numLow),
                width: `${Math.max(0, toFraction(numHigh) - toFraction(numLow))}%`,
              }}
            />
            <div
              className="absolute inset-y-0 right-0 bg-rose-200/70"
              style={{ left: pct(numHigh) }}
            />
            {validScore && (
              <div
                className={`absolute top-0 bottom-0 w-1.5 -translate-x-1/2 rounded-full ${cfg.barClass} ring-2 ring-white`}
                style={{ left: pct(numScore) }}
                aria-label={`Anomaly score ${numScore.toFixed(4)}`}
              />
            )}
          </div>
          <div className="mt-1.5 flex items-center justify-between font-mono text-[11px] opacity-85">
            <span>0.0000</span>
            <span>T_low: {numLow.toFixed(4)}</span>
            <span>T_high: {numHigh.toFixed(4)}</span>
            <span>{maxAxis.toFixed(2)}</span>
          </div>
        </div>
      )}
    </div>
  );
}
