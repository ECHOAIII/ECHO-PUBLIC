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

test("serializes concurrent repair lease acquisition and permits release", async () => {
  const storage = createStorage();
  const coordinator = new RepairLeaseCoordinator({ storage });
  const acquire = () => coordinator.fetch(new Request("https://lease/acquire", {
    method: "POST", body: JSON.stringify({ leaseMs: 600000 })
  }));
  const [firstResponse, secondResponse] = await Promise.all([acquire(), acquire()]);
  const results = await Promise.all([firstResponse.json(), secondResponse.json()]);
  assert.equal(results.filter(result => result.acquired).length, 1);
  assert.equal(results.filter(result => !result.acquired).length, 1);
  const winner = results.find(result => result.acquired);
  const wrongRelease = await coordinator.fetch(new Request("https://lease/release", {
    method: "POST", body: JSON.stringify({ token: "not-the-owner-token" })
  }));
  assert.equal((await wrongRelease.json()).released, false);
  const release = await coordinator.fetch(new Request("https://lease/release", {
    method: "POST", body: JSON.stringify({ token: winner.token })
  }));
  assert.equal((await release.json()).released, true);
  const afterRelease = await (await acquire()).json();
  assert.equal(afterRelease.acquired, true);
});


test("expires a lease and allows a new owner to acquire it", async () => {
  const storage = createStorage();
  const coordinator = new RepairLeaseCoordinator({ storage });
  const originalNow = Date.now;
  let now = 1_000_000;
  Date.now = () => now;
  try {
    const acquire = () => coordinator.fetch(new Request("https://lease/acquire", {
      method: "POST", body: JSON.stringify({ leaseMs: 2_000 })
    }));
    const first = await (await acquire()).json();
    assert.equal(first.acquired, true);
    now += 2_001;
    const second = await (await acquire()).json();
    assert.equal(second.acquired, true);
    assert.notEqual(second.token, first.token);
    const staleRelease = await coordinator.fetch(new Request("https://lease/release", {
      method: "POST", body: JSON.stringify({ token: first.token })
    }));
    assert.equal((await staleRelease.json()).released, false);
    const blocked = await (await acquire()).json();
    assert.equal(blocked.acquired, false);
  } finally {
    Date.now = originalNow;
  }
});

test("clamps lease duration to the supported minimum and maximum", async () => {
  const storage = createStorage();
  const coordinator = new RepairLeaseCoordinator({ storage });
  const originalNow = Date.now;
  let now = 2_000_000;
  Date.now = () => now;
  try {
    const acquire = leaseMs => coordinator.fetch(new Request("https://lease/acquire", {
      method: "POST", body: JSON.stringify({ leaseMs })
    }));
    const minimum = await (await acquire(1)).json();
    assert.equal(minimum.expiresAt - now, 1_000);
    now += 1_001;
    const maximum = await (await acquire(99_999_999)).json();
    assert.equal(maximum.expiresAt - now, 600_000);
  } finally {
    Date.now = originalNow;
  }
});

test("rejects malformed lease requests without changing ownership", async () => {
  const storage = createStorage();
  const coordinator = new RepairLeaseCoordinator({ storage });
  const invalidJson = await coordinator.fetch(new Request("https://lease/acquire", {
    method: "POST", body: "{"
  }));
  assert.equal(invalidJson.status, 400);
  const invalidToken = await coordinator.fetch(new Request("https://lease/release", {
    method: "POST", body: JSON.stringify({ token: "short" })
  }));
  assert.equal(invalidToken.status, 400);
  const unsupportedMethod = await coordinator.fetch(new Request("https://lease/acquire", {
    method: "GET"
  }));
  assert.equal(unsupportedMethod.status, 404);
});


test("recovers an abandoned lease after a worker crash and preserves the new owner", async () => {
  const storage = createStorage();
  const originalNow = Date.now;
  let now = 3_000_000;
  Date.now = () => now;
  try {
    // The first worker acquires a lease and then disappears without releasing it.
    const crashedWorkerCoordinator = new RepairLeaseCoordinator({ storage });
    const abandoned = await (await crashedWorkerCoordinator.fetch(new Request("https://lease/acquire", {
      method: "POST", body: JSON.stringify({ leaseMs: 2_000 })
    }))).json();
    assert.equal(abandoned.acquired, true);

    // A replacement worker instance shares the Durable Object's persistent storage.
    const replacementWorkerCoordinator = new RepairLeaseCoordinator({ storage });
    const blockedBeforeExpiry = await (await replacementWorkerCoordinator.fetch(new Request("https://lease/acquire", {
      method: "POST", body: JSON.stringify({ leaseMs: 2_000 })
    }))).json();
    assert.equal(blockedBeforeExpiry.acquired, false);

    // The old worker never sends /release; the bounded lease expires on its own.
    now += 2_001;
    const recovered = await (await replacementWorkerCoordinator.fetch(new Request("https://lease/acquire", {
      method: "POST", body: JSON.stringify({ leaseMs: 2_000 })
    }))).json();
    assert.equal(recovered.acquired, true);
    assert.notEqual(recovered.token, abandoned.token);

    // A delayed cleanup from the crashed worker must not release the replacement lease.
    const staleRelease = await replacementWorkerCoordinator.fetch(new Request("https://lease/release", {
      method: "POST", body: JSON.stringify({ token: abandoned.token })
    }));
    assert.equal((await staleRelease.json()).released, false);

    const stillOwned = await (await replacementWorkerCoordinator.fetch(new Request("https://lease/acquire", {
      method: "POST", body: JSON.stringify({ leaseMs: 2_000 })
    }))).json();
    assert.equal(stillOwned.acquired, false);
  } finally {
    Date.now = originalNow;
  }
});


test("stores bounded, validated canary heartbeat history without user or secret fields", async () => {
  const storage = createStorage();
  const coordinator = new RepairLeaseCoordinator({ storage });
  const record = {
    status: "completed",
    stage: "record_canary_assessment",
    reason: "insufficient_samples",
    timestamp: Date.now(),
    activeCommit: "a".repeat(40),
    baselineCommit: "b".repeat(40),
    baselineAttempts: 18,
    candidateAttempts: 7
  };
  const write = await coordinator.fetch(new Request("https://lease/canary/heartbeat", {
    method: "POST", body: JSON.stringify(record)
  }));
  assert.equal(write.status, 200);
  const snapshot = await coordinator.fetch(new Request("https://lease/canary/heartbeat/snapshot", {
    method: "POST", body: "{}"
  }));
  assert.deepEqual((await snapshot.json()).heartbeats, [record]);
  const invalid = await coordinator.fetch(new Request("https://lease/canary/heartbeat", {
    method: "POST", body: JSON.stringify({ ...record, secret: "must-not-be-stored" })
  }));
  assert.equal(invalid.status, 400);
});

test("rejects heartbeat records with unknown stage, reason, or malformed counters", async () => {
  const coordinator = new RepairLeaseCoordinator({ storage: createStorage() });
  const base = { status: "skipped", stage: "startup", reason: "preconditions_not_met", timestamp: Date.now() };
  for (const patch of [{ stage: "arbitrary" }, { reason: "unknown_reason" }, { baselineAttempts: -1 }]) {
    const result = await coordinator.fetch(new Request("https://lease/canary/heartbeat", {
      method: "POST", body: JSON.stringify({ ...base, ...patch })
    }));
    assert.equal(result.status, 400);
  }
});
