/**
 * Model-editable diagnostics extension.
 * Pure functions only: no fetch, environment bindings, storage, or credentials.
 */
export function classifyReport(report = {}) {
  const status = Number.isInteger(report.status) ? report.status : 0;
  if (status >= 500) return { category: "server", severity: "high" };
  if (status === 429) return { category: "rate-limit", severity: "normal" };
  if (status >= 400) return { category: "request", severity: "normal" };
  return { category: "unclassified", severity: "low" };
}
