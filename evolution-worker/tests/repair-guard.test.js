import test from "node:test";
import assert from "node:assert/strict";
import {
  claimRepairAttempt,
  finishRepairAttempt
} from "../extensions/repair-guard.js";

test("suppresses concurrent attempts for the same incident", () => {
  const key = "inc_11111111111111111111";
  const first = claimRepairAttempt(key, 1_000);
  const second = claimRepairAttempt(key, 1_001);

  assert.equal(first.allowed, true);
  assert.equal(second.allowed, false);
  assert.equal(second.reason, "attempt_in_progress");
  assert.ok(second.retryAfterMs > 0);
});

test("keeps accepted and rejected attempts in cooldown", () => {
  const acceptedKey = "inc_22222222222222222222";
  const rejectedKey = "inc_33333333333333333333";

  assert.equal(claimRepairAttempt(acceptedKey, 10_000).allowed, true);
  assert.equal(finishRepairAttempt(acceptedKey, "accepted", 10_001), true);
  const acceptedRetry = claimRepairAttempt(acceptedKey, 10_002);
  assert.equal(acceptedRetry.allowed, false);
  assert.equal(acceptedRetry.reason, "cooldown");
  assert.equal(acceptedRetry.previousOutcome, "accepted");

  assert.equal(claimRepairAttempt(rejectedKey, 20_000).allowed, true);
  assert.equal(finishRepairAttempt(rejectedKey, "rejected", 20_001), true);
  const rejectedRetry = claimRepairAttempt(rejectedKey, 20_002);
  assert.equal(rejectedRetry.allowed, false);
  assert.equal(rejectedRetry.previousOutcome, "rejected");
});

test("allows a new attempt after cooldown expires", () => {
  const key = "inc_44444444444444444444";
  const first = claimRepairAttempt(key, 100_000);
  assert.equal(first.allowed, true);
  assert.equal(finishRepairAttempt(key, "failed", 100_001), true);

  const afterCooldown = claimRepairAttempt(key, 100_001 + 15 * 60 * 1000 + 1);
  assert.equal(afterCooldown.allowed, true);
});

test("rejects malformed incident keys and unsupported outcomes", () => {
  assert.equal(claimRepairAttempt("not-an-incident", 1).allowed, false);
  assert.equal(finishRepairAttempt("inc_55555555555555555555", "merged", 1), false);
});
