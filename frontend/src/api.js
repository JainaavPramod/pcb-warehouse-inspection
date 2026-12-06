const API_BASE_URL = (import.meta.env.VITE_API_BASE_URL || "").replace(/\/$/, "");

export function resolveAssetUrl(path) {
  if (!path) return "";
  if (path.startsWith("http://") || path.startsWith("https://")) return path;
  return `${API_BASE_URL}${path.startsWith("/") ? path : `/${path}`}`;
}

async function requestJson(path, options = {}) {
  const response = await fetch(`${API_BASE_URL}${path}`, options);
  if (response.status === 204) {
    return null;
  }
  const contentType = response.headers.get("content-type") || "";
  const body = contentType.includes("application/json")
    ? await response.json()
    : await response.text();

  if (!response.ok) {
    let detail = `HTTP ${response.status}`;
    if (typeof body === "object" && body !== null && body.detail) {
      if (typeof body.detail === "string") {
        detail = body.detail;
      } else if (Array.isArray(body.detail)) {
        detail = body.detail
          .map((item) => {
            if (typeof item === "string") return item;
            const loc = Array.isArray(item.loc) ? item.loc.slice(1).join(".") : "";
            return loc ? `${loc}: ${item.msg}` : item.msg || JSON.stringify(item);
          })
          .join("; ");
      } else {
        detail = JSON.stringify(body.detail);
      }
    } else if (body) {
      detail = String(body);
    }
    throw new Error(detail);
  }
  return body;
}

export function fetchHealth() {
  return requestJson("/api/health");
}

export function fetchProducts() {
  return requestJson("/api/products");
}

export function createProduct(payload) {
  return requestJson("/api/products", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
}

export function fetchShipments() {
  return requestJson("/api/shipments");
}

export function createShipment(payload) {
  return requestJson("/api/shipments", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
}

export function fetchDemoSamples() {
  return requestJson("/api/demo/samples");
}

export function runInspection({ shipmentId, productId, file }) {
  const formData = new FormData();
  formData.append("shipment_id", shipmentId);
  formData.append("product_id", productId);
  formData.append("file", file);
  return requestJson("/api/inspections", {
    method: "POST",
    body: formData,
  });
}

export function fetchInspections(filters = {}) {
  const params = new URLSearchParams();
  if (filters.shipment_id) params.set("shipment_id", filters.shipment_id);
  if (filters.product_id) params.set("product_id", filters.product_id);
  if (filters.status) params.set("status", filters.status);
  if (filters.ai_recommendation) params.set("ai_recommendation", filters.ai_recommendation);
  const qs = params.toString();
  return requestJson(`/api/inspections${qs ? `?${qs}` : ""}`);
}

export function fetchInspection(inspectionId) {
  return requestJson(`/api/inspections/${encodeURIComponent(inspectionId)}`);
}

export function submitDecision(inspectionId, payload) {
  return requestJson(`/api/inspections/${encodeURIComponent(inspectionId)}/decision`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
}

export function verifyInspection(inspectionId) {
  return requestJson(`/api/inspections/${encodeURIComponent(inspectionId)}/verify`);
}

export function simulateTamper(inspectionId) {
  return requestJson(`/api/inspections/${encodeURIComponent(inspectionId)}/simulate-tamper`, {
    method: "POST",
  });
}

export function restoreEvidence(inspectionId) {
  return requestJson(`/api/inspections/${encodeURIComponent(inspectionId)}/restore-evidence`, {
    method: "POST",
  });
}

export function fetchEvaluationAnalytics() {
  return requestJson("/api/analytics/evaluation");
}

export function fetchAnalyticsFigures() {
  return requestJson("/api/analytics/figures");
}
