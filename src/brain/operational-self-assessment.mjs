const MAX_WINDOW = 200;
const MIN_ATTEMPTS = 10;
const MIN_TREND_ATTEMPTS_PER_PERIOD = 5;

function finiteNonNegative(value) {
  const number = Number(value);
  return Number.isFinite(number) && number >= 0 ? number : null;
}

function percentile(values, fraction) {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.max(0, Math.ceil(sorted.length * fraction) - 1)];
}

function countQualityRepairs(events) {
  return events.filter(event =>
    event?.event === "output_quality_repair" ||
    event?.event === "stream_output_quality_repair"
  );
}

/**
 * Evaluates only content-free operational measurements from the current isolate.
 * It never reads prompts, replies, user IDs, conversation IDs, files, or databases.
 * The caller owns the rolling window; this function has no persistence or side effects.
 */
export function buildOperationalSelfAssessment(events = []) {
  const safeEvents = Array.isArray(events) ? events.slice(-MAX_WINDOW) : [];
  const completions = safeEvents.filter(event => event?.event === "stream_completed");
  const failures = safeEvents.filter(event => event?.event === "stream_failed" || event?.event === "generation_failed");
  const attempts = completions.length + failures.length;
  const totalLatencies = completions.map(event => finiteNonNegative(event.totalMs)).filter(value => value !== null);
  const firstTokenLatencies = completions.map(event => finiteNonNegative(event.firstTokenMs)).filter(value => value !== null);
  const repairs = countQualityRepairs(safeEvents);
  const attemptedRepairs = repairs.filter(event => event.attempted === true);
  const successfulRepairs = repairs.filter(event => event.succeeded === true);
  const findings = [];

  if (attempts < MIN_ATTEMPTS) {
    return {
      status: "insufficient_samples",
      sampleCount: attempts,
      requiredSamples: MIN_ATTEMPTS,
      findings: [],
      databaseChangesAllowed: false,
      automaticCodeChangesAllowed: false
    };
  }

  const totalP95Ms = percentile(totalLatencies, 0.95);
  const firstTokenP95Ms = percentile(firstTokenLatencies, 0.95);
  const repairRate = completions.length ? repairs.length / completions.length : 0;
  const failureRate = failures.length / attempts;
  const repairSuccessRate = attemptedRepairs.length
    ? successfulRepairs.length / attemptedRepairs.length
    : null;

  const attemptEvents = safeEvents.filter(event =>
    event?.event === "stream_completed" ||
    event?.event === "stream_failed" ||
    event?.event === "generation_failed"
  );
  let trend = null;
  if (attemptEvents.length >= MIN_TREND_ATTEMPTS_PER_PERIOD * 2) {
    const midpoint = Math.floor(attemptEvents.length / 2);
    const earlier = attemptEvents.slice(0, midpoint);
    const recent = attemptEvents.slice(midpoint);
    const failureRateFor = period =>
      period.filter(event => event.event !== "stream_completed").length / period.length;
    const latencyFor = period => percentile(
      period.filter(event => event.event === "stream_completed")
        .map(event => finiteNonNegative(event.totalMs))
        .filter(value => value !== null),
      0.95
    );
    const earlierFailureRate = failureRateFor(earlier);
    const recentFailureRate = failureRateFor(recent);
    const earlierLatencyP95Ms = latencyFor(earlier);
    const recentLatencyP95Ms = latencyFor(recent);
    trend = {
      earlierAttempts: earlier.length,
      recentAttempts: recent.length,
      earlierFailureRate: Number(earlierFailureRate.toFixed(3)),
      recentFailureRate: Number(recentFailureRate.toFixed(3)),
      failureRateChange: Number((recentFailureRate - earlierFailureRate).toFixed(3)),
      earlierLatencyP95Ms,
      recentLatencyP95Ms,
      latencyP95ChangeRatio: earlierLatencyP95Ms > 0 && recentLatencyP95Ms !== null
        ? Number((recentLatencyP95Ms / earlierLatencyP95Ms).toFixed(3))
        : null
    };
    if (recentFailureRate > 0.15 && recentFailureRate - earlierFailureRate >= 0.1) {
      findings.push("generation_failure_rate_trending_up");
    }
    if (earlierLatencyP95Ms !== null && recentLatencyP95Ms !== null &&
        recentLatencyP95Ms >= earlierLatencyP95Ms * 1.5 &&
        recentLatencyP95Ms - earlierLatencyP95Ms >= 2000) {
      findings.push("generation_latency_trending_up");
    }
  }

  if (totalP95Ms !== null && totalP95Ms > 30000) findings.push("high_total_latency_p95");
  if (firstTokenP95Ms !== null && firstTokenP95Ms > 8000) findings.push("high_first_token_latency_p95");
  if (repairRate >= 0.25) findings.push("frequent_output_quality_repairs");
  if (failureRate > 0.15) findings.push("high_generation_failure_rate");
  if (attemptedRepairs.length >= 3 && repairSuccessRate < 0.7) findings.push("low_output_repair_success_rate");

  const penalty =
    (findings.includes("high_total_latency_p95") ? 25 : 0) +
    (findings.includes("high_first_token_latency_p95") ? 20 : 0) +
    (findings.includes("frequent_output_quality_repairs") ? 30 : 0) +
    (findings.includes("low_output_repair_success_rate") ? 25 : 0) +
    (findings.includes("high_generation_failure_rate") ? 35 : 0) +
    (findings.includes("generation_failure_rate_trending_up") ? 20 : 0) +
    (findings.includes("generation_latency_trending_up") ? 15 : 0);

  return {
    status: findings.length ? "needs_attention" : "healthy",
    sampleCount: attempts,
    metrics: {
      completedGenerations: completions.length,
      failedGenerations: failures.length,
      generationFailureRate: Number(failureRate.toFixed(3)),
      trend,
      totalLatencyP95Ms: totalP95Ms,
      firstTokenLatencyP95Ms: firstTokenP95Ms,
      outputQualityRepairRate: Number(repairRate.toFixed(3)),
      outputRepairAttempts: attemptedRepairs.length,
      outputRepairSuccessRate: repairSuccessRate === null ? null : Number(repairSuccessRate.toFixed(3))
    },
    score: Math.max(0, 100 - penalty),
    findings,
    observationScope: "current_worker_isolate_window",
    databaseChangesAllowed: false,
    automaticCodeChangesAllowed: false
  };
}

export function appendOperationalSample(window, event, fields = {}) {
  if (!Array.isArray(window) || !["stream_completed", "stream_failed", "generation_failed", "output_quality_repair", "stream_output_quality_repair"].includes(event)) return window;
  const sample = { event };
  for (const key of ["totalMs", "firstTokenMs", "attempted", "succeeded"]) {
    const value = key === "totalMs" && fields.totalMs === undefined ? fields.durationMs : fields[key];
    if (typeof value === "boolean") sample[key] = value;
    else {
      const number = finiteNonNegative(value);
      if (number !== null) sample[key] = number;
    }
  }
  if (Array.isArray(fields.issues)) {
    sample.issues = fields.issues
      .filter(value => typeof value === "string" && /^[a-z0-9_]{1,64}$/i.test(value))
      .slice(0, 8);
  }
  window.push(sample);
  if (window.length > MAX_WINDOW) window.splice(0, window.length - MAX_WINDOW);
  return window;
}

export const OPERATIONAL_ASSESSMENT_INTERVAL = 10;

/**
 * Whitelists content-free operational fields before writing structured logs.
 * Request IDs, intents, prompts, replies, exception messages and arbitrary
 * caller-provided properties are deliberately excluded.
 */
export function sanitizeOperationalMetricFields(fields = {}) {
  const safe = {};
  for (const key of [
    "totalMs", "durationMs", "firstTokenMs", "firstTokenEndToEndMs", "requestTotalMs",
    "providerSetupMs", "contextMs", "outputCharacters"
  ]) {
    const value = finiteNonNegative(fields?.[key]);
    if (value !== null) safe[key] = value;
  }
  for (const key of ["attempted", "succeeded", "voiceMode", "configured"]) {
    if (typeof fields?.[key] === "boolean") safe[key] = fields[key];
  }
  for (const key of ["model", "fromProvider", "toProvider", "errorType"]) {
    const value = fields?.[key];
    if (typeof value === "string" && /^[a-z0-9_.@/-]{1,100}$/i.test(value)) safe[key] = value;
  }
  if (Array.isArray(fields?.issues)) {
    safe.issues = fields.issues
      .filter(value => typeof value === "string" && /^[a-z0-9_]{1,64}$/i.test(value))
      .slice(0, 8);
  }
  return safe;
}
