const LATENCY_BUCKETS_MS = [250, 500, 1000, 2000, 4000, 8000, 15000, 30000, 60000, 120000];

function percentile95(histogram) {
  const count = histogram.reduce((sum, value) => sum + value, 0);
  if (!count) return null;
  const target = Math.ceil(count * 0.95);
  let cumulative = 0;
  for (let index = 0; index < histogram.length; index++) {
    cumulative += histogram[index];
    if (cumulative >= target) return index < LATENCY_BUCKETS_MS.length ? LATENCY_BUCKETS_MS[index] : 120001;
  }
  return null;
}

function aggregate(buckets, commit, startMs, endMs) {
  const selected = buckets.filter(bucket =>
    bucket.buildCommit === commit &&
    Number.isSafeInteger(bucket.hour) &&
    bucket.hour * 3600000 >= startMs &&
    bucket.hour * 3600000 < endMs
  );
  const result = {
    attempts: 0, successes: 0, failures: 0, latencySamples: 0,
    latencyHistogram: Array(LATENCY_BUCKETS_MS.length + 1).fill(0)
  };
  for (const bucket of selected) {
    result.attempts += Number(bucket.attempts) || 0;
    result.successes += Number(bucket.successes) || 0;
    result.failures += Number(bucket.failures) || 0;
    result.latencySamples += Number(bucket.latencySamples) || 0;
    if (!Array.isArray(bucket.latencyHistogram) || bucket.latencyHistogram.length !== result.latencyHistogram.length) continue;
    for (let index = 0; index < result.latencyHistogram.length; index++) {
      const value = bucket.latencyHistogram[index];
      if (Number.isSafeInteger(value) && value >= 0) result.latencyHistogram[index] += value;
    }
  }
  result.failureRate = result.attempts ? result.failures / result.attempts : null;
  result.latencyP95Ms = percentile95(result.latencyHistogram);
  delete result.latencyHistogram;
  return result;
}

// This exact commit adds only the isolated rollback-PR validator workflow.
 // Its full GitHub commit diff was verified to contain no application/runtime
 // files. Keep the exception pinned to its immutable SHA, never its title.
const VERIFIED_NON_RUNTIME_COMMITS = new Set([
  "7061122705af4ced5fc53254071365ce76a2d527"
]);

export function isProductionBranchAlignedWithActiveRelease(commits, activeIndex) {
  if (!Array.isArray(commits) || !Number.isInteger(activeIndex) ||
      activeIndex < 0 || activeIndex >= commits.length) return false;
  return commits.slice(0, activeIndex).every(item => {
    const title = typeof item?.commit?.message === "string"
      ? item.commit.message.trim().split("\n")[0]
      : "";
    return title === "Build Cloudflare Dashboard Worker" ||
      VERIFIED_NON_RUNTIME_COMMITS.has(item?.sha);
  });
}

/**
 * Conservative release canary. Requires a full two-hour observation and at
 * least 30 attempts in both adjacent release windows. Missing data is
 * inconclusive, never a rollback signal.
 */
export function evaluateOperationalCanary({
  buckets,
  activeCommit,
  baselineCommit,
  activeDeployedAt,
  baselineDeployedAt,
  now = Date.now(),
  minAttempts = 30,
  minObservationMs = 2 * 60 * 60 * 1000,
  maxWindowMs = 24 * 60 * 60 * 1000
} = {}) {
  if (!Array.isArray(buckets) ||
      !/^[a-f0-9]{40}$/.test(activeCommit || "") ||
      !/^[a-f0-9]{40}$/.test(baselineCommit || "") ||
      activeCommit === baselineCommit ||
      !Number.isSafeInteger(activeDeployedAt) ||
      !Number.isSafeInteger(baselineDeployedAt) ||
      baselineDeployedAt >= activeDeployedAt ||
      !Number.isSafeInteger(now) ||
      now - activeDeployedAt < minObservationMs) {
    return { status: "inconclusive", reason: "insufficient_release_window" };
  }

  const baselineStart = Math.max(baselineDeployedAt, activeDeployedAt - maxWindowMs);
  const baseline = aggregate(buckets, baselineCommit, baselineStart, activeDeployedAt);
  const candidate = aggregate(buckets, activeCommit, activeDeployedAt, now);
  if (baseline.attempts < minAttempts || candidate.attempts < minAttempts ||
      baseline.latencyP95Ms === null || candidate.latencyP95Ms === null) {
    return {
      status: "inconclusive",
      reason: "insufficient_samples",
      baselineAttempts: baseline.attempts,
      candidateAttempts: candidate.attempts
    };
  }

  const failureDelta = candidate.failureRate - baseline.failureRate;
  const latencyDelta = candidate.latencyP95Ms - baseline.latencyP95Ms;
  const failureRegression = candidate.failureRate >= Math.max(0.15, baseline.failureRate * 2) &&
    failureDelta >= 0.10;
  const latencyRegression = candidate.latencyP95Ms >= Math.max(3000, baseline.latencyP95Ms * 1.75) &&
    latencyDelta >= 1500;

  const result = {
    status: failureRegression || latencyRegression ? "regression_suspected" : "healthy",
    reason: failureRegression ? "generation_failure_rate_regression"
      : latencyRegression ? "response_latency_regression" : "no_significant_regression",
    baselineCommit,
    activeCommit,
    baselineAttempts: baseline.attempts,
    candidateAttempts: candidate.attempts,
    baselineFailureRate: Number(baseline.failureRate.toFixed(4)),
    candidateFailureRate: Number(candidate.failureRate.toFixed(4)),
    baselineP95Ms: baseline.latencyP95Ms,
    candidateP95Ms: candidate.latencyP95Ms,
    failureDelta: Number(failureDelta.toFixed(4)),
    latencyDeltaMs: latencyDelta,
    observationMs: now - activeDeployedAt
  };
  return result;
}

export function confirmRepeatedRegression(previous, current, now = Date.now(), minIntervalMs = 10 * 60 * 1000, maxIntervalMs = 45 * 60 * 1000) {
  if (!current || current.status !== "regression_suspected") {
    return { count: 0, confirmed: false, fingerprint: null };
  }
  const fingerprint = current.reason + ":" + current.activeCommit;
  const previousValid = previous && previous.fingerprint === fingerprint &&
    Number.isSafeInteger(previous.timestamp) &&
    now - previous.timestamp >= minIntervalMs &&
    now - previous.timestamp <= maxIntervalMs;
  const count = previousValid ? Math.min(2, (previous.count || 1) + 1) : 1;
  return { count, confirmed: count >= 2, fingerprint, timestamp: now };
}
