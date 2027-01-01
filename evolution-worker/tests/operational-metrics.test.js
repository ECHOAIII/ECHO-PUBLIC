import test from "node:test";
import assert from "node:assert/strict";
import { RepairLeaseCoordinator } from "../src/repair-lease.js";

function createStorage() {
  const values = new Map();
  let transactionTail = Promise.resolve();
  return {
    async get(key) { return values.get(key); },
    async put(key, value) { values.set(key, value); },
    async delete(key) { return values.delete(key); },
    async list({ prefix = "" } = {}) {
      return new Map([...values.entries()].filter(([key]) => key.startsWith(prefix)));
    },
    transaction(callback) {
      const result = transactionTail.then(() => callback(this));
      transactionTail = result.catch(() => {});
      return result;
    }
  };
}

function metric(overrides = {}) {
  return {
    eventId: "a".repeat(32),
    buildCommit: "b".repeat(40),
    version: "12.52",
    event: "stream_completed",
    timestamp: Date.now(),
    totalMs: 1400,
    firstTokenEndToEndMs: 350,
    ...overrides
  };
}

function request(path, body = {}) {
  return new Request("https://metrics" + path, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body)
  });
}

test("stores privacy-safe per-commit hourly metrics and estimates latency percentiles", async () => {
  const storage = createStorage();
  const coordinator = new RepairLeaseCoordinator({ storage });
  const first = await coordinator.fetch(request("/metrics/record", metric()));
  assert.equal(first.status, 200);
  assert.equal((await first.json()).accepted, true);

  const second = await coordinator.fetch(request("/metrics/record", metric({
    eventId: "c".repeat(32),
    event: "stream_failed",
    totalMs: 9000,
    firstTokenEndToEndMs: undefined
  })));
  assert.equal(second.status, 200);
  const snapshot = await (await coordinator.fetch(request("/metrics/snapshot"))).json();
  assert.equal(snapshot.buckets.length, 1);
  assert.equal(snapshot.buckets[0].attempts, 2);
  assert.equal(snapshot.buckets[0].successes, 1);
  assert.equal(snapshot.buckets[0].failures, 1);
  assert.equal(snapshot.buckets[0].failureRate, 0.5);
  assert.equal(snapshot.buckets[0].latencySamples, 2);
  assert.equal(snapshot.buckets[0].latencyP95Ms, 15000);
  assert.equal(snapshot.buckets[0].firstTokenSamples, 1);
  assert.equal(snapshot.databaseChangesAllowed, false);
});

test("deduplicates repeated metric event identifiers", async () => {
  const coordinator = new RepairLeaseCoordinator({ storage: createStorage() });
  const payload = metric();
  const first = await (await coordinator.fetch(request("/metrics/record", payload))).json();
  const duplicate = await (await coordinator.fetch(request("/metrics/record", payload))).json();
  assert.equal(first.duplicate, false);
  assert.equal(duplicate.duplicate, true);
  const snapshot = await (await coordinator.fetch(request("/metrics/snapshot"))).json();
  assert.equal(snapshot.buckets[0].attempts, 1);
});

test("rejects user content, identifiers, malformed versions, and invalid metric values", async () => {
  const coordinator = new RepairLeaseCoordinator({ storage: createStorage() });
  for (const invalid of [
    metric({ prompt: "private prompt" }),
    metric({ requestId: "private-id" }),
    metric({ buildCommit: "not-a-commit" }),
    metric({ version: "../../secret" }),
    metric({ event: "database_mutation" }),
    metric({ totalMs: -1 }),
    metric({ totalMs: 400000 }),
    metric({ timestamp: Date.now() + 60 * 60 * 1000 })
  ]) {
    const response = await coordinator.fetch(request("/metrics/record", invalid));
    assert.equal(response.status, 400);
  }
  const snapshot = await (await coordinator.fetch(request("/metrics/snapshot"))).json();
  assert.equal(snapshot.buckets.length, 0);
});

test("expires metric buckets outside the 30-day retention window", async () => {
  const storage = createStorage();
  const coordinator = new RepairLeaseCoordinator({ storage });
  const old = metric({ timestamp: 1_700_000_000_000 });
  await coordinator.fetch(request("/metrics/record", old));
  const current = metric({ eventId: "d".repeat(32), timestamp: Date.now() });
  await coordinator.fetch(request("/metrics/record", current));
  const snapshot = await (await coordinator.fetch(request("/metrics/snapshot"))).json();
  assert.equal(snapshot.buckets.length, 1);
  assert.equal(snapshot.buckets[0].buildCommit, current.buildCommit);
});

test("keeps the existing repair lease protocol unchanged", async () => {
  const coordinator = new RepairLeaseCoordinator({ storage: createStorage() });
  const acquired = await (await coordinator.fetch(request("/acquire", { leaseMs: 60000 }))).json();
  assert.equal(acquired.acquired, true);
  const released = await (await coordinator.fetch(request("/release", { token: acquired.token }))).json();
  assert.equal(released.released, true);
});

test("requires two separated matching canary observations and deduplicates rollback dispatch", async () => {
  const coordinator = new RepairLeaseCoordinator({ storage: createStorage() });
  const commitSha = "e".repeat(40);
  const fingerprint = "response_latency_regression:" + commitSha;
  const firstTime = Date.now() - 15 * 60 * 1000;
  const first = await (await coordinator.fetch(request("/canary/observe", {
    commitSha, fingerprint, regression: true, observedAt: firstTime
  }))).json();
  assert.equal(first.count, 1);
  assert.equal(first.confirmed, false);

  const second = await (await coordinator.fetch(request("/canary/observe", {
    commitSha, fingerprint, regression: true, observedAt: Date.now()
  }))).json();
  assert.equal(second.count, 2);
  assert.equal(second.confirmed, true);

  const claim = await (await coordinator.fetch(request("/canary/claim", { commitSha }))).json();
  assert.equal(claim.claimed, true);
  const duplicate = await (await coordinator.fetch(request("/canary/claim", { commitSha }))).json();
  assert.equal(duplicate.claimed, false);
  assert.equal(duplicate.alreadyClaimed, true);

  const release = await (await coordinator.fetch(request("/canary/claim", { commitSha, release: true }))).json();
  assert.equal(release.released, true);
  const retry = await (await coordinator.fetch(request("/canary/claim", { commitSha }))).json();
  assert.equal(retry.claimed, true);
});

test("rejects unsafe canary state payloads", async () => {
  const coordinator = new RepairLeaseCoordinator({ storage: createStorage() });
  const invalid = await coordinator.fetch(request("/canary/claim", {
    commitSha: "bad", prompt: "must not be stored"
  }));
  assert.equal(invalid.status, 400);
});
