/**
 * Model-editable diagnostics extension.
 * Pure functions only: no fetch, environment bindings, storage, or credentials.
 * Deterministic classification is the baseline; the model may add explanation,
 * but must never downgrade a known server-side failure.
 */
export function classifyReport(report = {}) {
  const status = Number.isInteger(report.status) ? report.status : 0;
  const code = typeof report.errorCode === "string" ? report.errorCode : "";

  if (status >= 500 || ["HTTP_500", "HTTP_502", "HTTP_503", "HTTP_504", "TIMEOUT"].includes(code)) {
    return { category: "server", severity: "high" };
  }

  if (status === 429 || code === "HTTP_429") {
    return { category: "rate-limit", severity: "normal" };
  }

  if (code === "NETWORK_ERROR") {
    return { category: "network", severity: "normal" };
  }

  if (status === 401 || status === 403 || code === "HTTP_401" || code === "HTTP_403") {
    return { category: "configuration", severity: "normal" };
  }

  if (status >= 400 || /^HTTP_4\d\d$/.test(code)) {
    return { category: "request", severity: "normal" };
  }

  if (code === "JAVASCRIPT_ERROR") {
    return { category: "unclassified", severity: "normal" };
  }

  return { category: "unclassified", severity: "low" };
}
