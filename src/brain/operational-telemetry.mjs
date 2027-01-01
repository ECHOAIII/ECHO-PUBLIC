const ALLOWED_EVENTS = new Set([
  "generation_completed",
  "generation_failed",
  "stream_completed",
  "stream_failed"
]);

function boundedLatency(value) {
  return Number.isFinite(value) && value >= 0 && value <= 300000 ? value : null;
}

/**
 * Creates the only payload allowed to leave the primary Worker for operational
 * telemetry. Unknown properties are ignored; content and user identifiers are
 * never copied into the result.
 */
export function createOperationalMetricPayload(input = {}) {
  const { buildCommit, version, event, timestamp, eventId } = input;
  if (typeof buildCommit !== "string" || !/^[a-f0-9]{40}$/.test(buildCommit)) return null;
  if (typeof version !== "string" || !/^[0-9A-Za-z._-]{1,40}$/.test(version)) return null;
  if (!ALLOWED_EVENTS.has(event)) return null;
  if (typeof eventId !== "string" || !/^[a-f0-9]{32}$/.test(eventId)) return null;
  if (!Number.isSafeInteger(timestamp) || timestamp < 0) return null;

  const fields = input.fields && typeof input.fields === "object" && !Array.isArray(input.fields)
    ? input.fields
    : {};
  const payload = { eventId, buildCommit, version, event, timestamp };
  if (event.startsWith("stream_")) {
    const totalMs = boundedLatency(fields.totalMs);
    if (totalMs === null) return null;
    payload.totalMs = totalMs;
    const firstTokenEndToEndMs = boundedLatency(fields.firstTokenEndToEndMs);
    if (firstTokenEndToEndMs !== null) payload.firstTokenEndToEndMs = firstTokenEndToEndMs;
  } else {
    const durationMs = boundedLatency(fields.durationMs);
    if (durationMs === null) return null;
    payload.durationMs = durationMs;
  }
  return payload;
}
