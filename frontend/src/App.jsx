import { useCallback, useEffect, useRef, useState } from "react";
import {
  BarChart3,
  Boxes,
  History,
  ScanLine,
} from "lucide-react";
import {
  fetchHealth,
  fetchInspections,
  fetchProducts,
  fetchShipments,
} from "./api";
import ArchitectureModal from "./components/ArchitectureModal";
import EvaluationAnalyticsTab from "./components/EvaluationAnalyticsTab";
import HistoryAuditTab from "./components/HistoryAuditTab";
import LiveInspectionTab from "./components/LiveInspectionTab";
import ProductsShipmentsTab from "./components/ProductsShipmentsTab";
import StatusHeader from "./components/StatusHeader";

const TABS = [
  { id: "inspect", label: "Live Receiving Inspection", icon: ScanLine },
  { id: "history", label: "Inspection History & Tamper Audit", icon: History },
  { id: "catalog", label: "Products & Shipments", icon: Boxes },
  { id: "analytics", label: "Research & Model Evaluation", icon: BarChart3 },
];

export default function App() {
  const [activeTab, setActiveTab] = useState("inspect");
  const [archOpen, setArchOpen] = useState(false);
  const tabRefs = useRef([]);

  const [health, setHealth] = useState(null);
  const [healthError, setHealthError] = useState("");
  const [refreshingHealth, setRefreshingHealth] = useState(false);

  const [products, setProducts] = useState([]);
  const [shipments, setShipments] = useState([]);
  const [inspections, setInspections] = useState([]);
  const [loadingInspections, setLoadingInspections] = useState(false);
  const wasOfflineRef = useRef(false);

  const refreshCoreData = useCallback(async () => {
    setLoadingInspections(true);
    try {
      const [prods, ships, insps] = await Promise.all([
        fetchProducts(),
        fetchShipments(),
        fetchInspections(),
      ]);
      setProducts(prods);
      setShipments(ships);
      setInspections(insps);
    } catch {
      // Handled by header health status indicator
    } finally {
      setLoadingInspections(false);
    }
  }, []);

  const refreshHealth = useCallback(async () => {
    setRefreshingHealth(true);
    try {
      const data = await fetchHealth();
      setHealth(data);
      setHealthError("");
      if (wasOfflineRef.current) {
        wasOfflineRef.current = false;
        refreshCoreData();
      }
    } catch (err) {
      wasOfflineRef.current = true;
      setHealth(null);
      setHealthError(err.message || "API offline");
    } finally {
      setRefreshingHealth(false);
    }
  }, [refreshCoreData]);

  useEffect(() => {
    refreshHealth();
    refreshCoreData();
    const timer = setInterval(refreshHealth, 10000);
    return () => clearInterval(timer);
  }, [refreshHealth, refreshCoreData]);

  function handleTabKeyDown(e, index) {
    if (e.key !== "ArrowRight" && e.key !== "ArrowLeft") return;
    e.preventDefault();
    const delta = e.key === "ArrowRight" ? 1 : -1;
    const nextIdx = (index + delta + TABS.length) % TABS.length;
    const nextTab = TABS[nextIdx];
    setActiveTab(nextTab.id);
    tabRefs.current[nextIdx]?.focus();
    tabRefs.current[nextIdx]?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }

  return (
    <div className="min-h-screen bg-slate-100 text-slate-900">
      <StatusHeader
        health={health}
        healthError={healthError}
        refreshing={refreshingHealth}
        onRefresh={() => {
          refreshHealth();
          refreshCoreData();
        }}
        onOpenArchitecture={() => setArchOpen(true)}
      />

      <div className="no-print border-b border-slate-200 bg-white/95 shadow-2xs">
        <div className="mx-auto max-w-[90rem] px-4 sm:px-6">
          <div
            role="tablist"
            aria-label="Warehouse inspection dashboard sections"
            className="tab-scroller flex overflow-x-auto"
          >
            {TABS.map((tab, idx) => {
              const Icon = tab.icon;
              const selected = activeTab === tab.id;
              const badge =
                tab.id === "history" && inspections.length > 0
                  ? inspections.length
                  : tab.id === "catalog" && products.length > 0
                    ? products.length
                    : null;
              return (
                <button
                  key={tab.id}
                  ref={(el) => {
                    tabRefs.current[idx] = el;
                  }}
                  type="button"
                  role="tab"
                  id={`tab-${tab.id}`}
                  aria-selected={selected}
                  tabIndex={selected ? 0 : -1}
                  onClick={() => setActiveTab(tab.id)}
                  onKeyDown={(e) => handleTabKeyDown(e, idx)}
                  className={`relative flex flex-none items-center gap-2 px-4 py-3 text-sm font-semibold whitespace-nowrap transition ${
                    selected
                      ? "text-sky-700 after:absolute after:inset-x-0 after:bottom-0 after:border-b-[3px] after:border-sky-600"
                      : "text-slate-600 hover:text-slate-900"
                  }`}
                >
                  <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>{tab.label}</span>
                  {badge != null && (
                    <span
                      className={`rounded-full px-1.5 py-0.5 font-mono text-[10px] font-bold tabular-nums ${
                        selected
                          ? "bg-sky-100 text-sky-800"
                          : "bg-slate-100 text-slate-600"
                      }`}
                    >
                      {badge}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </div>
      </div>

      <main className="mx-auto max-w-[90rem] px-4 py-6 sm:px-6 print:max-w-none print:p-0">
        <div
          role="tabpanel"
          aria-labelledby="tab-inspect"
          hidden={activeTab !== "inspect"}
        >
          {activeTab === "inspect" && (
            <LiveInspectionTab
              products={products}
              shipments={shipments}
              onShipmentCreated={async () => {
                await refreshCoreData();
              }}
              onInspectionUpdated={async () => {
                await Promise.all([refreshCoreData(), refreshHealth()]);
              }}
            />
          )}
        </div>

        <div
          role="tabpanel"
          aria-labelledby="tab-history"
          hidden={activeTab !== "history"}
        >
          {activeTab === "history" && (
            <HistoryAuditTab
              inspections={inspections}
              loading={loadingInspections}
              onRefresh={refreshCoreData}
            />
          )}
        </div>

        <div
          role="tabpanel"
          aria-labelledby="tab-catalog"
          hidden={activeTab !== "catalog"}
        >
          {activeTab === "catalog" && (
            <ProductsShipmentsTab
              products={products}
              shipments={shipments}
              onProductCreated={async () => {
                await Promise.all([refreshCoreData(), refreshHealth()]);
              }}
              onShipmentCreated={async () => {
                await refreshCoreData();
              }}
            />
          )}
        </div>

        <div
          role="tabpanel"
          aria-labelledby="tab-analytics"
          hidden={activeTab !== "analytics"}
        >
          {activeTab === "analytics" && <EvaluationAnalyticsTab />}
        </div>
      </main>

      <ArchitectureModal open={archOpen} onClose={() => setArchOpen(false)} />
    </div>
  );
}
