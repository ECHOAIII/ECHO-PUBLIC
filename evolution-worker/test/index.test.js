import test from "node:test";
import assert from "node:assert/strict";
import worker from "../src/index.js";
import { RepairLeaseCoordinator } from "../src/repair-lease.js";

const SECRET = "test-only-secret-for-evolution-route";
const encoder = new TextEncoder();

async function signature(raw, timestamp) {
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(SECRET),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const bytes = new Uint8Array(await crypto.subtle.sign(
    "HMAC",
    key,
    encoder.encode(timestamp + "." + raw)
  ));
  return [...bytes].map(byte => byte.toString(16).padStart(2, "0")).join("");
}

async function signedRequest(path, body, secret = SECRET) {
  const raw = JSON.stringify(body);
  const timestamp = String(Math.floor(Date.now() / 1000));
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const bytes = new Uint8Array(await crypto.subtle.sign(
    "HMAC",
    key,
    encoder.encode(timestamp + "." + raw)
  ));
  const digest = [...bytes].map(byte => byte.toString(16).padStart(2, "0")).join("");
  return new Request("https://evolution.test" + path, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "X-Echo-Timestamp": timestamp,
      "X-Echo-Signature": digest
    },
    body: raw
  });
}

const safeReport = {
  component: "frontend",
  errorCode: "JAVASCRIPT_ERROR",
  status: 500,
  route: "/",
  appVersion: "test"
};

test("health reports that repair proposals are not database-enabled", async () => {
  const response = await worker.fetch(
    new Request("https://evolution.test/health"),
    {},
  );
  const body = await response.json();
  assert.equal(response.status, 200);
  assert.equal(body.databaseAccess, false);
  assert.equal(body.databaseMutation, false);
  assert.equal(body.repair.scope, "allowlisted_extension_modules_only");
  assert.equal(response.headers.get("x-request-id"), body.requestId);
  assert.ok(body.requestId);
});

test("ping is read-only and does not require secrets", async () => {
  const response = await worker.fetch(new Request("https://evolution.test/ping"), {});
  const body = await response.json();
  assert.equal(response.status, 200);
  assert.equal(body.status, "online");
  assert.equal(body.changesPerformed, false);
});

test("heartbeat storage accepts every current canary diagnostic reason", async () => {
  const values = new Map();
  const storage = {
    put: async (key, value) => values.set(key, value),
    list: async ({ prefix }) => new Map([...values].filter(([key]) => key.startsWith(prefix))),
    delete: async key => values.delete(key)
  };
  const coordinator = new RepairLeaseCoordinator({ storage });
  const reasons = [
    "github_token_missing", "repair_leases_binding_missing",
    "health_timeout", "health_network_error", "health_http_503",
    "health_invalid_json", "health_identity_mismatch", "health_commit_missing",
    "monitor_error", "healthy"
  ];
  for (let index = 0; index < reasons.length; index++) {
    const response = await coordinator.fetch(new Request("https://metrics.internal/canary/heartbeat", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        status: "failed",
        stage: reasons[index].startsWith("health_") ? "primary_health" : "startup",
        reason: reasons[index],
        timestamp: Date.now() + index
      })
    }));
    assert.equal(response.status, 200, reasons[index]);
    assert.equal((await response.json()).accepted, true);
  }
  assert.equal(values.size, reasons.length);
});

test("heartbeat storage rejects malformed HTTP diagnostic reason codes", async () => {
  const coordinator = new RepairLeaseCoordinator({ storage: {
    put: async () => assert.fail("invalid heartbeat must not be stored"),
    list: async () => new Map(),
    delete: async () => {}
  }});
  const response = await coordinator.fetch(new Request("https://metrics.internal/canary/heartbeat", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      status: "failed", stage: "primary_health",
      reason: "health_http_999", timestamp: Date.now()
    })
  }));
  assert.equal(response.status, 400);
  assert.equal((await response.json()).error, "invalid_canary_heartbeat");
});

test("heartbeat status exposes only a sanitized read-only summary", async () => {
  const timestamp = Date.now() - 60_000;
  const env = {
    REPAIR_LEASES: {
      idFromName: name => name,
      get: () => ({
        fetch: async () => Response.json({
          heartbeats: [
            { status: "completed", stage: "record_canary_assessment", reason: "healthy",
              timestamp, activeCommit: "a".repeat(40), candidateAttempts: 9 }
          ],
          retentionDays: 30
        })
      })
    }
  };
  const response = await worker.fetch(new Request("https://evolution.test/canary/heartbeat/status"), env);
  const body = await response.json();
  assert.equal(response.status, 200);
  assert.equal(body.status, "completed");
  assert.equal(body.reason, "healthy");
  assert.equal(body.fresh, true);
  assert.equal(body.recordsAvailable, 1);
  assert.equal(Object.hasOwn(body, "activeCommit"), false);
  assert.equal(Object.hasOwn(body, "candidateAttempts"), false);
  assert.equal(body.databaseChangesAllowed, false);
});

test("heartbeat status reports not_seen when no scheduled heartbeat exists", async () => {
  const env = {
    REPAIR_LEASES: {
      idFromName: name => name,
      get: () => ({ fetch: async () => Response.json({ heartbeats: [], retentionDays: 30 }) })
    }
  };
  const response = await worker.fetch(new Request("https://evolution.test/canary/heartbeat/status"), env);
  const body = await response.json();
  assert.equal(response.status, 200);
  assert.equal(body.status, "not_seen");
  assert.equal(body.fresh, false);
  assert.equal(body.lastHeartbeatAt, null);
});

test("rejects non-JSON requests before signature processing", async () => {
  const request = await signedRequest("/report", safeReport);
  const headers = new Headers(request.headers);
  headers.set("content-type", "text/plain");
  const altered = new Request(request.url, { method: "POST", headers, body: JSON.stringify(safeReport) });
  const response = await worker.fetch(altered, { EVOLUTION_INGEST_SECRET: SECRET });
  assert.equal(response.status, 415);
});

test("rejects oversized request bodies before parsing or signature verification", async () => {
  const body = { ...safeReport, route: "/" + "x".repeat(13000) };
  const request = await signedRequest("/report", body);
  const response = await worker.fetch(request, { EVOLUTION_INGEST_SECRET: SECRET });
  assert.equal(response.status, 413);
});

test("rejects weak HMAC secrets", async () => {
  const weak = "short-secret";
  const request = await signedRequest("/report", safeReport, weak);
  const response = await worker.fetch(request, { EVOLUTION_INGEST_SECRET: weak });
  assert.equal(response.status, 401);
});

test("signed /repair requests reach the constrained repair engine", async () => {
  const request = await signedRequest("/repair", safeReport);
  const response = await worker.fetch(request, { EVOLUTION_INGEST_SECRET: SECRET });
  const body = await response.json();

  assert.equal(response.status, 200);
  assert.equal(body.service, "ECHO Evolution");
  assert.equal(body.accepted, false);
  assert.equal(body.error, "Workers AI binding is unavailable.");
  assert.equal(body.nextStep, "no_safe_extension_change");
});

test("signed server-error /report automatically attempts a constrained repair", async () => {
  const request = await signedRequest("/report", safeReport);
  const response = await worker.fetch(request, { EVOLUTION_INGEST_SECRET: SECRET });
  const body = await response.json();

  assert.equal(response.status, 200);
  assert.equal(body.accepted, true);
  assert.equal(body.analysis.severity, "high");
  assert.equal(body.repair.accepted, false);
  assert.equal(body.repair.error, "Workers AI binding is unavailable.");
  assert.equal(body.nextStep, "diagnosis_completed_repair_not_applied");
});

test("signed client-error /report remains diagnosis-only", async () => {
  const request = await signedRequest("/report", { ...safeReport, status: 400, errorCode: "HTTP_400" });
  const response = await worker.fetch(request, { EVOLUTION_INGEST_SECRET: SECRET });
  const body = await response.json();

  assert.equal(response.status, 200);
  assert.equal(body.analysis.severity, "normal");
  assert.equal(Object.hasOwn(body, "repair"), false);
  assert.equal(body.nextStep, "diagnosis_only");
});

test("unsigned /repair requests are rejected before repair execution", async () => {
  const response = await worker.fetch(
    new Request("https://evolution.test/repair", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(safeReport)
    }),
    { EVOLUTION_INGEST_SECRET: SECRET }
  );
  assert.equal(response.status, 401);
});

async function runPrimaryHealthCanary(fetchImpl, overrides = {}) {
  const originalFetch = globalThis.fetch;
  let savedHeartbeat = null;
  globalThis.fetch = fetchImpl;
  try {
    let scheduled;
    const env = {
      GITHUB_TOKEN: "test-token",
      REPAIR_LEASES: {
        idFromName: () => "test",
        get: () => ({
          fetch: async (_url, init) => {
            savedHeartbeat = JSON.parse(init.body);
            return new Response("{}", { status: 200 });
          }
        })
      },
      ...overrides
    };
    await worker.scheduled({}, env, {
      waitUntil: promise => { scheduled = promise; }
    });
    await scheduled;
    return savedHeartbeat;
  } finally {
    globalThis.fetch = originalFetch;
  }
}

test("canary persists a safe heartbeat when the GitHub token is missing", async () => {
  const heartbeat = await runPrimaryHealthCanary(
    async () => { throw new Error("fetch must not run without GitHub token"); },
    { GITHUB_TOKEN: undefined }
  );
  assert.equal(heartbeat.status, "failed");
  assert.equal(heartbeat.stage, "startup");
  assert.equal(heartbeat.reason, "github_token_missing");
  assert.equal(Object.hasOwn(heartbeat, "error"), false);
});

test("canary does not throw when heartbeat storage binding is missing", async () => {
  const heartbeat = await runPrimaryHealthCanary(
    async () => { throw new Error("fetch must not run without storage binding"); },
    { REPAIR_LEASES: undefined }
  );
  assert.equal(heartbeat, null);
});

test("canary records primary health HTTP status without leaking response details", async () => {
  const heartbeat = await runPrimaryHealthCanary(async () =>
    new Response("private upstream detail", { status: 503 })
  );
  assert.equal(heartbeat.status, "failed");
  assert.equal(heartbeat.stage, "primary_health");
  assert.equal(heartbeat.reason, "health_http_503");
  assert.equal(Object.hasOwn(heartbeat, "error"), false);
});

test("canary distinguishes invalid primary health JSON", async () => {
  const heartbeat = await runPrimaryHealthCanary(async () =>
    new Response("{not-json", { status: 200 })
  );
  assert.equal(heartbeat.reason, "health_invalid_json");
});

test("canary distinguishes primary health timeouts", async () => {
  const heartbeat = await runPrimaryHealthCanary(async () => {
    const error = new Error("private timeout detail");
    error.name = "TimeoutError";
    throw error;
  });
  assert.equal(heartbeat.reason, "health_timeout");
});

test("canary distinguishes primary health network failures", async () => {
  const heartbeat = await runPrimaryHealthCanary(async () => {
    throw new TypeError("private network detail");
  });
  assert.equal(heartbeat.reason, "health_network_error");
});
