import assert from "node:assert/strict";
import { createTaskPlan } from "../src/brain/task-runtime.js";
import { runTaskExecutionOrchestrator, replanTaskExecution } from "../src/brain/execution-orchestrator.mjs";

const plan = createTaskPlan({
  goal: "بحث مع قراءة ملف",
  intent: "research",
  steps: [
    { key: "scope", title: "تحديد النطاق", capability: null, dependsOn: [] },
    { key: "search", title: "البحث", capability: "web_search", dependsOn: [], maxRetries: 1 },
    { key: "file", title: "قراءة الملف", capability: "file_reader", dependsOn: [], maxRetries: 0 },
    { key: "synthesize", title: "التركيب", capability: "model_reasoning", dependsOn: ["step-2", "step-3"] }
  ]
});
let active = 0, peak = 0;
const registry = {
  web_search: {
    execute: async () => { active++; peak = Math.max(peak, active); await new Promise(resolve => setTimeout(resolve, 15)); active--; return { sources: ["a"], text: "evidence" }; },
    verify: value => value.sources.length > 0 && value.text.length > 0
  },
  file_reader: {
    execute: async () => { active++; peak = Math.max(peak, active); await new Promise(resolve => setTimeout(resolve, 15)); active--; return { files: 2, readable: true }; },
    verify: value => value.files === 2 && value.readable
  }
};
const result = await runTaskExecutionOrchestrator(plan, {
  registry, allowedCapabilities: ["web_search", "file_reader"], concurrency: 3
});
assert.equal(result.steps[1].status, "completed");
assert.equal(result.steps[2].status, "completed");
assert.equal(result.steps[3].status, "pending", "primary model reasoning stays deferred");
assert.deepEqual(result.execution.deferredSteps, ["step-4"]);
assert.ok(peak >= 2, "independent ready capabilities should overlap");

const denied = await runTaskExecutionOrchestrator(createTaskPlan({
  goal: "تعديل قاعدة البيانات",
  steps: [{ key: "db", title: "تعديل", capability: "database_write", dependsOn: [] }]
}), { registry: { database_write: { execute: async () => "bad", verify: () => true } }, allowedCapabilities: [] });
assert.equal(denied.steps[0].status, "blocked");

let calls = 0;
const retried = await runTaskExecutionOrchestrator(createTaskPlan({
  goal: "إعادة المحاولة",
  steps: [{ key: "transient", title: "اختبار", capability: "transient", dependsOn: [], maxRetries: 1 }]
}), {
  registry: { transient: {
    execute: async () => { calls++; if (calls === 1) throw new Error("temporary"); return { ok: true }; },
    verify: value => value.ok === true
  } },
  allowedCapabilities: ["transient"]
});
assert.equal(calls, 2);
assert.equal(retried.steps[0].status, "completed");
assert.equal(retried.steps[0].attempts, 2);
assert.equal(retried.execution.retried, 1);

const failed = await runTaskExecutionOrchestrator(createTaskPlan({
  goal: "فشل",
  steps: [{ key: "broken", title: "فشل", capability: "broken", dependsOn: [], maxRetries: 0 }]
}), { registry: { broken: { execute: async () => ({}), verify: () => false } }, allowedCapabilities: ["broken"] });
const recovery = await replanTaskExecution(failed, async ({ failed: failures }) => ({
  steps: [{ key: "fallback", title: "بديل", capability: "fallback", dependsOn: [] }]
}));
assert.equal(recovery.replanned, true);
assert.equal(recovery.plan.steps[0].status, "pending");
assert.equal(recovery.plan.replans, 1);

await assert.rejects(() => runTaskExecutionOrchestrator({
  goal: "cycle",
  steps: [
    { id: "a", status: "pending", capability: "x", dependsOn: ["b"] },
    { id: "b", status: "pending", capability: "x", dependsOn: ["a"] }
  ]
}), /cycle/);

console.log("ECHO execution orchestrator tests passed.");
