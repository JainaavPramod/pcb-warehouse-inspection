import {
  Activity,
  Cpu,
  Database,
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
    ok: "border-emerald-200 bg-emerald-50 text-emerald-800",
    warn: "border-amber-200 bg-amber-50 text-amber-800",
    error: "border-rose-200 bg-rose-50 text-rose-800",
    neutral: "border-slate-200 bg-slate-100 text-slate-700",
  };

  const dotClasses = {
    ok: "bg-emerald-500",
    warn: "bg-amber-500",
    error: "bg-rose-500",
    neutral: "bg-slate-400",
  };

  return (
    <div
      title={detail || `${label}: ${value}`}
      className={`inline-flex items-center gap-2 rounded-lg border px-2.5 py-1.5 text-xs font-medium ${toneClasses[tone]}`}
    >
      <span className={`h-2 w-2 rounded-full ${dotClasses[tone]}`} aria-hidden="true" />
      <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
      <span className="text-slate-500 font-normal">{label}:</span>
      <span className="font-semibold">{value}</span>
    </div>
  );
}

export default function StatusHeader({ health, healthError, refreshing, onRefresh }) {
  const apiOnline = Boolean(health && health.api === "healthy");
  const dbConnected = Boolean(health?.database?.connected);
  const dbDialect = health?.database?.dialect ? health.database.dialect.toUpperCase() : "DB";
  const availableModels = health?.onnx_models?.available_subsets?.length ?? 0;
  const loadedModels = health?.onnx_models?.loaded_subsets?.length ?? 0;

  const bc = health?.blockchain;
  const chainConnected = Boolean(bc?.node_connected && bc?.contract_deployed);
  const chainLabel = chainConnected
    ? `Block #${bc?.block_number ?? 0} · ${truncateAddress(bc?.contract_address)}`
    : bc?.node_connected
      ? "Node up (no contract)"
      : "Offline (graceful)";

  return (
    <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/95 backdrop-blur">
      <div className="mx-auto flex max-w-7xl flex-col gap-3 px-4 py-3 sm:px-6 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-slate-900 text-white shadow-sm">
            <ShieldCheck className="h-5 w-5" aria-hidden="true" />
          </div>
          <div>
            <h1 className="text-base font-bold tracking-tight text-slate-900 sm:text-lg">
              PCB Warehouse Receiving Inspection
            </h1>
            <p className="text-xs text-slate-500">
              EfficientAD ONNX Anomaly Triage &amp; Two-Stage Blockchain Provenance
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <StatusPill
            icon={Activity}
            label="API"
            value={apiOnline ? "Online" : "Unreachable"}
            tone={apiOnline ? "ok" : "error"}
            detail={healthError || "FastAPI inspection backend"}
          />
          <StatusPill
            icon={Database}
            label={dbDialect}
            value={dbConnected ? `${health.database.seeded_products} profiles` : "Disconnected"}
            tone={dbConnected ? "ok" : "error"}
          />
          <StatusPill
            icon={Cpu}
            label="ONNX"
            value={`${availableModels}/4 ready (${loadedModels} cached)`}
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
            onClick={onRefresh}
            disabled={refreshing}
            aria-label="Refresh system status"
            className="inline-flex min-h-8 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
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
