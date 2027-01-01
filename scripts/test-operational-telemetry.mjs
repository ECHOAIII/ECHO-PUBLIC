import assert from "node:assert/strict";
import test from "node:test";
import { createOperationalMetricPayload } from "../src/brain/operational-telemetry.mjs";

const base = {
  buildCommit: "a".repeat(40),
  version: "12.52",
  eventId: "b".repeat(32),
  timestamp: Date.now()
};

test("creates minimal stream metrics and ignores all unapproved fields", () => {
  const payload = createOperationalMetricPayload({
    ...base,
    event: "stream_completed",
    fields: {
      totalMs: 1200,
      firstTokenEndToEndMs: 250,
      requestId: "private-id",
      prompt: "private prompt",
      reply: "private reply",
      userId: "private-user"
    }
  });
  assert.deepEqual(payload, {
    ...base,
    event: "stream_completed",
    totalMs: 1200,
    firstTokenEndToEndMs: 250
  });
  assert.equal(JSON.stringify(payload).includes("private"), false);
});

test("creates generation success and failure samples with bounded duration only", () => {
  for (const event of ["generation_completed", "generation_failed"]) {
    const payload = createOperationalMetricPayload({
      ...base, event, fields: { durationMs: 900, errorType: "PRIVATE", model: "private-model" }
    });
    assert.deepEqual(payload, { ...base, event, durationMs: 900 });
  }
});

test("rejects malformed commit, version, event, identifier, timestamp, and latency", () => {
  const valid = { ...base, event: "stream_completed", fields: { totalMs: 100 } };
  for (const patch of [
    { buildCommit: "not-a-sha" },
    { version: "../bad" },
    { event: "user_message" },
    { eventId: "short" },
    { timestamp: Number.MAX_SAFE_INTEGER + 1 },
    { fields: { totalMs: -1 } },
    { fields: { totalMs: 400000 } }
  ]) {
    assert.equal(createOperationalMetricPayload({ ...valid, ...patch }), null);
  }
  assert.equal(createOperationalMetricPayload({ ...valid, event: "generation_completed" }), null);
});

console.log("ECHO operational telemetry client tests passed.");
