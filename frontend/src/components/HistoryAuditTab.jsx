import { useEffect, useId, useMemo, useState } from "react";
import {
  AlertOctagon,
  CheckCircle2,
  Filter,
  RefreshCw,
  Search,
  ShieldCheck,
} from "lucide-react";
import { resolveAssetUrl, verifyInspection } from "../api";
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
  }, [selectedId]);

  async function handleVerify() {
    if (!selected) return;
    setVerifying(true);
    setVerifyError("");
    try {
      const res = await verifyInspection(selected.inspection_id);
      setVerifyResult(res);
    } catch (err) {
      setVerifyError(err.message || "Verification failed");
    } finally {
      setVerifying(false);
    }
  }

  const productOptions = useMemo(
    () => Array.from(new Set(inspections.map((i) => i.product_id))).sort(),
    [inspections]
  );

  return (
    <div className="space-y-5">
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
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-900"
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
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} aria-hidden="true" />
            <span>Refresh</span>
          </button>
        </div>
      </section>

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
        {/* Inspection Table */}
        <section className="rounded-2xl border border-slate-200 bg-white shadow-xs xl:col-span-7">
          <div className="flex items-center justify-between border-b border-slate-200 px-4 py-3">
            <h2 id={`${uid}-table-caption`} className="text-sm font-bold text-slate-900">
              Inspection Audit Ledger ({filtered.length})
            </h2>
            <span className="text-xs text-slate-500">Select a row to inspect &amp; verify</span>
          </div>

          <div
            tabIndex={0}
            role="region"
            aria-labelledby={`${uid}-table-caption`}
            className="max-h-[34rem] overflow-auto"
          >
            <table className="min-w-full border-separate border-spacing-0 text-left text-xs">
              <caption className="sr-only">
                Warehouse PCB receiving inspection history and blockchain provenance status
              </caption>
              <thead className="sticky top-0 z-10 bg-slate-100 text-[11px] font-bold uppercase tracking-wider text-slate-600">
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
                    Human Decision
                  </th>
                  <th scope="col" className="border-b border-slate-200 px-3 py-2.5">
                    On-Chain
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
                          isSelected ? "bg-sky-50/90" : "hover:bg-slate-50"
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
                        </th>
                        <td className="whitespace-nowrap px-3 py-2.5 font-mono text-slate-700">
                          {item.shipment_id}
                        </td>
                        <td className="whitespace-nowrap px-3 py-2.5 font-medium text-slate-800">
                          {item.product_id}
                        </td>
                        <td className="whitespace-nowrap px-3 py-2.5 text-right font-mono font-semibold text-slate-900">
                          {item.anomaly_score != null && Number.isFinite(Number(item.anomaly_score))
                            ? Number(item.anomaly_score).toFixed(4)
                            : "—"}
                        </td>
                        <td className="whitespace-nowrap px-3 py-2.5">
                          <TriageIndicator recommendation={item.ai_recommendation} compact />
                        </td>
                        <td className="whitespace-nowrap px-3 py-2.5">
                          {item.human_decision ? (
                            <span className="rounded-md bg-slate-100 px-2 py-0.5 font-semibold text-slate-800">
                              {item.human_decision.final_decision}
                            </span>
                          ) : (
                            <span className="text-slate-400">Pending</span>
                          )}
                        </td>
                        <td className="whitespace-nowrap px-3 py-2.5">
                          <span
                            className={`rounded-full px-2 py-0.5 font-semibold ${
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

        {/* Detail & Cryptographic Tamper Verification Drawer/Panel */}
        <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs xl:col-span-5">
          {!selected ? (
            <div className="flex h-full min-h-80 flex-col items-center justify-center text-center text-slate-500">
              <ShieldCheck className="mb-2 h-8 w-8 text-slate-300" aria-hidden="true" />
              <p className="text-sm font-semibold text-slate-700">No Inspection Selected</p>
              <p className="mt-1 text-xs">
                Click any inspection ID in the ledger to review images and verify provenance.
              </p>
            </div>
          ) : (
            <div className="space-y-4">
              <div className="flex flex-wrap items-start justify-between gap-2 border-b border-slate-200 pb-3">
                <div>
                  <h2 className="font-mono text-sm font-bold text-slate-900">
                    {selected.inspection_id}
                  </h2>
                  <p className="text-xs text-slate-500">
                    {selected.shipment_id} · {selected.product_id} · {selected.model_version}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={handleVerify}
                  disabled={verifying}
                  className="inline-flex min-h-9 items-center gap-1.5 rounded-xl bg-slate-900 px-3.5 py-1.5 text-xs font-bold text-white shadow-xs hover:bg-slate-800 disabled:opacity-50"
                >
                  <ShieldCheck className="h-4 w-4" aria-hidden="true" />
                  <span>{verifying ? "Verifying..." : "Verify Evidence On-Chain"}</span>
                </button>
              </div>

              {verifyError && (
                <div
                  role="alert"
                  className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs font-medium text-rose-800"
                >
                  {verifyError}
                </div>
              )}

              {verifyResult && (
                <div
                  role={verifyResult.verified ? "status" : "alert"}
                  className={`rounded-xl border p-4 text-xs ${
                    verifyResult.verdict === "VERIFIED"
                      ? "border-emerald-300 bg-emerald-50 text-emerald-950"
                      : "border-rose-300 bg-rose-50 text-rose-950"
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 font-bold">
                      {verifyResult.verdict === "VERIFIED" ? (
                        <CheckCircle2 className="h-5 w-5 text-emerald-700" aria-hidden="true" />
                      ) : (
                        <AlertOctagon className="h-5 w-5 text-rose-700" aria-hidden="true" />
                      )}
                      <span className="text-sm">{verifyResult.verdict}</span>
                    </div>
                    <span className="rounded-full bg-white/80 px-2.5 py-0.5 font-mono text-[11px] font-semibold">
                      {verifyResult.verification_scope}
                    </span>
                  </div>

                  <p className="mt-2 leading-relaxed">{verifyResult.details}</p>

                  <dl className="mt-3 space-y-1.5 rounded-lg bg-white/80 p-2.5 font-mono text-[11px]">
                    <div>
                      <dt className="text-slate-500">Stored DB Hash</dt>
                      <dd className="break-all text-slate-900">
                        {verifyResult.stored_evidence_hash}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-slate-500">Recomputed Hash (Disk Image + DB Metadata)</dt>
                      <dd className="break-all text-slate-900">
                        {verifyResult.recomputed_evidence_hash}
                      </dd>
                    </div>
                    {verifyResult.on_chain_record && (
                      <div>
                        <dt className="text-slate-500">Immutable On-Chain Hash</dt>
                        <dd className="break-all text-slate-900">
                          {verifyResult.on_chain_record.evidence_hash}
                        </dd>
                      </div>
                    )}
                    <div className="flex flex-wrap gap-3 pt-1">
                      <span>
                        DB Match:{" "}
                        <strong>{verifyResult.db_hash_matches ? "YES" : "NO"}</strong>
                      </span>
                      <span>
                        On-Chain Match:{" "}
                        <strong>
                          {verifyResult.on_chain_verified == null
                            ? "OFFLINE"
                            : verifyResult.on_chain_verified
                              ? "YES"
                              : "NO"}
                        </strong>
                      </span>
                    </div>
                  </dl>
                </div>
              )}

              <div className="grid grid-cols-2 gap-3">
                <figure className="overflow-hidden rounded-xl border border-slate-200">
                  <figcaption className="border-b border-slate-200 bg-slate-50 px-2.5 py-1.5 text-[11px] font-semibold text-slate-700">
                    Original PCB
                  </figcaption>
                  <img
                    src={resolveAssetUrl(selected.image_url)}
                    alt={`Original PCB for ${selected.inspection_id}`}
                    className="aspect-square w-full bg-slate-900 object-contain"
                  />
                </figure>
                <figure className="overflow-hidden rounded-xl border border-slate-200">
                  <figcaption className="border-b border-slate-200 bg-slate-50 px-2.5 py-1.5 text-[11px] font-semibold text-slate-700">
                    Heatmap Overlay
                  </figcaption>
                  <img
                    src={resolveAssetUrl(selected.heatmap_url)}
                    alt={`Anomaly heatmap for ${selected.inspection_id}`}
                    className="aspect-square w-full bg-slate-900 object-contain"
                  />
                </figure>
              </div>

              <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs">
                <div className="font-semibold text-slate-800">Human Review &amp; Notes</div>
                {selected.human_decision ? (
                  <div className="mt-1 space-y-1 text-slate-700">
                    <div>
                      Decision: <strong>{selected.human_decision.final_decision}</strong> by{" "}
                      <span className="font-mono">{selected.human_decision.inspector_id}</span>
                    </div>
                    <div>
                      Comments: {selected.human_decision.comments || "No comments provided."}
                    </div>
                    <div className="break-all font-mono text-[11px] text-slate-500">
                      Decision Hash: {selected.human_decision.decision_hash}
                    </div>
                  </div>
                ) : (
                  <p className="mt-1 text-slate-500">Awaiting human sign-off.</p>
                )}
              </div>

              <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs">
                <div className="mb-1.5 font-semibold text-slate-800">Blockchain Audit Trail</div>
                <ul className="space-y-1.5">
                  {(selected.blockchain_records || []).map((rec) => (
                    <li
                      key={rec.record_id}
                      className="rounded-lg border border-slate-200 bg-white px-2.5 py-2"
                    >
                      <div className="flex items-center justify-between">
                        <span className="font-bold text-slate-800">{rec.stage}</span>
                        <span className="font-mono text-[11px] font-semibold text-slate-600">
                          {rec.status}
                          {rec.block_number != null ? ` · #${rec.block_number}` : ""}
                        </span>
                      </div>
                      {rec.tx_hash && (
                        <div className="mt-0.5 break-all font-mono text-[11px] text-slate-500">
                          {rec.tx_hash}
                        </div>
                      )}
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
