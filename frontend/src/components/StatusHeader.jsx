import {
  Activity,
  Cpu,
  Database,
  GitBranch,
  Link2,
  RefreshCw,
  ShieldCheck,
} from "lucide-react";

function truncateAddress(addr) {
  if (!addr) return "Not deployed";
  if (addr.length <= 14) return addr;
  return `${addr.slice(0, 6)}...${addr.slice(-4)}`;
}

function StatusPill({ icon: Icon, label, value, tone = "neutral", detail }) {
  const toneClasses = {
    ok: "border-emerald-500/30 bg-emerald-500/10 text-emerald-200",
    warn: "border-amber-500/30 bg-amber-500/10 text-amber-200",
    error: "border-rose-500/35 bg-rose-500/15 text-rose-200",
    neutral: "border-slate-700 bg-slate-800/80 text-slate-300",
  };

  const dotClasses = {
    ok: "bg-emerald-400 status-dot-pulse",
    warn: "bg-amber-400",
    error: "bg-rose-400",
    neutral: "bg-slate-400",
  };

  return (
    <div
      title={detail || `${label}: ${value}`}
      className={`inline-flex items-center gap-2 rounded-lg border px-2.5 py-1.5 text-xs ${toneClasses[tone]}`}
    >
      <span className={`h-2 w-2 rounded-full ${dotClasses[tone]}`} aria-hidden="true" />
      <Icon className="h-3.5 w-3.5 shrink-0 opacity-85" aria-hidden="true" />
      <span className="font-mono text-[11px] uppercase tracking-wider opacity-70">{label}</span>
      <span className="font-mono text-[11px] font-semibold tabular-nums">{value}</span>
    </div>
  );
}

export default function StatusHeader({
  health,
  healthError,
  refreshing,
  onRefresh,
  onOpenArchitecture,
}) {
  const apiOnline = Boolean(health && health.api === "healthy");
  const dbConnected = Boolean(health?.database?.connected);
  const dbDialect = health?.database?.dialect ? health.database.dialect.toUpperCase() : "DB";
  const availableModels = health?.onnx_models?.available_subsets?.length ?? 0;
  const loadedModels = health?.onnx_models?.loaded_subsets?.length ?? 0;

  const bc = health?.blockchain;
  const chainConnected = Boolean(bc?.node_connected && bc?.contract_deployed);
  const chainLabel = chainConnected
    ? `#${bc?.block_number ?? 0} · ${truncateAddress(bc?.contract_address)}`
    : bc?.node_connected
      ? "Node up (no contract)"
      : "Offline (graceful)";

  return (
    <header className="no-print qc-header-grid sticky top-0 z-30 border-b border-slate-800 text-slate-100 shadow-sm">
      <div className="mx-auto flex max-w-[90rem] flex-col gap-3 px-4 py-3 sm:px-6 xl:flex-row xl:items-center xl:justify-between">
        <div className="flex items-center gap-3.5">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-sky-400/30 bg-sky-500/15 text-sky-300 shadow-inner">
            <ShieldCheck className="h-5 w-5" aria-hidden="true" />
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-base font-bold tracking-tight text-white sm:text-lg">
                PCB Receiving Inspection &amp; Provenance
              </h1>
              <span className="rounded border border-sky-400/30 bg-sky-500/10 px-1.5 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-wider text-sky-300">
                VisA · EfficientAD ONNX
              </span>
            </div>
            <p className="text-xs text-slate-400">
              Industrial Metrology Triage &amp; Two-Stage Immutable Blockchain Audit Ledger
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <StatusPill
            icon={Activity}
            label="API"
            value={apiOnline ? "Online" : "Offline"}
            tone={apiOnline ? "ok" : "error"}
            detail={healthError || "FastAPI inspection backend"}
          />
          <StatusPill
            icon={Database}
            label={dbDialect}
            value={dbConnected ? `${health.database.seeded_products} profiles` : "Down"}
            tone={dbConnected ? "ok" : "error"}
          />
          <StatusPill
            icon={Cpu}
            label="ONNX"
            value={`${availableModels}/4 (${loadedModels} warm)`}
            tone={availableModels === 4 ? "ok" : availableModels > 0 ? "warn" : "error"}
            detail={`Provider: ${health?.onnx_models?.provider || "CPUExecutionProvider"}`}
          />
          <StatusPill
            icon={Link2}
            label="Chain"
            value={chainLabel}
            tone={chainConnected ? "ok" : "warn"}
            detail={bc?.contract_address ? `Contract: ${bc.contract_address}` : bc?.error || ""}
          />

          <button
            type="button"
            onClick={onOpenArchitecture}
            className="inline-flex min-h-8 items-center gap-1.5 rounded-lg border border-sky-400/35 bg-sky-500/15 px-3 py-1.5 text-xs font-semibold text-sky-200 transition hover:bg-sky-500/25 hover:text-white"
          >
            <GitBranch className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Pipeline &amp; Architecture</span>
          </button>

          <button
            type="button"
            onClick={onRefresh}
            disabled={refreshing}
            aria-label="Refresh system status"
            className="inline-flex min-h-8 items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-xs font-medium text-slate-200 transition hover:border-slate-600 hover:bg-slate-800 disabled:opacity-50"
          >
            <RefreshCw
              className={`h-3.5 w-3.5 ${refreshing ? "animate-spin" : ""}`}
              aria-hidden="true"
            />
            <span>Sync</span>
          </button>
        </div>
      </div>
    </header>
  );
}
