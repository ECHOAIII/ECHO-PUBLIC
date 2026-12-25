import test from "node:test";
import assert from "node:assert/strict";
import worker from "../src/index.js";

const env = { EVOLUTION_INGEST_TOKEN: "test-ingest-token" };

test("health confirms isolated diagnostic-only mode", async () => {
  const response = await worker.fetch(
    new Request("https://evolution.example/health"),
    env
  );
  const data = await response.json();
  assert.equal(response.status, 200);
  assert.equal(data.databaseAccess, false);
  assert.equal(data.automaticCodeChanges, false);
  assert.equal(data.productionDeployment, false);
});

test("report endpoint rejects missing credentials", async () => {
  const response = await worker.fetch(
    new Request("https://evolution.example/report", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ component: "api", errorCode: "HTTP_500" })
    }),
    env
  );
  assert.equal(response.status, 401);
});

test("report accepts allowlisted metadata and ignores sensitive extra fields", async () => {
  const response = await worker.fetch(
    new Request("https://evolution.example/report", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "authorization": "Bearer test-ingest-token"
      },
      body: JSON.stringify({
        component: "api",
        errorCode: "HTTP_503",
        status: 503,
        route: "/chat",
        appVersion: "6.1",
        message: "PRIVATE CONVERSATION TEXT",
        sessionToken: "DO_NOT_ACCEPT",
        recoveryCode: "DO_NOT_ACCEPT"
      })
    }),
    env
  );
  const data = await response.json();
  assert.equal(response.status, 200);
  assert.equal(data.accepted, true);
  assert.equal(data.report.component, "api");
  assert.equal(data.report.errorCode, "HTTP_503");
  assert.equal("message" in data.report, false);
  assert.equal("sessionToken" in data.report, false);
  assert.equal("recoveryCode" in data.report, false);
  assert.equal(data.nextStep, "diagnosis_only");
});

test("report rejects invalid JSON", async () => {
  const response = await worker.fetch(
    new Request("https://evolution.example/report", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "authorization": "Bearer test-ingest-token"
      },
      body: "{"
    }),
    env
  );
  assert.equal(response.status, 400);
});

test("disallowed browser origin is rejected", async () => {
  const response = await worker.fetch(
    new Request("https://evolution.example/health", {
      headers: { origin: "https://attacker.example" }
    }),
    env
  );
  assert.equal(response.status, 403);
});
