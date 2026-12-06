import { useId, useState } from "react";
import { Boxes, PackageCheck, Plus } from "lucide-react";
import { createProduct, createShipment } from "../api";

export default function ProductsShipmentsTab({
  products,
  shipments,
  onProductCreated,
  onShipmentCreated,
}) {
  const uid = useId();

  // Shipment form
  const [shipId, setShipId] = useState("");
  const [supplier, setSupplier] = useState("");
  const [notes, setNotes] = useState("");
  const [shipSaving, setShipSaving] = useState(false);
  const [shipMsg, setShipMsg] = useState("");
  const [shipErr, setShipErr] = useState("");

  // Product form
  const [prodId, setProdId] = useState("");
  const [prodName, setProdName] = useState("");
  const [pcbSubset, setPcbSubset] = useState("pcb1");
  const [tLow, setTLow] = useState("");
  const [tHigh, setTHigh] = useState("");
  const [prodSaving, setProdSaving] = useState(false);
  const [prodMsg, setProdMsg] = useState("");
  const [prodErr, setProdErr] = useState("");

  async function handleAddShipment(e) {
    e.preventDefault();
    if (!supplier.trim()) {
      setShipErr("Supplier name is required.");
      return;
    }
    setShipSaving(true);
    setShipErr("");
    setShipMsg("");
    try {
      const created = await createShipment({
        shipment_id: shipId.trim() || null,
        supplier_name: supplier.trim(),
        notes: notes.trim(),
      });
      await onShipmentCreated(created);
      setShipId("");
      setSupplier("");
      setNotes("");
      setShipMsg(`Registered shipment ${created.shipment_id}.`);
    } catch (err) {
      setShipErr(err.message || "Failed to register shipment");
    } finally {
      setShipSaving(false);
    }
  }

  async function handleAddProduct(e) {
    e.preventDefault();
    if (!prodId.trim() || !prodName.trim()) {
      setProdErr("Product ID and Profile Name are required.");
      return;
    }
    setProdSaving(true);
    setProdErr("");
    setProdMsg("");
    try {
      const payload = {
        product_id: prodId.trim(),
        name: prodName.trim(),
        pcb_subset: pcbSubset,
      };
      if (tLow.trim() !== "") {
        const parsedLow = Number(tLow);
        if (!Number.isFinite(parsedLow) || parsedLow < 0) {
          throw new Error("T_low must be a non-negative number.");
        }
        payload.t_low = parsedLow;
      }
      if (tHigh.trim() !== "") {
        const parsedHigh = Number(tHigh);
        if (!Number.isFinite(parsedHigh) || parsedHigh < 0) {
          throw new Error("T_high must be a non-negative number.");
        }
        payload.t_high = parsedHigh;
      }
      if (
        payload.t_low != null &&
        payload.t_high != null &&
        payload.t_low > payload.t_high
      ) {
        throw new Error("T_low must be less than or equal to T_high.");
      }

      const created = await createProduct(payload);
      await onProductCreated(created);
      setProdId("");
      setProdName("");
      setTLow("");
      setTHigh("");
      setProdMsg(`Registered product profile ${created.product_id}.`);
    } catch (err) {
      setProdErr(err.message || "Failed to register product");
    } finally {
      setProdSaving(false);
    }
  }

  return (
    <div className="space-y-6">
      {/* Product Profiles Section */}
      <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <PackageCheck className="h-5 w-5 text-sky-700" aria-hidden="true" />
            <div>
              <h2 id={`${uid}-prod-cap`} className="text-base font-bold text-slate-900">
                Registered PCB Product Profiles ({products.length})
              </h2>
              <p className="text-xs text-slate-500">
                Calibrated thresholds loaded from Phase 2 evaluation artifacts
              </p>
            </div>
          </div>
        </div>

        <div tabIndex={0} role="region" aria-labelledby={`${uid}-prod-cap`} className="overflow-x-auto">
          <table className="min-w-full border-separate border-spacing-0 text-left text-xs">
            <caption className="sr-only">Calibrated PCB product profiles</caption>
            <thead className="bg-slate-100 text-[11px] font-bold uppercase tracking-wider text-slate-600">
              <tr>
                <th scope="col" className="border-b border-slate-200 px-3 py-2.5">Product ID</th>
                <th scope="col" className="border-b border-slate-200 px-3 py-2.5">Name</th>
                <th scope="col" className="border-b border-slate-200 px-3 py-2.5">Subset</th>
                <th scope="col" className="border-b border-slate-200 px-3 py-2.5">Active Model</th>
                <th scope="col" className="border-b border-slate-200 px-3 py-2.5 text-right">T_low</th>
                <th scope="col" className="border-b border-slate-200 px-3 py-2.5 text-right">T_high</th>
                <th scope="col" className="border-b border-slate-200 px-3 py-2.5 text-right">T_opt</th>
                <th scope="col" className="border-b border-slate-200 px-3 py-2.5 text-right">T_pix</th>
                <th scope="col" className="border-b border-slate-200 px-3 py-2.5">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {products.map((p) => (
                <tr key={p.product_id} className="hover:bg-slate-50">
                  <th scope="row" className="px-3 py-2.5 font-mono font-bold text-slate-900">
                    {p.product_id}
                  </th>
                  <td className="px-3 py-2.5 text-slate-800">{p.name}</td>
                  <td className="px-3 py-2.5 font-mono uppercase text-slate-700">{p.pcb_subset}</td>
                  <td className="px-3 py-2.5 font-mono text-slate-700">{p.active_model_version}</td>
                  <td className="px-3 py-2.5 text-right font-mono tabular-nums text-emerald-700">
                    {Number.isFinite(Number(p.t_low)) ? Number(p.t_low).toFixed(6) : "—"}
                  </td>
                  <td className="px-3 py-2.5 text-right font-mono tabular-nums text-rose-700">
                    {Number.isFinite(Number(p.t_high)) ? Number(p.t_high).toFixed(6) : "—"}
                  </td>
                  <td className="px-3 py-2.5 text-right font-mono tabular-nums text-slate-700">
                    {Number.isFinite(Number(p.t_opt)) ? Number(p.t_opt).toFixed(6) : "—"}
                  </td>
                  <td className="px-3 py-2.5 text-right font-mono tabular-nums text-slate-700">
                    {Number.isFinite(Number(p.t_pix)) ? Number(p.t_pix).toFixed(6) : "—"}
                  </td>
                  <td className="px-3 py-2.5">
                    <span className="rounded-full bg-emerald-100 px-2 py-0.5 font-semibold text-emerald-800">
                      {p.status}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <form onSubmit={handleAddProduct} className="mt-5 rounded-xl border border-slate-200 bg-slate-50 p-4">
          <h3 className="mb-3 flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-slate-700">
            <Plus className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Register Custom Product Profile</span>
          </h3>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
            <div>
              <label htmlFor={`${uid}-pid`} className="mb-1 block text-xs font-medium text-slate-700">
                Product ID *
              </label>
              <input
                id={`${uid}-pid`}
                type="text"
                required
                value={prodId}
                onChange={(e) => setProdId(e.target.value)}
                placeholder="PCB-005"
                className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-sm"
              />
            </div>
            <div>
              <label htmlFor={`${uid}-pname`} className="mb-1 block text-xs font-medium text-slate-700">
                Profile Name *
              </label>
              <input
                id={`${uid}-pname`}
                type="text"
                required
                value={prodName}
                onChange={(e) => setProdName(e.target.value)}
                placeholder="High-Precision PCB Line B"
                className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-sm"
              />
            </div>
            <div>
              <label htmlFor={`${uid}-psubset`} className="mb-1 block text-xs font-medium text-slate-700">
                Model Subset *
              </label>
              <select
                id={`${uid}-psubset`}
                value={pcbSubset}
                onChange={(e) => setPcbSubset(e.target.value)}
                className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-sm"
              >
                <option value="pcb1">pcb1</option>
                <option value="pcb2">pcb2</option>
                <option value="pcb3">pcb3</option>
                <option value="pcb4">pcb4</option>
              </select>
            </div>
            <div>
              <label htmlFor={`${uid}-tlow`} className="mb-1 block text-xs font-medium text-slate-700">
                T_low (optional)
              </label>
              <input
                id={`${uid}-tlow`}
                type="number"
                step="0.000001"
                min="0"
                value={tLow}
                onChange={(e) => setTLow(e.target.value)}
                placeholder="Auto calibrated"
                className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-sm"
              />
            </div>
            <div>
              <label htmlFor={`${uid}-thigh`} className="mb-1 block text-xs font-medium text-slate-700">
                T_high (optional)
              </label>
              <input
                id={`${uid}-thigh`}
                type="number"
                step="0.000001"
                min="0"
                value={tHigh}
                onChange={(e) => setTHigh(e.target.value)}
                placeholder="Auto calibrated"
                className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-sm"
              />
            </div>
          </div>
          <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
            <div className="text-xs">
              {prodErr && <span role="alert" className="font-medium text-rose-700">{prodErr}</span>}
              {prodMsg && <span aria-live="polite" className="font-medium text-emerald-700">{prodMsg}</span>}
            </div>
            <button
              type="submit"
              disabled={prodSaving}
              className="inline-flex min-h-9 items-center gap-1.5 rounded-lg bg-slate-900 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
            >
              {prodSaving ? "Registering..." : "Add Product Profile"}
            </button>
          </div>
        </form>
      </section>

      {/* Shipments Section */}
      <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
        <div className="mb-4 flex items-center gap-2">
          <Boxes className="h-5 w-5 text-sky-700" aria-hidden="true" />
          <div>
            <h2 id={`${uid}-ship-cap`} className="text-base font-bold text-slate-900">
              Incoming Receiving Shipments ({shipments.length})
            </h2>
            <p className="text-xs text-slate-500">
              Supplier batches linked to receiving inspections
            </p>
          </div>
        </div>

        <div tabIndex={0} role="region" aria-labelledby={`${uid}-ship-cap`} className="overflow-x-auto">
          <table className="min-w-full border-separate border-spacing-0 text-left text-xs">
            <caption className="sr-only">Incoming PCB shipments</caption>
            <thead className="bg-slate-100 text-[11px] font-bold uppercase tracking-wider text-slate-600">
              <tr>
                <th scope="col" className="border-b border-slate-200 px-3 py-2.5">Shipment ID</th>
                <th scope="col" className="border-b border-slate-200 px-3 py-2.5">Supplier Name</th>
                <th scope="col" className="border-b border-slate-200 px-3 py-2.5">Received At</th>
                <th scope="col" className="border-b border-slate-200 px-3 py-2.5">PO / Notes</th>
                <th scope="col" className="border-b border-slate-200 px-3 py-2.5 text-right">Inspections</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {shipments.length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-4 py-8 text-center text-slate-500">
                    No shipments registered yet.
                  </td>
                </tr>
              ) : (
                shipments.map((s) => (
                  <tr key={s.shipment_id} className="hover:bg-slate-50">
                    <th scope="row" className="px-3 py-2.5 font-mono font-bold text-slate-900">
                      {s.shipment_id}
                    </th>
                    <td className="px-3 py-2.5 text-slate-800">{s.supplier_name}</td>
                    <td className="px-3 py-2.5 font-mono text-slate-600">
                      {s.received_at ? new Date(s.received_at).toLocaleString() : "—"}
                    </td>
                    <td className="px-3 py-2.5 text-slate-700">{s.notes || "—"}</td>
                    <td className="px-3 py-2.5 text-right font-mono font-semibold text-slate-900">
                      {s.inspection_count ?? 0}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        <form onSubmit={handleAddShipment} className="mt-5 rounded-xl border border-slate-200 bg-slate-50 p-4">
          <h3 className="mb-3 flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-slate-700">
            <Plus className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Register New Shipment</span>
          </h3>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div>
              <label htmlFor={`${uid}-sid`} className="mb-1 block text-xs font-medium text-slate-700">
                Shipment ID (optional)
              </label>
              <input
                id={`${uid}-sid`}
                type="text"
                value={shipId}
                onChange={(e) => setShipId(e.target.value)}
                placeholder="Auto-generated if blank"
                className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-sm"
              />
            </div>
            <div>
              <label htmlFor={`${uid}-ssup`} className="mb-1 block text-xs font-medium text-slate-700">
                Supplier Name *
              </label>
              <input
                id={`${uid}-ssup`}
                type="text"
                required
                value={supplier}
                onChange={(e) => setSupplier(e.target.value)}
                placeholder="Apex PCB Electronics"
                className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-sm"
              />
            </div>
            <div>
              <label htmlFor={`${uid}-snotes`} className="mb-1 block text-xs font-medium text-slate-700">
                PO Number / Notes
              </label>
              <input
                id={`${uid}-snotes`}
                type="text"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="PO-2026-4410 · Dock 2"
                className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-sm"
              />
            </div>
          </div>
          <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
            <div className="text-xs">
              {shipErr && <span role="alert" className="font-medium text-rose-700">{shipErr}</span>}
              {shipMsg && <span aria-live="polite" className="font-medium text-emerald-700">{shipMsg}</span>}
            </div>
            <button
              type="submit"
              disabled={shipSaving}
              className="inline-flex min-h-9 items-center gap-1.5 rounded-lg bg-slate-900 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
            >
              {shipSaving ? "Saving..." : "Register Shipment"}
            </button>
          </div>
        </form>
      </section>
    </div>
  );
}
