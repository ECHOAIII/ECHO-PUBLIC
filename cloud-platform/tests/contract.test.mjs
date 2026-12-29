import test from "node:test";
import assert from "node:assert/strict";
import worker from "../src/index.js";

const makeRequest = (path, options = {}) => new Request(`https://echo-cloud.example${path}`, options);

test("health endpoint reports only control-plane health", async () => {
  const response = await worker.fetch(makeRequest("/health"), {});
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(body.ok, true);
  assert.equal(body.scope, "control-plane-only");
});

test("status keeps inference and paid services disabled", async () => {
  const response = await worker.fetch(makeRequest("/v1/platform/status"), {});
  const body = await response.json();
  assert.equal(body.operatingPolicy, "free-only");
  assert.equal(body.paidServicesAllowed, false);
  assert.equal(body.inference.enabled, false);
  assert.equal(body.deployment.productionRouteAttached, false);
});

test("manifest includes voice as experimental, not deployed", async () => {
  const response = await worker.fetch(makeRequest("/v1/platform/manifest"), {});
  const body = await response.json();
  const voice = body.services.find(service => service.id === "voice");
  assert.equal(voice.status, "experimental");
  assert.match(voice.scope, /no cloud GPU host configured/);
});

test("rejects unapproved browser origins", async () => {
  const response = await worker.fetch(makeRequest("/health", {
    headers: { Origin: "https://attacker.example" }
  }), {});
  assert.equal(response.status, 403);
});

test("allows the ECHO Pages origin with explicit CORS", async () => {
  const response = await worker.fetch(makeRequest("/health", {
    headers: { Origin: "https://echoaiii.github.io" }
  }), {});
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("access-control-allow-origin"), "https://echoaiii.github.io");
});

test("rejects non-GET methods", async () => {
  const response = await worker.fetch(makeRequest("/health", { method: "POST" }), {});
  assert.equal(response.status, 405);
});

test("does not expose unknown routes", async () => {
  const response = await worker.fetch(makeRequest("/admin/secrets"), {});
  assert.equal(response.status, 404);
});
