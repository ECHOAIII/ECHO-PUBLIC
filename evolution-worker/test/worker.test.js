import test from "node:test";
import assert from "node:assert/strict";
import worker from "../src/index.js";
import { repairStatusNotice } from "../src/extension-editor.js";
import { extractRepairTracking, formatRepairStatusForChat, fetchRepairStatusFromEvolution } from "../src/echo-api-repair-bridge.js";
import { createHmac } from "node:crypto";
import { classifyReport } from "../extensions/diagnostics.js";
import { createIncidentKey, incidentMaterial } from "../extensions/incident-correlation.js";
import { createIncidentEvent, logIncidentEvent } from "../extensions/incident-history.js";
import { claimRepairAttempt, finishRepairAttempt, previousRepairFingerprints, repairGuardSnapshot } from "../extensions/repair-guard.js";

const secret = "test-evolution-secret-with-at-least-32-bytes";
const env = { EVOLUTION_INGEST_SECRET: secret };

function signedRequest(body, overrides = {}, path = "/report") {
  const raw = typeof body === "string" ? body : JSON.stringify(body);
  const timestamp = String(Math.floor(Date.now() / 1000));
  const signature = createHmac("sha256", secret)
    .update(timestamp + "." + raw)
    .digest("hex");
  return new Request("https://evolution.example" + path, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-echo-timestamp": timestamp,
      "x-echo-signature": signature,
      ...overrides
    },
    body: raw
  });
}

test("repair status notices never claim symptom resolution without evidence", () => {
  assert.match(repairStatusNotice("pending"), /لم نعتبر المشكلة محلولة/);
  assert.match(repairStatusNotice("failed"), /لم يتم اعتماد الإصلاح/);
  assert.match(repairStatusNotice("deployment_verified"), /زوال العطل الأصلي لم يُثبت بعد/);
  assert.match(repairStatusNotice("deployed_but_health_not_ready"), /لم يؤكد جاهزيتها/);
  assert.match(repairStatusNotice("unknown"), /لم يتم اعتماد حل المشكلة/);
});

test("chat bridge accepts only exact repair tracking identifiers", () => {
  const tracking = {
    commitSha: "b".repeat(40),
    incidentKey: "inc_" + "c".repeat(20),
    statusPath: "/repair/status"
  };
  assert.deepEqual(extractRepairTracking({ repairTracking: tracking }), {
    commitSha: tracking.commitSha,
    incidentKey: tracking.incidentKey,
    verification: "pending_ci_and_deployment"
  });
  assert.equal(extractRepairTracking({ repairTracking: { ...tracking, commitSha: "bad" } }), null);
  assert.equal(extractRepairTracking({ repairTracking: null }), null);
});

test("chat bridge status language does not claim the incident was fixed", () => {
  assert.match(formatRepairStatusForChat({ status: "pending" }), /لم يتم اعتبار المشكلة محلولة/);
  assert.match(formatRepairStatusForChat({ status: "failed" }), /المشكلة لم تُحل/);
  assert.match(formatRepairStatusForChat({ status: "deployment_verified" }), /لم يثبت بعد زوال العطل الأصلي/);
  assert.match(formatRepairStatusForChat({ status: "deployed_but_health_not_ready" }), /لا نعتبر الإصلاح ناجحًا/);
});

test("chat bridge rejects invalid commit SHA before network access", async () => {
  const result = await fetchRepairStatusFromEvolution({
    EVOLUTION_REPORT_URL: "https://evolution.example/report",
    EVOLUTION_INGEST_SECRET: "x".repeat(40)
  }, "invalid");
  assert.equal(result.status, "invalid");
  assert.equal(result.verified, false);
});

test("diagnostics classify server failures deterministically", () => {
  assert.deepEqual(classifyReport({ status: 503, errorCode: "HTTP_503" }), {
    category: "server", severity: "high"
  });
  assert.deepEqual(classifyReport({ status: null, errorCode: "TIMEOUT" }), {
    category: "server", severity: "high"
  });
});

test("diagnostics distinguish rate limits, network and authorization failures", () => {
  assert.deepEqual(classifyReport({ status: 429, errorCode: "HTTP_429" }), {
    category: "rate-limit", severity: "normal"
  });
  assert.deepEqual(classifyReport({ status: null, errorCode: "NETWORK_ERROR" }), {
    category: "network", severity: "normal"
  });
  assert.deepEqual(classifyReport({ status: 401, errorCode: "HTTP_401" }), {
    category: "configuration", severity: "normal"
  });
});

test("incident correlation groups equivalent sanitized routes", async () => {
  const first = {
    component: "api", errorCode: "HTTP_503", status: 503,
    route: "/chat/12345"
  };
  const second = {
    component: "api", errorCode: "HTTP_503", status: 503,
    route: "/chat/67890"
  };
  assert.equal(incidentMaterial(first), incidentMaterial(second));
  assert.equal(await createIncidentKey(first), await createIncidentKey(second));
});

test("incident correlation separates different components and excludes message content", async () => {
  const base = {
    component: "api", errorCode: "HTTP_503", status: 503,
    route: "/chat", message: "private message A"
  };
  const changedMessage = { ...base, message: "private message B" };
  const otherComponent = { ...base, component: "frontend" };
  assert.equal(await createIncidentKey(base), await createIncidentKey(changedMessage));
  assert.notEqual(await createIncidentKey(base), await createIncidentKey(otherComponent));
});


test("incident lifecycle events are correlated and contain only bounded operational fields", () => {
  const event = createIncidentEvent({
    event: "repair_accepted",
    incidentKey: "inc_0123456789abcdefabcd",
    requestId: "123e4567-e89b-12d3-a456-426614174000",
    category: "server",
    severity: "high",
    accepted: true,
    status: 503,
    message: "PRIVATE USER MESSAGE",
    sessionToken: "SECRET"
  });
  assert.equal(event.event, "repair_accepted");
  assert.equal(event.incidentKey, "inc_0123456789abcdefabcd");
  assert.equal(event.accepted, true);
  assert.equal("message" in event, false);
  assert.equal("sessionToken" in event, false);
  assert.equal("requestId" in event, true);
});

test("incident lifecycle logger rejects unknown events and logs sanitized records", () => {
  assert.throws(() => createIncidentEvent({
    event: "delete_everything",
    incidentKey: "inc_0123456789abcdefabcd"
  }), TypeError);
  let written = "";
  const record = logIncidentEvent({
    event: "incident_received",
    incidentKey: "inc_0123456789abcdefabcd"
  }, { log(value) { written = value; } });
  assert.deepEqual(JSON.parse(written), record);
});


test("repair guard suppresses duplicate and concurrent attempts for the same incident", () => {
  const key = "inc_aaaaaaaaaaaaaaaaaaaa";
  const now = Date.now() + 1000;
  assert.equal(claimRepairAttempt(key, now).allowed, true);
  const duplicate = claimRepairAttempt(key, now + 1);
  assert.equal(duplicate.allowed, false);
  assert.equal(duplicate.reason, "attempt_in_progress");
  assert.equal(finishRepairAttempt(key, "failed", now + 2), true);
  const retry = claimRepairAttempt(key, now + 3);
  assert.equal(retry.allowed, false);
  assert.equal(retry.reason, "cooldown");
  assert.equal(retry.previousOutcome, "failed");
});

test("repair guard permits a new attempt after cooldown and rejects malformed keys", () => {
  const key = "inc_bbbbbbbbbbbbbbbbbbbb";
  const now = Date.now() + 100000;
  assert.equal(claimRepairAttempt("invalid", now).allowed, false);
  assert.equal(claimRepairAttempt(key, now).allowed, true);
  assert.equal(finishRepairAttempt(key, "accepted", now + 1), true);
  assert.equal(claimRepairAttempt(key, now + 15 * 60 * 1000 + 2).allowed, true);
  assert.equal(repairGuardSnapshot().scope, "per-isolate-best-effort");
});

test("repair guard remembers prior proposal fingerprints for duplicate rejection", () => {
  const key = "inc_cccccccccccccccccccc";
  const fingerprint = "a".repeat(64);
  const now = Date.now() + 500000;
  assert.equal(claimRepairAttempt(key, now).allowed, true);
  assert.equal(finishRepairAttempt(key, "failed", now + 1, fingerprint), true);
  assert.deepEqual(previousRepairFingerprints(key), [fingerprint]);
  assert.equal(claimRepairAttempt(key, now + 15 * 60 * 1000 + 2).allowed, true);
  assert.equal(previousRepairFingerprints(key).includes(fingerprint), true);
});

test("health confirms isolated diagnostic-only mode", async () => {
  const response = await worker.fetch(new Request("https://evolution.example/health"), env);
  const data = await response.json();
  assert.equal(response.status, 200);
  assert.equal(data.databaseAccess, false);
  assert.equal(data.databaseMutation, false);
  assert.equal(data.repair.scope, "allowlisted_extension_modules_only");
  assert.equal(data.productionAppDeployment, false);
});

test("report rejects missing signature", async () => {
  const response = await worker.fetch(new Request("https://evolution.example/report", {
    method: "POST",
    body: JSON.stringify({ component: "api", errorCode: "HTTP_500" })
  }), env);
  assert.equal(response.status, 401);
});

test("report automatically attempts constrained repair for signed server errors and drops sensitive extras", async () => {
  const response = await worker.fetch(signedRequest({
    component: "api",
    errorCode: "HTTP_503",
    status: 503,
    route: "/chat",
    appVersion: "6.1",
    message: "PRIVATE CONVERSATION TEXT",
    sessionToken: "DO_NOT_ACCEPT",
    recoveryCode: "DO_NOT_ACCEPT"
  }), env);
  const data = await response.json();
  assert.equal(response.status, 200);
  assert.equal(data.accepted, true);
  assert.equal(data.report.component, "api");
  assert.equal(data.report.errorCode, "HTTP_503");
  assert.equal("message" in data.report, false);
  assert.equal("sessionToken" in data.report, false);
  assert.equal("recoveryCode" in data.report, false);
  assert.equal(data.repair.accepted, false);
  assert.equal(data.repair.error, "Workers AI binding is unavailable.");
  assert.equal(data.repairTracking, null);
  assert.equal(data.nextStep, "diagnosis_completed_repair_not_applied");
});

test("repair status endpoint requires a signed request and exact commit SHA", async () => {
  const missingSignature = await worker.fetch(new Request("https://evolution.example/repair/status", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ commitSha: "a".repeat(40) })
  }), env);
  assert.equal(missingSignature.status, 401);

  const invalidSha = await worker.fetch(signedRequest({
    commitSha: "not-a-commit"
  }, {}, "/repair/status"), env);
  assert.equal(invalidSha.status, 400);
});

test("report rejects stale signed requests", async () => {
  const raw = JSON.stringify({ component: "api", errorCode: "HTTP_500" });
  const oldTimestamp = String(Math.floor(Date.now() / 1000) - 600);
  const signature = createHmac("sha256", secret)
    .update(oldTimestamp + "." + raw).digest("hex");
  const response = await worker.fetch(new Request("https://evolution.example/report", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-echo-timestamp": oldTimestamp,
      "x-echo-signature": signature
    },
    body: raw
  }), env);
  assert.equal(response.status, 401);
});

test("report rejects invalid JSON even when signed", async () => {
  const response = await worker.fetch(signedRequest("{"), env);
  assert.equal(response.status, 400);
});

test("disallowed browser origin is rejected", async () => {
  const response = await worker.fetch(new Request("https://evolution.example/health", {
    headers: { origin: "https://attacker.example" }
  }), env);
  assert.equal(response.status, 403);
});

test("dependency proposals require a signed request", async () => {
  const response = await worker.fetch(new Request("https://evolution.example/dependencies", {
    method: "POST",
    body: JSON.stringify({ need: "Need a schema validation library" })
  }), env);
  assert.equal(response.status, 401);
});

test("dependency request rejects extra model-controlled fields", async () => {
  const response = await worker.fetch(signedRequest({
    need: "Need a schema validation library",
    package: "attacker-controlled"
  }, {}, "/dependencies"), env);
  assert.equal(response.status, 400);
});
