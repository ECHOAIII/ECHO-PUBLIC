const TASK_JOB_TYPE = "echo_task_checkpoint";
const MAX_TASK_JSON = 24000;

function statusForJob(status) {
  if (status === "completed") return "completed";
  if (status === "failed") return "failed";
  if (status === "running") return "running";
  return "pending";
}
function parsePayload(value) {
  try {
    const parsed = JSON.parse(value || "{}");
    return parsed && typeof parsed === "object" ? parsed : null;
  } catch { return null; }
}
function taskSummary(row) {
  const payload = parsePayload(row.payload_json);
  const plan = payload?.plan;
  if (!plan || typeof plan.id !== "string" || !Array.isArray(plan.steps)) return null;
  return {
    taskId: plan.id,
    conversationId: typeof payload.conversationId === "string" ? payload.conversationId : null,
    goal: String(plan.goal || "").slice(0,1200),
    intent: String(plan.intent || "general_question"),
    status: String(plan.status || "planned"),
    completedSteps: Number(plan.completedSteps || 0),
    stepCount: plan.steps.length,
    steps: plan.steps.map(step => ({
      id: String(step.id || ""),
      key: String(step.key || ""),
      title: String(step.title || "").slice(0,300),
      status: String(step.status || "pending"),
      result: step.result ? String(step.result).slice(0,1200) : null,
      error: step.error ? String(step.error).slice(0,500) : null
    })),
    createdAt: row.created_at || null,
    updatedAt: row.updated_at || null
  };
}

export async function saveTaskCheckpoint(env, visitorId, conversationId, plan) {
  if (!env?.DB || !visitorId || !plan || typeof plan.id !== "string" || !Array.isArray(plan.steps)) {
    throw new Error("بيانات حفظ المهمة غير مكتملة.");
  }
  const payload = JSON.stringify({ schemaVersion: 1, conversationId: String(conversationId || "").slice(0,100), plan });
  if (payload.length > MAX_TASK_JSON) throw new Error("نقطة حفظ المهمة أكبر من الحد المسموح.");
  const status = statusForJob(plan.status);
  const result = await env.DB.prepare(`
    INSERT INTO background_jobs
      (job_id, visitor_id, job_type, status, priority, payload_json, result_json, max_attempts, completed_at, updated_at)
    VALUES (?, ?, ?, ?, 5, ?, ?, 1, CASE WHEN ? = 'completed' THEN CURRENT_TIMESTAMP ELSE NULL END, CURRENT_TIMESTAMP)
    ON CONFLICT(job_id) DO UPDATE SET
      status = excluded.status,
      payload_json = excluded.payload_json,
      result_json = excluded.result_json,
      completed_at = CASE WHEN excluded.status = 'completed' THEN CURRENT_TIMESTAMP ELSE NULL END,
      updated_at = CURRENT_TIMESTAMP
    WHERE background_jobs.visitor_id = excluded.visitor_id
      AND background_jobs.job_type = excluded.job_type
  `).bind(plan.id, visitorId, TASK_JOB_TYPE, status, payload, JSON.stringify({
    completedSteps: Number(plan.completedSteps || 0),
    failedSteps: Number(plan.failedSteps || 0),
    blockedSteps: Number(plan.blockedSteps || 0)
  }), status).run();
  if (result?.success === false || result?.meta?.changes === 0) {
    const owner = await env.DB.prepare("SELECT job_id FROM background_jobs WHERE job_id = ? AND visitor_id = ? AND job_type = ? LIMIT 1").bind(plan.id, visitorId, TASK_JOB_TYPE).first();
    if (!owner) throw new Error("تعذر حفظ المهمة أو لا تملك صلاحية الوصول إليها.");
  }
  return { saved: true, taskId: plan.id, status: plan.status };
}

export async function getOwnedTaskCheckpoint(env, visitorId, taskId) {
  const row = await env.DB.prepare(`
    SELECT job_id, payload_json, created_at, updated_at
    FROM background_jobs
    WHERE job_id = ? AND visitor_id = ? AND job_type = ?
    LIMIT 1
  `).bind(String(taskId || "").slice(0,100), visitorId, TASK_JOB_TYPE).first();
  return row ? taskSummary(row) : null;
}

export async function listOwnedTaskCheckpoints(env, visitorId, limit = 20) {
  const safeLimit = Math.max(1, Math.min(50, Number(limit) || 20));
  const result = await env.DB.prepare(`
    SELECT job_id, payload_json, created_at, updated_at
    FROM background_jobs
    WHERE visitor_id = ? AND job_type = ?
    ORDER BY updated_at DESC, created_at DESC
    LIMIT ?
  `).bind(visitorId, TASK_JOB_TYPE, safeLimit).all();
  return (result.results || []).map(taskSummary).filter(Boolean);
}


// Persistent ECHO entity lifecycle uses the existing background_jobs table.
// No schema, migration, or user-message content is stored by this adapter.
const ENTITY_STATE_JOB_TYPE = "echo_entity_state";
const MAX_ENTITY_STATE_JSON = 6000;

export async function saveOwnedEntityState(env, visitorId, state) {
  if (!env?.DB || !visitorId || !state || state.identity !== "ECHO") {
    throw new Error("بيانات حالة كيان ECHO غير مكتملة.");
  }
  const jobId = ("echo-entity-" + String(visitorId)).slice(0,100);
  const payload = JSON.stringify({ schemaVersion: 1, state });
  if (payload.length > MAX_ENTITY_STATE_JSON) throw new Error("حالة كيان ECHO أكبر من الحد المسموح.");
  const result = await env.DB.prepare(`
    INSERT INTO background_jobs
      (job_id, visitor_id, job_type, status, priority, payload_json, result_json, max_attempts, completed_at, updated_at)
    VALUES (?, ?, ?, 'completed', 5, ?, '{}', 1, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
    ON CONFLICT(job_id) DO UPDATE SET
      payload_json = excluded.payload_json,
      result_json = excluded.result_json,
      status = 'completed',
      completed_at = CURRENT_TIMESTAMP,
      updated_at = CURRENT_TIMESTAMP
    WHERE background_jobs.visitor_id = excluded.visitor_id
      AND background_jobs.job_type = excluded.job_type
  `).bind(jobId, visitorId, ENTITY_STATE_JOB_TYPE, payload).run();
  if (result?.success === false || result?.meta?.changes === 0) {
    const owner = await env.DB.prepare("SELECT job_id FROM background_jobs WHERE job_id = ? AND visitor_id = ? AND job_type = ? LIMIT 1")
      .bind(jobId, visitorId, ENTITY_STATE_JOB_TYPE).first();
    if (!owner) throw new Error("تعذر حفظ حالة ECHO أو لا تملك صلاحية الوصول إليها.");
  }
  return { saved: true, stateVersion: state.version, turnCount: state.turnCount };
}

export async function getOwnedEntityState(env, visitorId) {
  if (!env?.DB || !visitorId) return null;
  const jobId = ("echo-entity-" + String(visitorId)).slice(0,100);
  const row = await env.DB.prepare(`
    SELECT payload_json FROM background_jobs
    WHERE job_id = ? AND visitor_id = ? AND job_type = ? LIMIT 1
  `).bind(jobId, visitorId, ENTITY_STATE_JOB_TYPE).first();
  if (!row?.payload_json) return null;
  try {
    const parsed = JSON.parse(row.payload_json);
    const state = parsed?.state;
    if (!state || state.identity !== "ECHO" || typeof state.version !== "string") return null;
    return state;
  } catch { return null; }
}
