import { RepairLeaseCoordinator } from "./repair-lease.js";
import { evaluateOperationalCanary, isProductionBranchAlignedWithActiveRelease } from "./operational-canary.js";
import { runDependencyProposal } from "./dependency-manager.js";
import { readBoundedJsonBody } from "./request-guard.js";
import { inspectDatabase, queryDatabase, executeDatabase, applyDatabaseMigration, runDatabaseAgent, configuredDatabaseTargets } from "./database-admin.js";
import { runAutonomousExtensionEdit, verifyRepairDeployment } from "./extension-editor.js";
import { createSelfRepairPullRequest, getSelfRepairPullRequestStatus } from "./self-repair-pr.js";
import { classifyReport } from "../extensions/diagnostics.js";
import { DIAGNOSIS_GUIDANCE } from "../extensions/prompt-library.js";
import { EXTENSION_TOOLS } from "../extensions/tool-registry.js";
import { createIncidentKey } from "../extensions/incident-correlation.js";
import { logIncidentEvent } from "../extensions/incident-history.js";
import { claimRepairAttempt, finishRepairAttempt, previousRepairFingerprints } from "../extensions/repair-guard.js";

const VERSION = "0.6.1";
const MAX_BODY_BYTES = 12 * 1024;
const MAX_CLOCK_SKEW_SECONDS = 300;
const ALLOWED_ORIGINS = new Set([
  "https://echoaiii.github.io",
  "http://localhost:8080",
  "http://127.0.0.1:8080"
]);

const SAFE_COMPONENTS = new Set([
  "frontend", "api", "auth", "chat", "images",
  "attachments", "conversations", "unknown"
]);

const SAFE_ERROR_CODES = new Set([
  "HTTP_400", "HTTP_401", "HTTP_403", "HTTP_404", "HTTP_413",
  "HTTP_429", "HTTP_500", "HTTP_502", "HTTP_503", "HTTP_504",
  "NETWORK_ERROR", "TIMEOUT", "JAVASCRIPT_ERROR", "UNKNOWN"
]);

function response(data, status = 200, origin = null, requestId = null) {
  const headers = {
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store",
    "vary": "Origin",
    "x-content-type-options": "nosniff",
    "referrer-policy": "no-referrer"
  };
  if (origin && ALLOWED_ORIGINS.has(origin)) headers["access-control-allow-origin"] = origin;
  if (requestId) headers["x-request-id"] = requestId;
  const payload = requestId && data && typeof data === "object" && !Array.isArray(data)
    ? { ...data, requestId }
    : data;
  return new Response(JSON.stringify(payload), { status, headers });
}

function safeString(value, max = 120) {
  if (typeof value !== "string") return "";
  return value.replace(/[\u0000-\u001f\u007f]/g, " ")
    .replace(/\s+/g, " ").trim().slice(0, max);
}

function validateReport(body) {
  if (!body || typeof body !== "object" || Array.isArray(body)) return null;
  const component = SAFE_COMPONENTS.has(body.component) ? body.component : "unknown";
  const errorCode = SAFE_ERROR_CODES.has(body.errorCode) ? body.errorCode : "UNKNOWN";
  const status = Number.isInteger(body.status) && body.status >= 0 && body.status <= 599
    ? body.status : null;
  return {
    component,
    errorCode,
    status,
    route: safeString(body.route, 100),
    appVersion: safeString(body.appVersion, 40),
    requestId: safeString(body.requestId, 80),
    occurredAt: safeString(body.occurredAt, 40)
  };
}

function validateDependencyRequest(body) {
  if (!body || typeof body !== "object" || Array.isArray(body)) return null;
  if (Object.keys(body).length !== 1 || !Object.hasOwn(body, "need")) return null;
  const need = safeString(body.need, 500);
  return need ? { need } : null;
}

function fromHex(hex) {
  if (typeof hex !== "string" || !/^[0-9a-f]{64}$/i.test(hex)) return null;
  const bytes = new Uint8Array(32);
  for (let i = 0; i < 32; i++) bytes[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  return bytes;
}

async function verifySignature(rawBody, timestamp, signature, secret, nowSeconds) {
  if (typeof secret !== "string" || new TextEncoder().encode(secret).length < 32 || !/^\d{10}$/.test(timestamp || "")) return false;
  const sentAt = Number(timestamp);
  if (!Number.isSafeInteger(sentAt) || Math.abs(nowSeconds - sentAt) > MAX_CLOCK_SKEW_SECONDS) {
    return false;
  }
  const supplied = fromHex(signature);
  if (!supplied) return false;

  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["verify"]
  );
  const signed = new TextEncoder().encode(timestamp + "." + rawBody);
  return crypto.subtle.verify("HMAC", key, supplied, signed);
}

function parseModelObject(raw) {
  const text = String(raw || "").trim().replace(/^\x60{3}(?:json)?\s*/i, "").replace(/\s*\x60{3}$/, "");
  const first = text.indexOf("{"), last = text.lastIndexOf("}");
  if (first < 0 || last <= first) throw new Error("Invalid model JSON.");
  const value = JSON.parse(text.slice(first, last + 1));
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("Model JSON must be an object.");
  return value;
}

function safeRecommendation(value) {
  const recommendation = safeString(value, 500);
  const forbidden = /(?:\b(?:database|d1|sql|migration|credential|secret|token|authentication|auth|session)\b|قواعد? البيانات|قاعدة بيانات|كلمة المرور|مفتاح سري|المصادقة|الجلسة|الصلاحيات)/i;
  return recommendation && !forbidden.test(recommendation)
    ? recommendation
    : "راجع السجلات التقنية المنقحة، ثم اختبر أصغر تغيير في بيئة منفصلة.";
}

async function attemptIncidentRepair(env, report, incidentKey, requestId, analysis) {
  logIncidentEvent({
    event: "repair_started", incidentKey, requestId,
    category: analysis.category, severity: analysis.severity, status: report.status
  });
  try {
    const repair = await runAutonomousExtensionEdit(env, report, {
      blockedFingerprints: previousRepairFingerprints(incidentKey)
    });
    logIncidentEvent({
      event: repair.accepted ? "repair_accepted" : "repair_rejected",
      incidentKey, requestId, category: analysis.category,
      severity: analysis.severity, accepted: Boolean(repair.accepted), status: report.status
    });
    finishRepairAttempt(incidentKey, repair.accepted ? "accepted" : "rejected", Date.now(), repair.editFingerprint || null);
    return repair;
  } catch (error) {
    finishRepairAttempt(incidentKey, "failed");
    logIncidentEvent({
      event: "repair_failed", incidentKey, requestId,
      category: analysis.category, severity: analysis.severity, status: report.status
    });
    throw error;
  }
}

async function diagnose(env, report) {
  const baseline = classifyReport(report);

  if (!env.AI) {
    return {
      diagnosis: "تم استلام تقرير تقني منقح. تحليل الذكاء الاصطناعي غير مفعّل؛ التصنيف أدناه حتمي ومبني على رمز الخطأ وحالة HTTP.",
      category: baseline.category,
      severity: baseline.severity,
      recommendedAction: "راجع سجلات التشغيل المنقحة قبل اقتراح تعديل."
    };
  }

  const prompt = [
    "أنت محلل أعطال تقني لمشروع ECHO.",
    "حلل البيانات التقنية المسموح بها فقط.",
    "لا تفترض سببًا مؤكدًا دون دليل.",
    DIAGNOSIS_GUIDANCE,
    "لا تقترح أو تنفذ SQL أو تغييرات D1 أو أي تعديل لقواعد البيانات.",
    "أعد JSON فقط بالحقول: category, severity, diagnosis, recommendedAction.",
    "بيانات الخطأ:",
    JSON.stringify(report)
  ].join("\n");

  const result = await env.AI.run("@cf/zai-org/glm-4.7-flash", {
    messages: [
      { role: "system", content: "أنت محلل برمجيات آمن. لا تخترع أسبابًا مؤكدة." },
      { role: "user", content: prompt }
    ],
    max_completion_tokens: 350,
    chat_template_kwargs: { enable_thinking: false, clear_thinking: true }
  });

  const raw = result?.response || result?.choices?.[0]?.message?.content || "";
  try {
    const parsed = parseModelObject(raw);
    const categories = new Set(["server", "rate-limit", "request", "unclassified", "network", "configuration"]);
    const modelSeverity = ["low", "normal", "high", "critical"].includes(parsed.severity) ? parsed.severity : baseline.severity;
    const severity = baseline.severity === "high" && !["high", "critical"].includes(modelSeverity) ? "high" : modelSeverity;
    return {
      category: categories.has(parsed.category) ? parsed.category : baseline.category,
      severity,
      diagnosis: safeString(parsed.diagnosis, 700) || "لم يقدم النموذج تشخيصًا واضحًا.",
      recommendedAction: safeRecommendation(parsed.recommendedAction)
    };
  } catch {
    return {
      category: baseline.category,
      severity: baseline.severity,
      diagnosis: "تعذر تحليل مخرجات النموذج بصيغة صالحة.",
      recommendedAction: "راجع التقرير المنقح يدويًا."
    };
  }
}

const PRIMARY_ECHO_HEALTH_URL = "https://echo-api.khaled-alsawey-77.workers.dev/health";
const REPOSITORY = "ECHOAIII/ECHO-PUBLIC";
const DEPLOY_BRANCH = "cloudflare-dashboard-build";

async function githubRequest(env, path, options = {}) {
  if (typeof env.GITHUB_TOKEN !== "string" || !env.GITHUB_TOKEN) {
    throw new Error("GitHub automation is not configured.");
  }
  const response = await fetch("https://api.github.com" + path, {
    ...options,
    headers: {
      accept: "application/vnd.github+json",
      authorization: "Bearer " + env.GITHUB_TOKEN,
      "x-github-api-version": "2022-11-28",
      ...(options.body ? { "content-type": "application/json" } : {}),
      ...(options.headers || {})
    },
    signal: AbortSignal.timeout(12000)
  });
  if (response.status === 204) return null;
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error("GitHub API " + response.status + ": " + safeString(data.message, 120));
  return data;
}

async function canaryCoordinatorRequest(env, path, body) {
  const id = env.REPAIR_LEASES.idFromName("echo-operational-metrics-v1-0");
  const stub = env.REPAIR_LEASES.get(id);
  return stub.fetch("https://metrics.internal" + path, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body)
  });
}

async function loadOperationalMetricBuckets(env) {
  if (!env.REPAIR_LEASES || typeof env.REPAIR_LEASES.idFromName !== "function" ||
      typeof env.REPAIR_LEASES.get !== "function") throw new Error("Operational metrics storage is unavailable.");
  const shards = await Promise.all(Array.from({ length: 8 }, async (_, index) => {
    const id = env.REPAIR_LEASES.idFromName("echo-operational-metrics-v1-" + index);
    const stub = env.REPAIR_LEASES.get(id);
    const response = await stub.fetch("https://metrics.internal/metrics/snapshot", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: "{}"
    });
    if (!response.ok) throw new Error("Operational metrics shard unavailable.");
    return response.json();
  }));
  return shards.flatMap(item => Array.isArray(item.buckets) ? item.buckets : []);
}

async function runOperationalCanary(env) {
  let heartbeat = { status: "skipped", stage: "startup", reason: "preconditions_not_met" };
  let stage = "startup";
  try {
    if (!env.GITHUB_TOKEN) {
      heartbeat = { status: "failed", stage, reason: "github_token_missing" };
      return;
    }
    if (!env.REPAIR_LEASES || typeof env.REPAIR_LEASES.idFromName !== "function" ||
        typeof env.REPAIR_LEASES.get !== "function") {
      heartbeat = { status: "failed", stage, reason: "repair_leases_binding_missing" };
      return;
    }
    stage = "primary_health";
    let healthResponse;
    try {
      healthResponse = await fetch(PRIMARY_ECHO_HEALTH_URL + "?canary=" + Date.now(), {
        headers: { accept: "application/json", "cache-control": "no-cache" },
        signal: AbortSignal.timeout(5000)
      });
    } catch (error) {
      const timedOut = error?.name === "TimeoutError" || error?.name === "AbortError";
      heartbeat = { status: "failed", stage, reason: timedOut ? "health_timeout" : "health_network_error" };
      return;
    }
    if (!healthResponse.ok) {
      heartbeat = { status: "failed", stage, reason: "health_http_" + healthResponse.status };
      return;
    }

    let health;
    try {
      health = await healthResponse.json();
    } catch {
      heartbeat = { status: "failed", stage, reason: "health_invalid_json" };
      return;
    }
    const activeCommit = health?.buildCommit;
    if (health?.service !== "ECHO" || health?.status !== "online") {
      heartbeat = { status: "skipped", stage, reason: "health_identity_mismatch" };
      return;
    }
    if (!/^[a-f0-9]{40}$/.test(activeCommit || "")) {
      heartbeat = { status: "skipped", stage, reason: "health_commit_missing" };
      return;
    }

    stage = "github_release_alignment";
    const commits = await githubRequest(env,
      "/repos/" + REPOSITORY + "/commits?sha=" + DEPLOY_BRANCH + "&per_page=100");
    if (!Array.isArray(commits)) {
      heartbeat = { status: "skipped", stage, reason: "release_not_identified" };
      return;
    }
    const activeIndex = commits.findIndex(item => item?.sha === activeCommit);
    if (activeIndex < 0) {
      heartbeat = { status: "skipped", stage, reason: "release_not_identified" };
      return;
    }
    const active = commits[activeIndex];
    const expectedBranchHead = commits[0]?.sha;
    if (!/^[a-f0-9]{40}$/.test(expectedBranchHead || "")) {
      heartbeat = { status: "skipped", stage, reason: "release_not_identified" };
      return;
    }
    if (!isProductionBranchAlignedWithActiveRelease(commits, activeIndex)) {
      heartbeat = { status: "skipped", stage, reason: "branch_not_aligned" };
      const reset = await canaryCoordinatorRequest(env, "/canary/observe", {
        commitSha: activeCommit, regression: false, observedAt: Date.now()
      });
      if (!reset.ok) throw new Error("Could not reset canary state for an un-deployed source branch.");
      return;
    }
    const previous = commits.slice(activeIndex + 1).find(item =>
      typeof item?.commit?.message === "string" &&
      item.commit.message.includes("[deploy-echo-api]"));
    if (!previous || !/^[a-f0-9]{40}$/.test(previous.sha || "")) {
      heartbeat = { status: "skipped", stage, reason: "baseline_unavailable" };
      const reset = await canaryCoordinatorRequest(env, "/canary/observe", {
        commitSha: activeCommit, regression: false, observedAt: Date.now()
      });
      if (!reset.ok) throw new Error("Could not reset first-release canary state.");
      return;
    }

    const activeDeployedAt = Date.parse(active.commit?.committer?.date || active.commit?.author?.date || "");
    const baselineDeployedAt = Date.parse(previous.commit?.committer?.date || previous.commit?.author?.date || "");
    if (!Number.isFinite(activeDeployedAt) || !Number.isFinite(baselineDeployedAt)) {
      heartbeat = { status: "skipped", stage, reason: "insufficient_release_window" };
      return;
    }

    stage = "load_operational_metrics";
    const buckets = await loadOperationalMetricBuckets(env);
    const assessment = evaluateOperationalCanary({
      buckets,
      activeCommit,
      baselineCommit: previous.sha,
      activeDeployedAt,
      baselineDeployedAt,
      now: Date.now()
    });

    stage = "record_canary_assessment";
    heartbeat = { status: "completed", stage, reason: assessment.status,
      activeCommit, baselineCommit: previous.sha,
      baselineAttempts: assessment.baselineAttempts || 0,
      candidateAttempts: assessment.candidateAttempts || 0 };
    const regression = assessment.status === "regression_suspected";
    const observedAt = Date.now();
    const fingerprint = regression ? assessment.reason + ":" + activeCommit : undefined;
    const observationResponse = await canaryCoordinatorRequest(env, "/canary/observe", {
      commitSha: activeCommit,
      regression,
      ...(fingerprint ? { fingerprint } : {}),
      observedAt
    });
    if (!observationResponse.ok) throw new Error("Canary observation state unavailable.");
    const observation = await observationResponse.json();
    if (!regression || observation.confirmed !== true) {
      console.info("ECHO_CANARY " + JSON.stringify({
        status: assessment.status,
        reason: assessment.reason,
        activeCommit,
        baselineCommit: previous.sha,
        baselineAttempts: assessment.baselineAttempts || 0,
        candidateAttempts: assessment.candidateAttempts || 0,
        consecutiveRegressionChecks: observation.count || 0
      }));
      return;
    }

    stage = "rollback_preflight";
    const recheck = await fetch(PRIMARY_ECHO_HEALTH_URL + "?rollback_guard=" + Date.now(), {
      headers: { accept: "application/json", "cache-control": "no-cache" },
      signal: AbortSignal.timeout(5000)
    });
    const latestHealth = recheck.ok ? await recheck.json().catch(() => ({})) : {};
    if (latestHealth?.service !== "ECHO" || latestHealth?.status !== "online" ||
        latestHealth?.buildCommit !== activeCommit) {
      await canaryCoordinatorRequest(env, "/canary/observe", {
        commitSha: activeCommit, regression: false, observedAt: Date.now()
      });
      return;
    }

    const claimResponse = await canaryCoordinatorRequest(env, "/canary/claim", { commitSha: activeCommit });
    if (!claimResponse.ok) throw new Error("Canary rollback claim unavailable.");
    const claim = await claimResponse.json();
    if (claim.claimed !== true) return;

    try {
      stage = "rollback_dispatch";
      await githubRequest(env, "/repos/" + REPOSITORY +
        "/actions/workflows/rollback-deployed-commit.yml/dispatches", {
        method: "POST",
        body: JSON.stringify({
          ref: "main",
          inputs: {
            expected_active_commit: activeCommit,
            expected_branch_head: expectedBranchHead,
            baseline_commit: previous.sha,
            regression_reason: assessment.reason,
            baseline_attempts: String(assessment.baselineAttempts),
            candidate_attempts: String(assessment.candidateAttempts),
            baseline_failure_rate: String(assessment.baselineFailureRate),
            candidate_failure_rate: String(assessment.candidateFailureRate),
            baseline_p95_ms: String(assessment.baselineP95Ms),
            candidate_p95_ms: String(assessment.candidateP95Ms)
          }
        })
      });
      console.warn("ECHO_CANARY_ROLLBACK_DISPATCHED " + JSON.stringify({
        activeCommit,
        baselineCommit: previous.sha,
        reason: assessment.reason,
        baselineAttempts: assessment.baselineAttempts,
        candidateAttempts: assessment.candidateAttempts
      }));
    } catch (error) {
      await canaryCoordinatorRequest(env, "/canary/claim", { commitSha: activeCommit, release: true });
      throw error;
    }
  } catch (error) {
    heartbeat = { status: "failed", stage: typeof stage === "string" ? stage : "unknown",
      reason: "monitor_error" };
    console.warn("ECHO_CANARY_MONITOR_UNAVAILABLE " + String(error?.name || "monitor_error"));
  } finally {
    if (heartbeat.status === "skipped") {
      const reasonByStage = {
        primary_health: "health_unavailable",
        github_release_alignment: "release_not_identified",
        load_operational_metrics: "baseline_unavailable",
        record_canary_assessment: "insufficient_samples"
      };
      heartbeat = { ...heartbeat, stage, reason: reasonByStage[stage] || "release_not_identified" };
    }
    const record = { ...heartbeat, timestamp: Date.now() };
    console.info("ECHO_CANARY_HEARTBEAT " + JSON.stringify(record));
    if (!env.REPAIR_LEASES || typeof env.REPAIR_LEASES.idFromName !== "function" ||
        typeof env.REPAIR_LEASES.get !== "function") {
      console.warn("ECHO_CANARY_HEARTBEAT_STORAGE_UNAVAILABLE repair_leases_binding_missing");
    } else {
      try {
        const id = env.REPAIR_LEASES.idFromName("echo-operational-metrics-v1-0");
        const stub = env.REPAIR_LEASES.get(id);
        const saved = await stub.fetch("https://metrics.internal/canary/heartbeat", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(record)
        });
        if (!saved.ok) console.warn("ECHO_CANARY_HEARTBEAT_STORAGE_FAILED " + saved.status);
      } catch (error) {
        console.warn("ECHO_CANARY_HEARTBEAT_STORAGE_FAILED " + String(error?.name || "storage_error"));
      }
    }
  }
}

export default {
  async scheduled(controller, env, ctx) {
    ctx.waitUntil(runOperationalCanary(env));
  },

  async fetch(request, env) {
    const url = new URL(request.url);
    const origin = request.headers.get("Origin");
    const requestId = crypto.randomUUID();
    const send = (data, status = 200) => response(data, status, origin, requestId);

    if (request.method === "OPTIONS") {
      if (origin && !ALLOWED_ORIGINS.has(origin)) return new Response(null, { status: 403 });
      return new Response(null, {
        status: 204,
        headers: {
          "access-control-allow-methods": "GET, POST, OPTIONS",
          "access-control-allow-headers": "Content-Type, X-Echo-Timestamp, X-Echo-Signature",
          ...(origin ? { "access-control-allow-origin": origin } : {}),
          "access-control-max-age": "600",
          "x-request-id": requestId,
          "vary": "Origin"
        }
      });
    }

    if (origin && !ALLOWED_ORIGINS.has(origin)) {
      return send({ error: "Origin not allowed" }, 403, origin);
    }

    if (url.pathname === "/ping" && request.method === "GET") {
      return send({ service: "ECHO Evolution", status: "online", version: VERSION, check: "read-only", changesPerformed: false, timestamp: new Date().toISOString() });
    }

    if (url.pathname === "/canary/heartbeat/status" && request.method === "GET") {
      if (!env.REPAIR_LEASES || typeof env.REPAIR_LEASES.idFromName !== "function" ||
          typeof env.REPAIR_LEASES.get !== "function") {
        return send({ service: "ECHO Evolution", status: "unavailable", reason: "storage_unavailable" }, 503);
      }
      try {
        const id = env.REPAIR_LEASES.idFromName("echo-operational-metrics-v1-0");
        const stub = env.REPAIR_LEASES.get(id);
        const snapshot = await stub.fetch("https://metrics.internal/canary/heartbeat/snapshot", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: "{}"
        });
        if (!snapshot.ok) throw new Error("snapshot_unavailable");
        const data = await snapshot.json();
        const records = Array.isArray(data?.heartbeats) ? data.heartbeats : [];
        const latest = records.reduce((newest, item) =>
          Number.isSafeInteger(item?.timestamp) && (!newest || item.timestamp > newest.timestamp)
            ? item : newest, null);
        const ageSeconds = latest ? Math.max(0, Math.floor((Date.now() - latest.timestamp) / 1000)) : null;
        return send({
          service: "ECHO Evolution",
          status: latest ? latest.status : "not_seen",
          stage: latest?.stage || null,
          reason: latest?.reason || "no_heartbeat_recorded",
          lastHeartbeatAt: latest ? new Date(latest.timestamp).toISOString() : null,
          ageSeconds,
          fresh: ageSeconds !== null && ageSeconds <= 20 * 60,
          recordsAvailable: records.length,
          databaseChangesAllowed: false
        });
      } catch {
        return send({ service: "ECHO Evolution", status: "unavailable", reason: "snapshot_unavailable" }, 503);
      }
    }

    if (url.pathname === "/health" && request.method === "GET") {
      const databaseTargets = configuredDatabaseTargets(env);
      const databaseAdminConfigured = Boolean(env.EVOLUTION_DB_ADMIN_SECRET);
      const repairLeaseConfigured = Boolean(env.REPAIR_LEASES &&
        typeof env.REPAIR_LEASES.idFromName === "function" &&
        typeof env.REPAIR_LEASES.get === "function");
      const configured = Boolean(env.AI && env.GITHUB_TOKEN && env.EVOLUTION_INGEST_SECRET &&
        databaseAdminConfigured && databaseTargets.length === 10 && repairLeaseConfigured);
      return send({
        service: "ECHO Evolution",
        status: configured ? "ready" : "configuration_required",
        version: VERSION,
        mode: "isolated-autonomous-maintenance",
        configured: {
          workersAI: Boolean(env.AI),
          githubWriteToken: Boolean(env.GITHUB_TOKEN),
          ingestionSecret: Boolean(env.EVOLUTION_INGEST_SECRET),
          repairLeaseCoordinator: repairLeaseConfigured,
          operationalMetrics: repairLeaseConfigured,
          databaseAdminSecret: databaseAdminConfigured,
          databaseBindings: databaseTargets.length,
          databaseTargets: databaseTargets.map(item => item.target)
        },
        extensionModules: ["diagnostics", "prompt-library", "tool-registry"],
        extensionTools: EXTENSION_TOOLS.map(tool => tool.name),
        repair: { enabled: true, trigger: "high_or_critical_server_error", scope: "allowlisted_extension_modules_only", commit: "direct_to_echo-evolution", deployment: "automatic_after_ci_success" },
        selfRepairPR: { enabled: true, configured: Boolean(env.AI && env.GITHUB_TOKEN && repairLeaseConfigured), target: "ECHOAIII/ECHO-PUBLIC:cloudflare-dashboard-build", delivery: "autonomous_merge_after_checks", autoMerge: true, autoDeploy: true, databaseChangesAllowed: false },
        dependencies: { proposals: true, automaticInstallation: false, pullRequests: true, automaticMerge: false },
        databaseAccess: databaseTargets.length === 10,
        databaseMutation: databaseAdminConfigured && databaseTargets.length === 10,
        databaseOperations: ["inspect", "select", "parameterized_crud", "additive_schema_migrations", "ai_agent"],
        databaseDestructivePolicy: "DELETE and DROP INDEX require explicit confirmation; DROP TABLE and destructive ALTER are blocked",
        productionAppDeployment: false,
        security: { signature: "HMAC-SHA256", timestampWindowSeconds: MAX_CLOCK_SKEW_SECONDS, maximumReportBodyBytes: MAX_BODY_BYTES, maximumDatabaseAdminBodyBytes: 64 * 1024, signedRoutes: ["/report", "/repair", "/extend", "/repair/status", "/dependencies", "/metrics/ingest", "/metrics/snapshot", "/canary/heartbeat/snapshot", "/database/inspect", "/database/query", "/database/execute", "/database/migrate", "/database/agent"] }
      });
    }

    if (url.pathname.startsWith("/database/")) {
      if (request.method !== "POST") return send({ error: "Method not allowed" }, 405);
      if (origin) return send({ error: "Server-to-server database administration only" }, 403);
      const secret = env.EVOLUTION_DB_ADMIN_SECRET;
      const timestamp = request.headers.get("X-Echo-Timestamp");
      const signature = request.headers.get("X-Echo-Signature");
      if (typeof secret !== "string" || new TextEncoder().encode(secret).length < 32 ||
          !/^\\d{10}$/.test(timestamp || "") ||
          Math.abs(Math.floor(Date.now() / 1000) - Number(timestamp)) > MAX_CLOCK_SKEW_SECONDS ||
          !signature) {
        return send({ error: "Unauthorized" }, 401);
      }
      const boundedBody = await readBoundedJsonBody(request, 64 * 1024);
      if (!boundedBody.ok) {
        const status = boundedBody.status || 400;
        return send({ error: status === 413 ? "Request body exceeds the limit." : "Invalid request body." }, status);
      }
      const valid = await verifySignature(
        boundedBody.raw, timestamp, signature, secret, Math.floor(Date.now() / 1000)
      );
      if (!valid) return send({ error: "Unauthorized" }, 401);
      let input;
      try { input = JSON.parse(boundedBody.raw); }
      catch { return send({ error: "Invalid JSON." }, 400); }
      try {
        let result;
        if (url.pathname === "/database/inspect") result = await inspectDatabase(env, input);
        else if (url.pathname === "/database/query") result = await queryDatabase(env, input);
        else if (url.pathname === "/database/execute") result = await executeDatabase(env, input, requestId);
        else if (url.pathname === "/database/migrate") result = await applyDatabaseMigration(env, input, requestId);
        else if (url.pathname === "/database/agent") result = await runDatabaseAgent(env, input, requestId);
        else return send({ error: "Not found" }, 404);
        return send({ service: "ECHO Evolution", version: VERSION, ...result }, 200);
      } catch (error) {
        const status = Number.isInteger(error?.status) ? error.status : 500;
        console.error(JSON.stringify({
          service: "ECHO Evolution",
          event: "database_operation_failed",
          requestId,
          route: url.pathname,
          errorType: error instanceof Error ? error.name : "UnknownError"
        }));
        return send({
          error: status < 500 ? safeString(error?.message, 180) : "Database operation failed."
        }, status);
      }
    }

    if (!["/report", "/repair", "/extend", "/repair/status", "/dependencies", "/metrics/ingest", "/metrics/snapshot", "/canary/heartbeat/snapshot"].includes(url.pathname) || request.method !== "POST") {
      return send({ error: "Not found" }, 404, origin);
    }

    if (!env.EVOLUTION_INGEST_SECRET) {
      return send({ error: "Evolution ingestion is not configured." }, 503);
    }

    const timestampHeader = request.headers.get("X-Echo-Timestamp");
    const signatureHeader = request.headers.get("X-Echo-Signature");
    const timestampSeconds = Number(timestampHeader);
    if (typeof env.EVOLUTION_INGEST_SECRET !== "string" ||
        new TextEncoder().encode(env.EVOLUTION_INGEST_SECRET).length < 32 ||
        !/^\d{10}$/.test(timestampHeader || "") ||
        !Number.isSafeInteger(timestampSeconds) ||
        Math.abs(Math.floor(Date.now() / 1000) - timestampSeconds) > MAX_CLOCK_SKEW_SECONDS ||
        !signatureHeader) {
      return send({ error: "Unauthorized" }, 401);
    }

    const boundedBody = await readBoundedJsonBody(request, MAX_BODY_BYTES);
    if (!boundedBody.ok) {
      const message = boundedBody.error === "unsupported_media_type" ? "Content-Type must be application/json."
        : boundedBody.error === "body_too_large" ? "Request body exceeds the size limit."
        : "Invalid request body.";
      return send({ error: message }, boundedBody.status);
    }
    const rawBody = boundedBody.raw;

    const validSignature = await verifySignature(
      rawBody,
      request.headers.get("X-Echo-Timestamp"),
      request.headers.get("X-Echo-Signature"),
      env.EVOLUTION_INGEST_SECRET,
      Math.floor(Date.now() / 1000)
    );
    if (!validSignature) return send({ error: "Unauthorized" }, 401, origin);

    let body;
    try { body = JSON.parse(rawBody); }
    catch { return send({ error: "Invalid JSON." }, 400, origin); }

    try {
      if (url.pathname === "/metrics/ingest" || url.pathname === "/metrics/snapshot") {
        if (!env.REPAIR_LEASES || typeof env.REPAIR_LEASES.idFromName !== "function" ||
            typeof env.REPAIR_LEASES.get !== "function") {
          return send({ error: "Operational metrics storage is unavailable." }, 503);
        }
        if (url.pathname === "/metrics/ingest") {
          if (!body || typeof body !== "object" || Array.isArray(body)) {
            return send({ error: "Invalid operational metric." }, 400);
          }
          const shardSeed = typeof body.eventId === "string" && /^[a-f0-9]{32}$/.test(body.eventId)
            ? parseInt(body.eventId.slice(0, 8), 16) % 8
            : -1;
          if (shardSeed < 0) return send({ error: "Invalid operational metric identifier." }, 400);
          const id = env.REPAIR_LEASES.idFromName("echo-operational-metrics-v1-" + shardSeed);
          const stub = env.REPAIR_LEASES.get(id);
          const stored = await stub.fetch("https://metrics.internal/metrics/record", {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify(body)
          });
          const result = await stored.json().catch(() => ({}));
          return send(result, stored.status);
        }
        if (Object.keys(body || {}).length !== 0) {
          return send({ error: "Metrics snapshot accepts an empty object only." }, 400);
        }
        const shards = await Promise.all(Array.from({ length: 8 }, async (_, index) => {
          const id = env.REPAIR_LEASES.idFromName("echo-operational-metrics-v1-" + index);
          const stub = env.REPAIR_LEASES.get(id);
          const result = await stub.fetch("https://metrics.internal/metrics/snapshot", {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: "{}"
          });
          if (!result.ok) throw new Error("Metrics shard snapshot failed.");
          return result.json();
        }));
        const buckets = shards.flatMap(item => Array.isArray(item.buckets) ? item.buckets : [])
          .sort((a, b) => a.hour - b.hour || a.buildCommit.localeCompare(b.buildCommit))
          .slice(-3000);
        return send({ service: "ECHO Evolution", version: VERSION, buckets,
          retentionDays: 30, databaseChangesAllowed: false }, 200);
      }

      if (url.pathname === "/canary/heartbeat/snapshot") {
        if (Object.keys(body || {}).length !== 0) {
          return send({ error: "Heartbeat snapshot accepts an empty object only." }, 400);
        }
        const id = env.REPAIR_LEASES.idFromName("echo-operational-metrics-v1-0");
        const stub = env.REPAIR_LEASES.get(id);
        const snapshot = await stub.fetch("https://metrics.internal/canary/heartbeat/snapshot", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: "{}"
        });
        if (!snapshot.ok) return send({ error: "Canary heartbeat snapshot unavailable." }, 503);
        const data = await snapshot.json();
        return send({
          service: "ECHO Evolution",
          version: VERSION,
          ...data,
          storage: "durable_object",
          databaseChangesAllowed: false
        }, 200);
      }

      if (url.pathname === "/repair/status") {
        if (!body || typeof body !== "object" || Array.isArray(body)) {
          return send({ error: "A valid repair status request is required." }, 400, origin);
        }
        if (Object.keys(body).length === 1 && Number.isInteger(body.pullRequestNumber)) {
          const verification = await getSelfRepairPullRequestStatus(env, body.pullRequestNumber);
          return send({
            service: "ECHO Evolution",
            version: VERSION,
            ...verification,
            nextStep: verification.status === "checks_passed"
              ? "checks_passed_automatic_merge_and_deployment_workflow_started"
              : verification.status === "pending"
                ? "wait_for_required_pr_checks"
                : "inspect_failed_or_invalid_repair_proposal"
          }, verification.status === "invalid" ? 400 : 200, origin);
        }
        if (Object.keys(body).length !== 1 || typeof body.commitSha !== "string" ||
            !/^[a-f0-9]{40}$/.test(body.commitSha)) {
          return send({ error: "A valid commitSha or pullRequestNumber is required." }, 400, origin);
        }
        const verification = await verifyRepairDeployment(env, body.commitSha);
        return send({
          service: "ECHO Evolution",
          version: VERSION,
          ...verification,
          nextStep: verification.status === "deployment_verified"
            ? "deployment_verified_symptom_still_requires_observation"
            : verification.status === "pending"
              ? "wait_for_ci_and_deployment_then_check_again"
              : "inspect_failed_checks_or_live_health"
        }, verification.status === "invalid" ? 400 : 200, origin);
      }

      if (url.pathname === "/dependencies") {
        const dependencyRequest = validateDependencyRequest(body);
        if (!dependencyRequest) return send({ error: "Invalid dependency request." }, 400, origin);
        const result = await runDependencyProposal(env, dependencyRequest.need);
        return send({
          service: "ECHO Evolution",
          version: VERSION,
          ...result,
          nextStep: result.accepted ? "human_review_and_ci" : "no_dependency_pr"
        }, result.accepted ? 201 : 200, origin);
      }

      const report = validateReport(body);
      if (!report) return send({ error: "Invalid report." }, 400, origin);
      const incidentKey = await createIncidentKey(report);
      logIncidentEvent({ event: "incident_received", incidentKey, requestId, status: report.status });

      // ECHO self-improvement diagnostics use a constrained, validation-gated autonomous repair path.
      // The incoming protocol is validated against server-side constants.
      // Database, secrets, workflow definitions, deployment configuration, and primary Worker source remain excluded; validated repairs may merge and deploy automatically.
      if (Object.hasOwn(body, "diagnostic")) {
        if (!Number.isInteger(report.status) || report.status < 500) {
          return send({
            service: "ECHO Evolution",
            version: VERSION,
            accepted: true,
            repairAccepted: false,
            nextStep: "self_repair_requires_server_error"
          }, 200, origin);
        }
        // Reuse the per-isolate incident guard so repeated reports do not
        // create duplicate draft PRs during the cooldown window. This is a
        // best-effort throttle; it does not persist state or touch any database.
        const repairClaim = claimRepairAttempt(incidentKey);
        if (!repairClaim.allowed) {
          return send({
            service: "ECHO Evolution",
            version: VERSION,
            accepted: true,
            repairAccepted: false,
            repairSuppressed: true,
            suppression: {
              reason: repairClaim.reason,
              retryAfterMs: repairClaim.retryAfterMs
            },
            incidentKey,
            nextStep: "repeated_self_repair_suppressed_during_cooldown"
          }, 200, origin);
        }

        let proposal;
        try {
          proposal = await createSelfRepairPullRequest(env, { diagnostic: body.diagnostic, incidentKey });
          finishRepairAttempt(incidentKey, proposal.accepted ? "accepted" : "rejected");
        } catch (error) {
          finishRepairAttempt(incidentKey, "failed");
          throw error;
        }

        const repairTracking = proposal.accepted ? {
          pullRequestNumber: proposal.pullRequestNumber,
          pullRequestUrl: proposal.pullRequestUrl,
          branch: proposal.branch,
          incidentKey,
          statusPath: "/repair/status",
          verification: "automatic_validation_merge_and_deploy_pending",
          symptomResolution: "not_measured"
        } : null;
        logIncidentEvent({
          event: proposal.accepted ? "self_repair_pr_created" : "self_repair_pr_rejected",
          incidentKey, requestId, status: report.status, accepted: proposal.accepted === true
        });
        return send({
          service: "ECHO Evolution",
          version: VERSION,
          accepted: true,
          report,
          incidentKey,
          repair: proposal,
          repairAccepted: proposal.accepted === true,
          repairSuppressed: proposal.suppressed === true,
          repairTracking,
          nextStep: proposal.accepted
            ? "ready_pr_created_automatic_merge_and_deploy_after_required_checks"
            : proposal.suppressed
              ? "duplicate_repair_proposal_suppressed"
              : "diagnosis_received_no_safe_repair_pr_created"
        }, proposal.accepted ? 201 : 200, origin);
      }

      if (url.pathname === "/repair" || url.pathname === "/extend") {
        const result = await runAutonomousExtensionEdit(env, report);
        return send({
          service: "ECHO Evolution",
          version: VERSION,
          ...result,
          repairScope: "allowlisted_extension_modules_only",
          nextStep: result.accepted ? "direct_commit_and_ci_gated_deploy" : "no_safe_extension_change"
        }, result.accepted ? 201 : 200, origin);
      }

      const analysis = await diagnose(env, report);
      logIncidentEvent({
        event: "diagnosis_completed", incidentKey, requestId,
        category: analysis.category, severity: analysis.severity, status: report.status
      });

      // Automatically attempt a constrained extension repair for server-side failures.
      // Client/request errors remain diagnostic-only. The editor has no database access
      // and can write only the isolated extension allowlist.
      if (report.status >= 500 && ["high", "critical"].includes(analysis.severity)) {
        const repairClaim = claimRepairAttempt(incidentKey);
        if (!repairClaim.allowed) {
          return send({
            service: "ECHO Evolution",
            version: VERSION,
            accepted: true,
            report,
            incidentKey,
            analysis,
            repairSuppressed: true,
            suppression: repairClaim,
            nextStep: "repeated_repair_suppressed_during_cooldown"
          }, 200, origin);
        }
        const repair = await attemptIncidentRepair(env, report, incidentKey, requestId, analysis);
        return send({
          service: "ECHO Evolution",
          version: VERSION,
          accepted: true,
          report,
          incidentKey,
          analysis,
          repair,
          repairScope: "allowlisted_extension_modules_only",
          repairTracking: repair.accepted && /^[a-f0-9]{40}$/.test(repair.commitSha || "")
            ? {
                commitSha: repair.commitSha,
                incidentKey,
                statusPath: "/repair/status",
                verification: "pending_ci_and_deployment",
                symptomResolution: "not_measured"
              }
            : null,
          nextStep: repair.accepted
            ? "extension_commit_created_ci_and_deploy_pending"
            : "diagnosis_completed_repair_not_applied"
        }, 200, origin);
      }

      return send({
        service: "ECHO Evolution",
        version: VERSION,
        accepted: true,
        report,
        incidentKey,
        analysis,
        nextStep: "diagnosis_only"
      }, 200, origin);
    } catch (error) {
      // Never log request bodies, signatures, secrets, package requests, or model output.
      console.error(JSON.stringify({ service: "ECHO Evolution", event: "processing_failed", requestId, errorType: error instanceof Error ? error.name : "UnknownError" }));
      return send({ error: "Evolution processing temporarily unavailable." }, 502);
    }
  }
};

export { RepairLeaseCoordinator };
