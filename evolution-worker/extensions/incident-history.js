/**
 * Privacy-safe incident lifecycle events.
 * Emits bounded structured records to the Worker log stream.
 * Does not persist data or access databases, request bodies, or secrets.
 */
const EVENTS = new Set([
  "incident_received",
  "diagnosis_completed",
  "repair_started",
  "repair_accepted",
  "repair_rejected",
  "repair_failed"
]);
const CATEGORIES = new Set([
  "server", "rate-limit", "request", "unclassified", "network", "configuration"
]);
const SEVERITIES = new Set(["low", "normal", "high", "critical"]);

const bounded = (value, max = 80) => typeof value === "string"
  ? value.replace(/[\\u0000-\\u001f\\u007f]/g, " ").replace(/\\s+/g, " ").trim().slice(0, max)
  : "";

export function createIncidentEvent(input = {}) {
  const event = EVENTS.has(input.event) ? input.event : null;
  const incidentKey = bounded(input.incidentKey, 32);
  if (!event || !/^inc_[a-f0-9]{20}$/.test(incidentKey)) {
    throw new TypeError("Invalid incident event.");
  }
  const record = {
    service: "ECHO Evolution",
    event,
    incidentKey,
    occurredAt: new Date().toISOString()
  };
  if (CATEGORIES.has(input.category)) record.category = input.category;
  if (SEVERITIES.has(input.severity)) record.severity = input.severity;
  if (typeof input.accepted === "boolean") record.accepted = input.accepted;
  if (Number.isInteger(input.status) && input.status >= 100 && input.status <= 599) {
    record.status = input.status;
  }
  if (typeof input.requestId === "string") {
    const requestId = bounded(input.requestId, 80);
    if (/^[a-f0-9-]{16,80}$/i.test(requestId)) record.requestId = requestId;
  }
  return record;
}

export function logIncidentEvent(input, logger = console) {
  const record = createIncidentEvent(input);
  logger.log(JSON.stringify(record));
  return record;
}
