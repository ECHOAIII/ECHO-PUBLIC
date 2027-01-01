import assert from "node:assert/strict";
import {
  appendOperationalSample,
  buildOperationalSelfAssessment,
  OPERATIONAL_ASSESSMENT_INTERVAL,
  sanitizeOperationalMetricFields
} from "../src/brain/operational-self-assessment.mjs";

const healthy = [];
for (let index = 0; index < 10; index++) {
  appendOperationalSample(healthy, "stream_completed", { totalMs: 1200 + index * 50, firstTokenMs: 300 + index * 10 });
}
const healthyAssessment = buildOperationalSelfAssessment(healthy);
assert.equal(healthyAssessment.status, "healthy");
assert.equal(healthyAssessment.sampleCount, 10);
assert.equal(healthyAssessment.metrics.generationFailureRate, 0);
assert.equal(healthyAssessment.score, 100);
assert.equal(healthyAssessment.databaseChangesAllowed, false);
assert.equal(healthyAssessment.automaticCodeChangesAllowed, false);
assert.equal(healthyAssessment.observationScope, "current_worker_isolate_window");

const insufficient = buildOperationalSelfAssessment(healthy.slice(0, 9));
assert.equal(insufficient.status, "insufficient_samples");
assert.equal(insufficient.requiredSamples, OPERATIONAL_ASSESSMENT_INTERVAL);

const degraded = [];
for (let index = 0; index < 10; index++) {
  appendOperationalSample(degraded, "stream_completed", { totalMs: 40000, firstTokenMs: 9000 });
}
for (let index = 0; index < 3; index++) {
  appendOperationalSample(degraded, "output_quality_repair", {
    attempted: true,
    succeeded: index === 0,
    issues: ["joined_arabic_words"]
  });
}
const degradedAssessment = buildOperationalSelfAssessment(degraded);
assert.equal(degradedAssessment.status, "needs_attention");
assert.ok(degradedAssessment.findings.includes("high_total_latency_p95"));
assert.ok(degradedAssessment.findings.includes("high_first_token_latency_p95"));
assert.ok(degradedAssessment.findings.includes("frequent_output_quality_repairs"));
assert.ok(degradedAssessment.findings.includes("low_output_repair_success_rate"));
assert.equal(degradedAssessment.metrics.outputQualityRepairRate, 0.3);
assert.equal(degradedAssessment.metrics.outputRepairSuccessRate, 0.333);


const failures = [];
for (let index = 0; index < 7; index++) {
  appendOperationalSample(failures, "stream_completed", { totalMs: 1400, firstTokenMs: 250 });
}
for (let index = 0; index < 3; index++) {
  appendOperationalSample(failures, index === 0 ? "stream_failed" : "generation_failed", {
    totalMs: 12000,
    durationMs: 12000,
    errorType: "PRIVATE_ERROR_DETAILS",
    requestId: "private-request-id"
  });
}
const failureAssessment = buildOperationalSelfAssessment(failures);
assert.equal(failureAssessment.status, "needs_attention");
assert.equal(failureAssessment.sampleCount, 10);
assert.equal(failureAssessment.metrics.completedGenerations, 7);
assert.equal(failureAssessment.metrics.failedGenerations, 3);
assert.equal(failureAssessment.metrics.generationFailureRate, 0.3);
assert.ok(failureAssessment.findings.includes("high_generation_failure_rate"));
assert.equal(JSON.stringify(failures).includes("PRIVATE_ERROR_DETAILS"), false);
assert.equal(JSON.stringify(failures).includes("private-request-id"), false);


const trendEvents = [];
for (let index = 0; index < 10; index++) {
  appendOperationalSample(trendEvents, "stream_completed", { totalMs: 2000, firstTokenMs: 300 });
}
for (let index = 0; index < 10; index++) {
  appendOperationalSample(trendEvents, index < 4 ? "stream_failed" : "stream_completed", {
    totalMs: index < 4 ? 12000 : 5000,
    firstTokenMs: 500
  });
}
const trendAssessment = buildOperationalSelfAssessment(trendEvents);
assert.equal(trendAssessment.metrics.trend.earlierAttempts, 10);
assert.equal(trendAssessment.metrics.trend.recentAttempts, 10);
assert.equal(trendAssessment.metrics.trend.earlierFailureRate, 0);
assert.equal(trendAssessment.metrics.trend.recentFailureRate, 0.4);
assert.ok(trendAssessment.findings.includes("generation_failure_rate_trending_up"));
assert.ok(trendAssessment.findings.includes("generation_latency_trending_up"));

const safeMetric = sanitizeOperationalMetricFields({
  requestId: "private-request-id",
  intent: "private-user-intent",
  prompt: "private prompt",
  errorMessage: "private error text",
  totalMs: 1234,
  durationMs: 456,
  voiceMode: true,
  model: "@cf/example/model",
  issues: ["joined_arabic_words", "PRIVATE ERROR MESSAGE"]
});
assert.deepEqual(safeMetric, {
  totalMs: 1234,
  durationMs: 456,
  voiceMode: true,
  model: "@cf/example/model",
  issues: ["joined_arabic_words"]
});
assert.equal(JSON.stringify(safeMetric).includes("private-request-id"), false);
assert.equal(JSON.stringify(safeMetric).includes("private prompt"), false);

const bounded = [];
appendOperationalSample(bounded, "stream_completed", {
  totalMs: 123,
  firstTokenMs: 45,
  prompt: "PRIVATE USER PROMPT",
  requestId: "private-request-id",
  output: "PRIVATE ASSISTANT REPLY"
});
appendOperationalSample(bounded, "unapproved_event", { totalMs: 999 });
assert.deepEqual(bounded, [{ event: "stream_completed", totalMs: 123, firstTokenMs: 45 }]);
assert.equal(JSON.stringify(bounded).includes("PRIVATE"), false);
assert.equal(JSON.stringify(bounded).includes("private-request-id"), false);

const boundedWindow = [];
for (let index = 0; index < 250; index++) {
  appendOperationalSample(boundedWindow, "stream_completed", { totalMs: index, firstTokenMs: index / 2 });
}
assert.equal(boundedWindow.length, 200);
assert.equal(buildOperationalSelfAssessment(boundedWindow).sampleCount, 200);

console.log("ECHO operational self-assessment tests passed.");
