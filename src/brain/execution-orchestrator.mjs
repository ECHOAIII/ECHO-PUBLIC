import { transitionTaskStep } from "./task-runtime.js";

const MAX_STEPS = 8;
const MAX_PARALLEL = 3;
const MAX_RETRIES = 1;
const MAX_RESULT_CHARS = 1200;
const MAX_ERROR_CHARS = 400;

function boundedText(value, max) {
  return String(value ?? "").replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim().slice(0, max);
}

function serializeResult(value) {
  if (typeof value === "string") return boundedText(value, MAX_RESULT_CHARS);
  try { return boundedText(JSON.stringify(value ?? null), MAX_RESULT_CHARS); }
  catch { return "[unserializable result]"; }
}

function normalizeVerification(value) {
  if (value === true) return { ok: true, reason: "" };
  if (value === false || value == null) return { ok: false, reason: "لم يجتز المخرج معيار التحقق." };
  if (typeof value === "object") return {
    ok: value.ok === true,
    reason: boundedText(value.reason || "لم يجتز المخرج معيار التحقق.", MAX_ERROR_CHARS)
  };
  return { ok: false, reason: "نتيجة التحقق غير صالحة." };
}

function assertValidPlan(plan) {
  if (!plan || !Array.isArray(plan.steps)) throw new TypeError("Invalid task plan.");
  if (plan.steps.length > MAX_STEPS) throw new RangeError("Task plan exceeds the step limit.");
  const ids = new Set(plan.steps.map(step => step.id));
  if (ids.size !== plan.steps.length) throw new Error("Task plan contains duplicate step IDs.");
  for (const step of plan.steps) {
    for (const dependency of step.dependsOn || []) {
      if (!ids.has(dependency)) throw new Error("Task plan contains an unknown dependency: " + dependency);
      if (dependency === step.id) throw new Error("Task step cannot depend on itself.");
    }
  }
  const visiting = new Set(), visited = new Set();
  const byId = new Map(plan.steps.map(step => [step.id, step]));
  const visit = id => {
    if (visiting.has(id)) throw new Error("Task plan contains a dependency cycle.");
    if (visited.has(id)) return;
    visiting.add(id);
    for (const dep of byId.get(id)?.dependsOn || []) visit(dep);
    visiting.delete(id);
    visited.add(id);
  };
  for (const id of ids) visit(id);
}

function dependenciesReady(plan, step) {
  return (step.dependsOn || []).every(id => plan.steps.find(item => item.id === id)?.status === "completed");
}

async function executeOne(step, goal, capability, retryLimit) {
  let lastError = null;
  for (let attempt = 0; attempt <= retryLimit; attempt++) {
    try {
      const result = await capability.execute({ goal, step: { ...step, attempts: (Number(step.attempts) || 0) + attempt + 1 } });
      const checked = normalizeVerification(await capability.verify(result, { goal, step }));
      if (!checked.ok) throw new Error(checked.reason);
      return { ok: true, result };
    } catch (error) {
      lastError = boundedText(error?.message || "فشل تنفيذ القدرة.", MAX_ERROR_CHARS);
    }
  }
  return { ok: false, error: lastError || "فشل تنفيذ القدرة." };
}

/**
 * Executes only registered, allowlisted capabilities. Ready independent steps
 * run in bounded waves; deferred model reasoning remains with the primary turn.
 */
export async function runTaskExecutionOrchestrator(plan, {
  registry = {},
  allowedCapabilities = [],
  approvedCapabilities = [],
  deferredCapabilities = ["model_reasoning"],
  concurrency = MAX_PARALLEL,
  maxRetries = MAX_RETRIES
} = {}) {
  assertValidPlan(plan);
  const limit = Math.max(1, Math.min(MAX_PARALLEL, Number(concurrency) || MAX_PARALLEL));
  const retries = Math.max(0, Math.min(MAX_RETRIES, Number(maxRetries) || 0));
  const allowed = new Set(allowedCapabilities);
  const approved = new Set(approvedCapabilities);
  const deferred = new Set(deferredCapabilities);
  let current = { ...plan, steps: plan.steps.map(step => ({ ...step, dependsOn: [...(step.dependsOn || [])] })) };
  let waves = 0, executed = 0, retried = 0;

  while (waves < MAX_STEPS) {
    // A failed/blocked dependency makes downstream work impossible.
    for (const step of current.steps) {
      if (step.status !== "pending" || !step.capability) continue;
      const failedDependency = (step.dependsOn || []).find(id =>
        ["failed", "blocked"].includes(current.steps.find(item => item.id === id)?.status)
      );
      if (failedDependency) {
        current = transitionTaskStep(current, step.id, "blocked", { error: "تعذرت خطوة سابقة لازمة: " + failedDependency });
      }
    }

    const ready = current.steps.filter(step =>
      step.status === "pending" &&
      step.capability &&
      !deferred.has(step.capability) &&
      dependenciesReady(current, step)
    );
    if (!ready.length) break;

    const runnable = [];
    for (const step of ready) {
      const capability = registry[step.capability];
      if (!allowed.has(step.capability) || !capability || typeof capability.execute !== "function" || typeof capability.verify !== "function") {
        current = transitionTaskStep(current, step.id, "blocked", { error: "لا توجد قدرة مسجلة ومسموح بها مع مدقق نتيجة لهذه الخطوة." });
        continue;
      }
      if (step.requiresApproval && !approved.has(step.capability)) {
        current = transitionTaskStep(current, step.id, "blocked", { error: "تتطلب هذه الخطوة موافقة صريحة." });
        continue;
      }
      runnable.push({ step, capability });
    }
    if (!runnable.length) continue;

    waves++;
    for (const item of runnable) current = transitionTaskStep(current, item.step.id, "running");
    const batch = [];
    for (let offset = 0; offset < runnable.length; offset += limit) batch.push(runnable.slice(offset, offset + limit));
    for (const group of batch) {
      const results = await Promise.all(group.map(item =>
        executeOne(item.step, current.goal, item.capability, Math.min(retries, Number(item.step.maxRetries) || 0))
      ));
      for (let index = 0; index < group.length; index++) {
        const { step } = group[index], outcome = results[index];
        executed++;
        const latest = current.steps.find(item => item.id === step.id);
        if (outcome.ok) {
          current = transitionTaskStep(current, step.id, "completed", { result: serializeResult(outcome.result) });
        } else {
          current = transitionTaskStep(current, step.id, "failed", { error: outcome.error });
          const retryLimit = Math.min(retries, Number(step.maxRetries) || 0);
          if (latest.attempts <= retryLimit) {
            retried++;
            current = transitionTaskStep(current, step.id, "pending");
            current = transitionTaskStep(current, step.id, "running");
            const retry = await executeOne({ ...step, attempts: latest.attempts }, current.goal, group[index].capability, 0);
            if (retry.ok) current = transitionTaskStep(current, step.id, "completed", { result: serializeResult(retry.result) });
            else current = transitionTaskStep(current, step.id, "failed", { error: retry.error });
          }
        }
      }
    }
  }

  return {
    ...current,
    execution: {
      engine: "bounded_capability_dag",
      waves,
      executed,
      retried,
      deferredSteps: current.steps.filter(step => step.status === "pending" && step.capability && deferred.has(step.capability)).map(step => step.id),
      pendingSteps: current.steps.filter(step => step.status === "pending").map(step => step.id)
    }
  };
}

/**
 * Rebuilds only the unfinished portion after a failed wave. Completed evidence
 * is immutable; the callback must provide a bounded replacement step list.
 */
export async function replanTaskExecution(plan, replan, { maxReplans = 1 } = {}) {
  assertValidPlan(plan);
  if (typeof replan !== "function" || maxReplans < 1 || !plan.steps.some(step => step.status === "failed")) {
    return { plan, replanned: false, reason: "no_replan_required_or_available" };
  }
  const completed = plan.steps.filter(step => step.status === "completed");
  const failed = plan.steps.filter(step => step.status === "failed").map(step => ({
    id: step.id, key: step.key, capability: step.capability, error: step.error
  }));
  const replacement = await replan({ goal: plan.goal, intent: plan.intent, completed, failed, remaining: plan.steps.filter(step => step.status === "pending") });
  if (!replacement || !Array.isArray(replacement.steps)) return { plan, replanned: false, reason: "invalid_replan" };
  const remaining = replacement.steps.slice(0, Math.max(0, MAX_STEPS - completed.length)).map((step, index) => ({
    ...step,
    id: boundedText(step.id || "replan-step-" + (index + 1), 48),
    status: "pending",
    attempts: 0,
    result: null,
    error: null,
    dependsOn: Array.isArray(step.dependsOn) ? step.dependsOn : []
  }));
  const next = { ...plan, steps: [...completed, ...remaining], replans: (Number(plan.replans) || 0) + 1, strategy: "bounded_replanned_execution" };
  try { assertValidPlan(next); }
  catch { return { plan, replanned: false, reason: "invalid_replan_graph" }; }
  return { plan: next, replanned: true, reason: "failed_steps_replanned" };
}
