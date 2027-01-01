import test from "node:test";
import assert from "node:assert/strict";
import { evaluateOperationalCanary, confirmRepeatedRegression, isProductionBranchAlignedWithActiveRelease } from "../src/operational-canary.js";

const HOUR = 3600000;
const baselineCommit = "a".repeat(40);
const activeCommit = "b".repeat(40);
const deployedAt = 100 * HOUR;
const baselineStart = 90 * HOUR;
const now = deployedAt + 4 * HOUR;

function histogram(count, bucketIndex = 2) {
  const result = Array(11).fill(0);
  result[bucketIndex] = count;
  return result;
}
function sample(commit, hour, attempts, failures, latencyIndex = 2) {
  return {
    buildCommit: commit, hour, attempts, failures, successes: attempts - failures,
    latencySamples: attempts, latencyHistogram: histogram(attempts, latencyIndex)
  };
}
function goodData() {
  return [
    sample(baselineCommit, 92, 20, 1, 2),
    sample(baselineCommit, 93, 20, 1, 2),
    sample(activeCommit, 101, 20, 1, 2),
    sample(activeCommit, 102, 20, 1, 2)
  ];
}

test("marks a release healthy when failure rate and latency stay stable", () => {
  const result = evaluateOperationalCanary({
    buckets: goodData(), activeCommit, baselineCommit,
    activeDeployedAt: deployedAt, baselineDeployedAt: baselineStart, now
  });
  assert.equal(result.status, "healthy");
  assert.equal(result.baselineAttempts, 40);
  assert.equal(result.candidateAttempts, 40);
});

test("detects a severe failure-rate regression only with sufficient samples", () => {
  const buckets = goodData();
  buckets.push(sample(activeCommit, 103, 20, 12, 2));
  const result = evaluateOperationalCanary({
    buckets, activeCommit, baselineCommit,
    activeDeployedAt: deployedAt, baselineDeployedAt: baselineStart, now: deployedAt + 5 * HOUR
  });
  assert.equal(result.status, "regression_suspected");
  assert.equal(result.reason, "generation_failure_rate_regression");
});

test("detects a severe P95 latency regression using merged histograms", () => {
  const buckets = goodData();
  buckets.push(sample(activeCommit, 103, 20, 1, 5));
  const result = evaluateOperationalCanary({
    buckets, activeCommit, baselineCommit,
    activeDeployedAt: deployedAt, baselineDeployedAt: baselineStart, now: deployedAt + 5 * HOUR
  });
  assert.equal(result.status, "regression_suspected");
  assert.equal(result.reason, "response_latency_regression");
});

test("insufficient samples or short observation never trigger rollback", () => {
  const tooFew = evaluateOperationalCanary({
    buckets: [sample(baselineCommit, 92, 20, 0), sample(activeCommit, 101, 20, 15)],
    activeCommit, baselineCommit, activeDeployedAt: deployedAt,
    baselineDeployedAt: baselineStart, now: deployedAt + 3 * HOUR
  });
  assert.equal(tooFew.status, "inconclusive");
  const tooSoon = evaluateOperationalCanary({
    buckets: goodData(), activeCommit, baselineCommit,
    activeDeployedAt: deployedAt, baselineDeployedAt: baselineStart, now: deployedAt + HOUR
  });
  assert.equal(tooSoon.status, "inconclusive");
});

test("invalid or stale deployment identity is inconclusive", () => {
  const result = evaluateOperationalCanary({
    buckets: goodData(), activeCommit, baselineCommit,
    activeDeployedAt: deployedAt, baselineDeployedAt: baselineStart, now,
  });
  assert.equal(result.status, "healthy");
  const stale = evaluateOperationalCanary({
    buckets: goodData(), activeCommit: "c".repeat(40), baselineCommit,
    activeDeployedAt: deployedAt, baselineDeployedAt: baselineStart, now
  });
  assert.equal(stale.status, "inconclusive");
});

test("requires two matching regression observations separated by time", () => {
  const current = { status: "regression_suspected", reason: "response_latency_regression", activeCommit };
  const first = confirmRepeatedRegression(null, current, now);
  assert.equal(first.confirmed, false);
  const second = confirmRepeatedRegression(first, current, now + 15 * 60 * 1000);
  assert.equal(second.confirmed, true);
  const tooSoon = confirmRepeatedRegression(first, current, now + 1000);
  assert.equal(tooSoon.confirmed, false);
});

test("blocks rollback while newer non-build source commits are pending deployment", async () => {
  const active = { sha: activeCommit, commit: { message: "[deploy-echo-api] current release" } };
  const buildArtifact = { sha: "c".repeat(40), commit: { message: "Build Cloudflare Dashboard Worker" } };
  const sourceChange = { sha: "d".repeat(40), commit: { message: "Add rollback validation workflow" } };
  const verifiedWorkflowOnly = { sha: "7061122705af4ced5fc53254071365ce76a2d527", commit: { message: "Add isolated CI validation for automatic rollback PRs" } };
  assert.equal(isProductionBranchAlignedWithActiveRelease([buildArtifact, active], 1), true);
  assert.equal(isProductionBranchAlignedWithActiveRelease([verifiedWorkflowOnly, active], 1), true);
  assert.equal(isProductionBranchAlignedWithActiveRelease([sourceChange, active], 1), false);
  const sameTitleDifferentSha = { sha: "e".repeat(40), commit: { message: "Add isolated CI validation for automatic rollback PRs" } };
  assert.equal(isProductionBranchAlignedWithActiveRelease([sameTitleDifferentSha, active], 1), false);
  assert.equal(isProductionBranchAlignedWithActiveRelease([active], 0), true);
  assert.equal(isProductionBranchAlignedWithActiveRelease([], 0), false);
});
