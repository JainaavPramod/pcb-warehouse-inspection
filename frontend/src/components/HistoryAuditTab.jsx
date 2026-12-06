import { useEffect, useId, useMemo, useState } from "react";
import {
  AlertOctagon,
  CheckCircle2,
  Filter,
  FlaskConical,
  Link2,
  Printer,
  RefreshCw,
  RotateCcw,
  Search,
  ShieldAlert,
  ShieldCheck,
} from "lucide-react";
import {
  resolveAssetUrl,
  restoreEvidence,
  simulateTamper,
  verifyInspection,
} from "../api";
import CopyButton from "./CopyButton";
import InspectionCertificateModal from "./InspectionCertificateModal";
import TriageIndicator from "./TriageIndicator";

export default function HistoryAuditTab({ inspections, loading, onRefresh }) {
  const uid = useId();
  const [searchText, setSearchText] = useState("");
  const [productFilter, setProductFilter] = useState("ALL");
  const [recFilter, setRecFilter] = useState("ALL");
  const [statusFilter, setStatusFilter] = useState("ALL");

  const [selectedId, setSelectedId] = useState(null);
  const [verifying, setVerifying] = useState(false);
  const [verifyResult, setVerifyResult] = useState(null);
  const [verifyError, setVerifyError] = useState("");

  const [tamperLoading, setTamperLoading] = useState(false);
  const [tamperMsg, setTamperMsg] = useState("");
  const [imgBust, setImgBust] = useState(0);
  const [certOpen, setCertOpen] = useState(false);

  const filtered = useMemo(() => {
    const q = searchText.trim().toLowerCase();
    return inspections.filter((item) => {
      if (productFilter !== "ALL" && item.product_id !== productFilter) return false;
      if (recFilter !== "ALL" && item.ai_recommendation !== recFilter) return false;
      if (statusFilter !== "ALL" && item.status !== statusFilter) return false;
      if (!q) return true;
      return (
        item.inspection_id.toLowerCase().includes(q) ||
        item.shipment_id.toLowerCase().includes(q) ||
        item.product_id.toLowerCase().includes(q) ||
        (item.human_decision?.inspector_id || "").toLowerCase().includes(q)
      );
    });
  }, [inspections, searchText, productFilter, recFilter, statusFilter]);

  useEffect(() => {
    if (filtered.length === 0) {
      if (selectedId !== null) setSelectedId(null);
      return;
    }
    if (!selectedId || !filtered.some((item) => item.inspection_id === selectedId)) {
      setSelectedId(filtered[0].inspection_id);
    }
  }, [filtered, selectedId]);

  const selected = useMemo(
    () => filtered.find((item) => item.inspection_id === selectedId) || null,
    [filtered, selectedId]
  );

  useEffect(() => {
    setVerifyResult(null);
    setVerifyError("");
    setTamperMsg("");
  }, [selectedId]);

  async function handleVerify(targetId = selected?.inspection_id) {
    if (!targetId) return;
    setVerifying(true);
    setVerifyError("");
    try {
      const res = await verifyInspection(targetId);
      setVerifyResult(res);
    } catch (err) {
      setVerifyError(err.message || "Verification failed");
    } finally {
      setVerifying(false);
    }
  }

  const isTamperTestActive = Boolean(
    selected?.has_tamper_backup || (verifyResult && verifyResult.verdict === "TAMPERED")
  );

  async function handleToggleIntegrityTest() {
    if (!selected) return;
    setTamperLoading(true);
    setVerifyError("");
    setTamperMsg("");
    try {
      if (selected.has_tamper_backup || verifyResult?.verdict === "TAMPERED") {
        const res = await restoreEvidence(selected.inspection_id);
        setTamperMsg(res.message);
      } else {
        const res = await simulateTamper(selected.inspection_id);
        setTamperMsg(res.message);
      }
      setImgBust(Date.now());
      await handleVerify(selected.inspection_id);
      await onRefresh();
    } catch (err) {
      setVerifyError(err.message || "Evidence integrity test operation failed");
    } finally {
      setTamperLoading(false);
    }
  }

  const productOptions = useMemo(
    () => Array.from(new Set(inspections.map((i) => i.product_id))).sort(),
    [inspections]
  );

  const stage1Record = selected?.blockchain_records?.find((r) => r.stage === "INFERENCE");
  const stage2Record = selected?.blockchain_records?.find((r) => r.stage === "DECISION");

  return (
    <>
      <div className="no-print space-y-5">
        {/* Filter Controls */}
        <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs">
          <div className="flex flex-wrap items-end gap-3">
            <div className="min-w-52 flex-1">
              <label
                htmlFor={`${uid}-search`}
                className="mb-1 flex items-center gap-1 text-xs font-semibold text-slate-600"
              >
                <Search className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Search Inspection / Shipment / Inspector</span>
              </label>
              <input
                id={`${uid}-search`}
                type="search"
                value={searchText}
                onChange={(e) => setSearchText(e.target.value)}
                placeholder="INSP-..., SHIP-..., PCB-001..."
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 font-mono text-xs text-slate-900"
              />
            </div>

            <div>
              <label
                htmlFor={`${uid}-prod-filter`}
                className="mb-1 flex items-center gap-1 text-xs font-semibold text-slate-600"
              >
                <Filter className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Product</span>
              </label>
              <select
                id={`${uid}-prod-filter`}
                value={productFilter}
                onChange={(e) => setProductFilter(e.target.value)}
                className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-900"
              >
                <option value="ALL">All Products</option>
                {productOptions.map((pid) => (
                  <option key={pid} value={pid}>
                    {pid}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label
                htmlFor={`${uid}-rec-filter`}
                className="mb-1 block text-xs font-semibold text-slate-600"
              >
                AI Triage
              </label>
              <select
                id={`${uid}-rec-filter`}
                value={recFilter}
                onChange={(e) => setRecFilter(e.target.value)}
                className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-900"
              >
                <option value="ALL">All Recommendations</option>
                <option value="ACCEPT_RECOMMENDED">ACCEPT_RECOMMENDED</option>
                <option value="HUMAN_VERIFICATION">HUMAN_VERIFICATION</option>
                <option value="HOLD_REJECT_RECOMMENDED">HOLD_REJECT_RECOMMENDED</option>
              </select>
            </div>

            <div>
              <label
                htmlFor={`${uid}-status-filter`}
                className="mb-1 block text-xs font-semibold text-slate-600"
              >
                Status
              </label>
              <select
                id={`${uid}-status-filter`}
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
                className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-900"
              >
                <option value="ALL">All Statuses</option>
                <option value="AUTO_ACCEPTED">AUTO_ACCEPTED</option>
                <option value="PENDING_REVIEW">PENDING_REVIEW</option>
                <option value="ACCEPTED">ACCEPTED</option>
                <option value="HOLD">HOLD</option>
                <option value="REJECTED">REJECTED</option>
              </select>
            </div>

            <button
              type="button"
              onClick={onRefresh}
              disabled={loading}
              className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-slate-300 bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-50"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`}
                aria-hidden="true"
              />
              <span>Refresh</span>
            </button>
          </div>
        </section>

        <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
          {/* Inspection Ledger Table */}
          <section className="rounded-2xl border border-slate-200 bg-white shadow-xs xl:col-span-6">
            <div className="flex items-center justify-between border-b border-slate-200 px-4 py-3">
              <h2 id={`${uid}-table-caption`} className="text-sm font-bold text-slate-900">
                Inspection Audit Ledger ({filtered.length})
              </h2>
              <span className="text-xs text-slate-500">Select row to inspect &amp; audit</span>
            </div>

            <div
              tabIndex={0}
              role="region"
              aria-labelledby={`${uid}-table-caption`}
              className="max-h-[42rem] overflow-auto"
            >
              <table className="min-w-full border-separate border-spacing-0 text-left text-xs">
                <caption className="sr-only">
                  Warehouse PCB receiving inspection history and blockchain provenance status
                </caption>
                <thead className="sticky top-0 z-10 bg-slate-100 font-mono text-[11px] font-bold uppercase tracking-wider text-slate-600">
                  <tr>
                    <th scope="col" className="border-b border-slate-200 px-3 py-2.5">
                      Inspection ID
                    </th>
                    <th scope="col" className="border-b border-slate-200 px-3 py-2.5">
                      Shipment
                    </th>
                    <th scope="col" className="border-b border-slate-200 px-3 py-2.5">
                      Product
                    </th>
                    <th scope="col" className="border-b border-slate-200 px-3 py-2.5 text-right">
                      Score
                    </th>
                    <th scope="col" className="border-b border-slate-200 px-3 py-2.5">
                      AI Triage
                    </th>
                    <th scope="col" className="border-b border-slate-200 px-3 py-2.5">
                      Decision
                    </th>
                    <th scope="col" className="border-b border-slate-200 px-3 py-2.5">
                      Chain
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filtered.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="px-4 py-10 text-center text-slate-500">
                        No inspections match the current filters.
                      </td>
                    </tr>
                  ) : (
                    filtered.map((item) => {
                      const isSelected = item.inspection_id === selectedId;
                      return (
                        <tr
                          key={item.inspection_id}
                          className={`transition ${
                            isSelected ? "bg-sky-50/95" : "hover:bg-slate-50"
                          }`}
                        >
                          <th
                            scope="row"
                            className="whitespace-nowrap px-3 py-2.5 font-mono font-semibold text-slate-900"
                          >
                            <button
                              type="button"
                              onClick={() => setSelectedId(item.inspection_id)}
                              aria-current={isSelected ? "true" : undefined}
                              className="text-left text-sky-700 hover:underline"
                            >
                              {item.inspection_id}
                            </button>
                            {item.has_tamper_backup && (
                              <span
                                title="Simulated 1-byte file corruption active"
                                className="ml-1.5 inline-block rounded bg-rose-100 px-1 py-0.5 text-[9px] font-bold text-rose-700"
                              >
                                TAMPER TEST
                              </span>
                            )}
                          </th>
                          <td className="whitespace-nowrap px-3 py-2.5 font-mono text-slate-700">
                            {item.shipment_id}
                          </td>
                          <td className="whitespace-nowrap px-3 py-2.5 font-mono font-medium text-slate-800">
                            {item.product_id}
                          </td>
                          <td className="whitespace-nowrap px-3 py-2.5 text-right font-mono font-semibold tabular-nums text-slate-900">
                            {item.anomaly_score != null && Number.isFinite(Number(item.anomaly_score))
                              ? Number(item.anomaly_score).toFixed(4)
                              : "—"}
                          </td>
                          <td className="whitespace-nowrap px-3 py-2.5">
                            <TriageIndicator recommendation={item.ai_recommendation} compact />
                          </td>
                          <td className="whitespace-nowrap px-3 py-2.5">
                            {item.human_decision ? (
                              <span className="rounded-md bg-slate-100 px-2 py-0.5 font-mono font-semibold text-slate-800">
                                {item.human_decision.final_decision}
                              </span>
                            ) : (
                              <span className="text-slate-400">Pending</span>
                            )}
                          </td>
                          <td className="whitespace-nowrap px-3 py-2.5">
                            <span
                              className={`rounded-full px-2 py-0.5 font-mono text-[10px] font-bold ${
                                item.blockchain_status === "CONFIRMED"
                                  ? "bg-emerald-100 text-emerald-800"
                                  : "bg-amber-100 text-amber-800"
                              }`}
                            >
                              {item.blockchain_status || "N/A"}
                            </span>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </section>

          {/* Detail, Blockchain Audit & Evidence Integrity Test Panel */}
          <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs xl:col-span-6">
            {!selected ? (
              <div className="flex h-full min-h-96 flex-col items-center justify-center text-center text-slate-500">
                <ShieldCheck className="mb-2 h-8 w-8 text-slate-300" aria-hidden="true" />
                <p className="text-sm font-semibold text-slate-700">No Inspection Selected</p>
                <p className="mt-1 text-xs">
                  Click any inspection ID in the ledger to verify provenance or print a QA certificate.
                </p>
              </div>
            ) : (
              <div className="space-y-4">
                {/* Detail Header + Certificate Button */}
                <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-200 pb-3">
                  <div>
                    <div className="flex items-center gap-2">
                      <h2 className="font-mono text-sm font-bold text-slate-900">
                        {selected.inspection_id}
                      </h2>
                      <span className="rounded-full bg-slate-100 px-2 py-0.5 font-mono text-[10px] font-bold text-slate-700">
                        {selected.status}
                      </span>
                    </div>
                    <p className="mt-0.5 text-xs text-slate-500">
                      <span className="font-mono">{selected.shipment_id}</span> ·{" "}
                      <span className="font-mono">{selected.product_id}</span> ·{" "}
                      <span className="font-mono">{selected.model_version}</span> ·{" "}
                      <span className="font-mono tabular-nums">
                        {Number(selected.inference_ms).toFixed(1)} ms
                      </span>
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setCertOpen(true)}
                    className="inline-flex min-h-9 items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-800 shadow-2xs transition hover:bg-slate-50"
                  >
                    <Printer className="h-3.5 w-3.5 text-sky-700" aria-hidden="true" />
                    <span>Print / Save QA Certificate</span>
                  </button>
                </div>

                {/* Blockchain Provenance Audit Card */}
                <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-slate-800">
                      <Link2 className="h-4 w-4 text-sky-700" aria-hidden="true" />
                      <span>Blockchain Provenance Audit Card</span>
                    </h3>
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => handleVerify()}
                        disabled={verifying || tamperLoading}
                        className="inline-flex min-h-8 items-center gap-1.5 rounded-lg bg-slate-950 px-3 py-1.5 text-xs font-bold text-white shadow-2xs transition hover:bg-slate-800 disabled:opacity-50"
                      >
                        <ShieldCheck className="h-3.5 w-3.5 text-sky-400" aria-hidden="true" />
                        <span>{verifying ? "Verifying..." : "Verify Evidence On-Chain"}</span>
                      </button>

                      <button
                        type="button"
                        onClick={handleToggleIntegrityTest}
                        disabled={tamperLoading || verifying}
                        title="Evidence Integrity Test: backs up original file to .orig.bak and flips 1 byte on disk to verify hash mismatch detection"
                        className={`inline-flex min-h-8 items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-bold transition disabled:opacity-50 ${
                          isTamperTestActive
                            ? "border-emerald-300 bg-emerald-50 text-emerald-800 hover:bg-emerald-100"
                            : "border-rose-300 bg-rose-50 text-rose-800 hover:bg-rose-100"
                        }`}
                      >
                        {isTamperTestActive ? (
                          <>
                            <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>
                              {tamperLoading ? "Restoring..." : "Restore Original File"}
                            </span>
                          </>
                        ) : (
                          <>
                            <FlaskConical className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>
                              {tamperLoading ? "Simulating..." : "Simulate 1-Byte File Corruption"}
                            </span>
                          </>
                        )}
                      </button>
                    </div>
                  </div>

                  {tamperMsg && (
                    <div className="mt-2.5 rounded-lg border border-sky-200 bg-sky-50 px-3 py-2 text-[11px] font-medium text-sky-900">
                      <strong>Evidence Integrity Test:</strong> {tamperMsg}
                    </div>
                  )}

                  {verifyError && (
                    <div
                      role="alert"
                      className="mt-2.5 rounded-lg border border-rose-200 bg-rose-50 p-3 text-xs font-medium text-rose-800"
                    >
                      {verifyError}
                    </div>
                  )}

                  {verifyResult && (
                    <div
                      role={verifyResult.verified ? "status" : "alert"}
                      className={`mt-3 rounded-xl border-2 p-3.5 text-xs ${
                        verifyResult.verdict === "VERIFIED"
                          ? "border-emerald-400 bg-emerald-50 text-emerald-950"
                          : "border-rose-500 bg-rose-50 text-rose-950"
                      }`}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2 font-bold">
                          {verifyResult.verdict === "VERIFIED" ? (
                            <CheckCircle2 className="h-5 w-5 text-emerald-700" aria-hidden="true" />
                          ) : (
                            <AlertOctagon className="h-5 w-5 text-rose-700" aria-hidden="true" />
                          )}
                          <span className="text-sm tracking-wide">{verifyResult.verdict}</span>
                        </div>
                        <div className="flex items-center gap-2">
                          <span className="rounded-full bg-white px-2.5 py-0.5 font-mono text-[10px] font-bold">
                            DB: {verifyResult.db_hash_matches ? "MATCH" : "MISMATCH"}
                          </span>
                          <span className="rounded-full bg-white px-2.5 py-0.5 font-mono text-[10px] font-bold">
                            CHAIN:{" "}
                            {verifyResult.on_chain_verified == null
                              ? "OFFLINE"
                              : verifyResult.on_chain_verified
                                ? "MATCH"
                                : "MISMATCH"}
                          </span>
                        </div>
                      </div>

                      <p className="mt-2 leading-relaxed">{verifyResult.details}</p>

                      {/* Side-by-side / aligned Hash Comparison */}
                      <div className="mt-3 space-y-2 rounded-lg border border-black/10 bg-white/90 p-2.5 font-mono text-[11px]">
                        <div>
                          <div className="flex items-center justify-between text-[10px] font-semibold uppercase text-slate-500">
                            <span>1. Stored DB Hash</span>
                            <CopyButton
                              value={verifyResult.stored_evidence_hash}
                              label="Copy stored DB hash"
                              compact
                            />
                          </div>
                          <div className="break-all text-slate-900">
                            {verifyResult.stored_evidence_hash}
                          </div>
                        </div>
                        <div>
                          <div className="flex items-center justify-between text-[10px] font-semibold uppercase text-slate-500">
                            <span>2. Recomputed Hash (Disk Image + Metadata)</span>
                            <CopyButton
                              value={verifyResult.recomputed_evidence_hash}
                              label="Copy recomputed hash"
                              compact
                            />
                          </div>
                          <div
                            className={`break-all font-semibold ${
                              verifyResult.db_hash_matches ? "text-emerald-800" : "text-rose-700"
                            }`}
                          >
                            {verifyResult.recomputed_evidence_hash}
                          </div>
                        </div>
                        <div>
                          <div className="flex items-center justify-between text-[10px] font-semibold uppercase text-slate-500">
                            <span>3. Immutable On-Chain Hash</span>
                            {verifyResult.on_chain_record?.evidence_hash && (
                              <CopyButton
                                value={verifyResult.on_chain_record.evidence_hash}
                                label="Copy on-chain hash"
                                compact
                              />
                            )}
                          </div>
                          <div className="break-all text-slate-900">
                            {verifyResult.on_chain_record?.evidence_hash ||
                              "Not anchored (Hardhat node offline or skipped)"}
                          </div>
                        </div>
                      </div>
                    </div>
                  )}

                  {/* Stage 1 & Stage 2 On-Chain Records */}
                  <div className="mt-3 grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                    <div className="rounded-lg border border-slate-200 bg-white p-3 text-xs">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-bold text-slate-900">Stage 1 · AI Inference Lock</span>
                        <span
                          className={`rounded-full px-2 py-0.5 font-mono text-[10px] font-bold ${
                            stage1Record?.status === "CONFIRMED"
                              ? "bg-emerald-100 text-emerald-800"
                              : "bg-amber-100 text-amber-800"
                          }`}
                        >
                          {stage1Record?.status || "N/A"}
                        </span>
                      </div>
                      <div className="mt-1.5 flex items-center justify-between gap-2 text-[11px] text-slate-500">
                        <span className="font-mono">
                          {stage1Record?.block_number != null
                            ? `Block #${stage1Record.block_number}`
                            : "No block"}
                        </span>
                        {stage1Record?.tx_hash && (
                          <CopyButton
                            value={stage1Record.tx_hash}
                            label="Copy Stage 1 tx hash"
                            compact
                          />
                        )}
                      </div>
                      <div className="mt-1 break-all font-mono text-[11px] text-slate-700">
                        {stage1Record?.tx_hash || "N/A (offline)"}
                      </div>
                      {stage1Record?.recorded_at && (
                        <div className="mt-1 font-mono text-[10px] text-slate-400">
                          {new Date(stage1Record.recorded_at).toLocaleString()}
                        </div>
                      )}
                    </div>

                    <div className="rounded-lg border border-slate-200 bg-white p-3 text-xs">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-bold text-slate-900">Stage 2 · Human Sign-Off</span>
                        <span
                          className={`rounded-full px-2 py-0.5 font-mono text-[10px] font-bold ${
                            stage2Record?.status === "CONFIRMED"
                              ? "bg-emerald-100 text-emerald-800"
                              : "bg-slate-100 text-slate-600"
                          }`}
                        >
                          {stage2Record?.status || "PENDING"}
                        </span>
                      </div>
                      <div className="mt-1.5 flex items-center justify-between gap-2 text-[11px] text-slate-500">
                        <span className="font-mono">
                          {stage2Record?.block_number != null
                            ? `Block #${stage2Record.block_number}`
                            : "Awaiting sign-off"}
                        </span>
                        {stage2Record?.tx_hash && (
                          <CopyButton
                            value={stage2Record.tx_hash}
                            label="Copy Stage 2 tx hash"
                            compact
                          />
                        )}
                      </div>
                      <div className="mt-1 break-all font-mono text-[11px] text-slate-700">
                        {stage2Record?.tx_hash || "—"}
                      </div>
                      {stage2Record?.recorded_at && (
                        <div className="mt-1 font-mono text-[10px] text-slate-400">
                          {new Date(stage2Record.recorded_at).toLocaleString()}
                        </div>
                      )}
                    </div>
                  </div>
                </div>

                {/* Image Previews */}
                <div className="grid grid-cols-2 gap-3">
                  <figure className="overflow-hidden rounded-xl border border-slate-200">
                    <figcaption className="flex items-center justify-between border-b border-slate-200 bg-slate-50 px-2.5 py-1.5 text-[11px] font-semibold text-slate-700">
                      <span>Stored PCB Image</span>
                      {selected.has_tamper_backup && (
                        <span className="inline-flex items-center gap-1 font-mono text-[10px] text-rose-700">
                          <ShieldAlert className="h-3 w-3" aria-hidden="true" />
                          1B modified
                        </span>
                      )}
                    </figcaption>
                    <img
                      src={`${resolveAssetUrl(selected.image_url)}${imgBust ? `?v=${imgBust}` : ""}`}
                      alt={`Original PCB for ${selected.inspection_id}`}
                      className="aspect-square w-full bg-slate-950 object-contain"
                    />
                  </figure>
                  <figure className="overflow-hidden rounded-xl border border-slate-200">
                    <figcaption className="border-b border-slate-200 bg-slate-50 px-2.5 py-1.5 text-[11px] font-semibold text-slate-700">
                      Heatmap Overlay
                    </figcaption>
                    <img
                      src={resolveAssetUrl(selected.heatmap_url)}
                      alt={`Anomaly heatmap for ${selected.inspection_id}`}
                      className="aspect-square w-full bg-slate-950 object-contain"
                    />
                  </figure>
                </div>

                {/* Human Review & Notes */}
                <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs">
                  <div className="font-semibold text-slate-800">Human Review &amp; Notes</div>
                  {selected.human_decision ? (
                    <div className="mt-1.5 space-y-1 text-slate-700">
                      <div>
                        Decision:{" "}
                        <strong className="font-mono">{selected.human_decision.final_decision}</strong>{" "}
                        by{" "}
                        <span className="font-mono font-semibold">
                          {selected.human_decision.inspector_id}
                        </span>
                      </div>
                      <div>
                        Comments: {selected.human_decision.comments || "No comments provided."}
                      </div>
                      <div className="flex items-center justify-between gap-2 pt-1">
                        <span className="break-all font-mono text-[11px] text-slate-500">
                          Decision Hash: {selected.human_decision.decision_hash}
                        </span>
                        <CopyButton
                          value={selected.human_decision.decision_hash}
                          label="Copy decision hash"
                          compact
                        />
                      </div>
                    </div>
                  ) : (
                    <p className="mt-1 text-slate-500">Awaiting human sign-off.</p>
                  )}
                </div>
              </div>
            )}
          </section>
        </div>
      </div>

      <InspectionCertificateModal
        open={certOpen}
        inspection={selected}
        verifyResult={verifyResult}
        onClose={() => setCertOpen(false)}
      />
    </>
  );
}
