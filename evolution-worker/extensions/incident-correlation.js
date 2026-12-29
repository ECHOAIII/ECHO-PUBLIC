/**
 * Deterministic incident correlation for sanitized ECHO telemetry.
 * Stateless by design: creates stable grouping keys without storing user data.
 * Never include message text, tokens, cookies, secrets, or attachment contents.
 */
const normalize = (value, max = 100) => typeof value === "string"
  ? value.toLowerCase().replace(/[\u0000-\u001f\u007f]/g, " ")
      .replace(/\s+/g, " ").trim().slice(0, max)
  : "";

export function incidentMaterial(report = {}) {
  const component = normalize(report.component, 32) || "unknown";
  const code = normalize(report.errorCode, 32) || "unknown";
  const route = normalize(report.route, 100)
    .replace(/[0-9a-f]{8}-[0-9a-f-]{27,}/g, ":id")
    .replace(/\b\d{2,}\b/g, ":n");
  const status = Number.isInteger(report.status) ? report.status : 0;
  return [component, code, String(status), route || "/"].join("|");
}

export async function createIncidentKey(report = {}) {
  const material = incidentMaterial(report);
  const bytes = new TextEncoder().encode(material);
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  const hex = Array.from(new Uint8Array(digest), byte =>
    byte.toString(16).padStart(2, "0")
  ).join("");
  return "inc_" + hex.slice(0, 20);
}

export function compareIncidentKeys(left, right) {
  return typeof left === "string" && left.length > 4 && left === right;
}
