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
