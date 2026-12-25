import test from "node:test";
import assert from "node:assert/strict";
import worker from "../src/index.js";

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
