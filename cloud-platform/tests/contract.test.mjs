import test from "node:test";
import assert from "node:assert/strict";
import worker from "../src/index.js";
import { PLATFORM_MANIFEST } from "../src/manifest.js";
import { FREE_ONLY_POLICY, getRuntimeGates } from "../src/policy.js";

const makeRequest = (path, options = {}) => new Request(`https://echo-cloud.example${path}`, options);

test("health endpoint reports only control-plane health", async () => {
  const response = await worker.fetch(makeRequest("/health"), {});
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(body.ok, true);
  assert.equal(body.scope, "control-plane-only");
});

test("status is honest about every unimplemented service", async () => {
  const response = await worker.fetch(makeRequest("/v1/platform/status"), {});
  const body = await response.json();
  assert.equal(body.controlPlane, "ready");
  assert.equal(body.gates.inferenceEnabled, false);
  assert.equal(body.services.quotaGuard, "provider-enforced-no-internal-meter");
  assert.equal(body.services.voice, "experimental-no-host");
  assert.equal(body.deployment.productionRouteAttached, false);
  assert.equal(body.deployment.databaseBindings, false);
});

test("free plan declaration does not silently enable inference", () => {
  const gates = getRuntimeGates({ ECHO_CLOUDFLARE_PLAN: "FREE" });
  assert.equal(gates.freePlanDeclared, true);
  assert.equal(gates.inferenceEnabled, false);
  assert.equal(gates.paidServicesAllowed, false);
});

test("missing plan declaration fails closed", () => {
  const gates = getRuntimeGates({});
  assert.equal(gates.freePlanDeclared, false);
  assert.equal(gates.inferenceEnabled, false);
});

test("policy forbids paid fallbacks and automatic upgrades", () => {
  assert.equal(FREE_ONLY_POLICY.paidServicesAllowed, false);
  assert.equal(FREE_ONLY_POLICY.automaticPaidFallback, false);
  assert.equal(FREE_ONLY_POLICY.automaticPlanUpgrade, false);
  assert.equal(FREE_ONLY_POLICY.quotaExhaustion, "fail-closed");
});

test("manifest has unique service IDs", () => {
  const ids = PLATFORM_MANIFEST.services.map(service => service.id);
  assert.equal(new Set(ids).size, ids.length);
});

test("manifest includes voice as experimental, not deployed", async () => {
  const response = await worker.fetch(makeRequest("/v1/platform/manifest"), {});
  const body = await response.json();
  const voice = body.services.find(service => service.id === "voice");
  assert.equal(voice.status, "experimental");
  assert.match(voice.scope, /no free permanent GPU host configured/);
});

test("capabilities never advertise inference as implemented", async () => {
  const response = await worker.fetch(makeRequest("/v1/platform/capabilities"), {});
  const body = await response.json();
  assert.ok(body.implemented.includes("health"));
  assert.ok(body.disabled.includes("chat-inference"));
  assert.ok(body.disabled.includes("voice-inference"));
});

test("rejects unapproved browser origins", async () => {
  const response = await worker.fetch(makeRequest("/health", {
    headers: { Origin: "https://attacker.example" }
  }), {});
  assert.equal(response.status, 403);
});

test("allows ECHO Pages origin with explicit CORS", async () => {
  const response = await worker.fetch(makeRequest("/health", {
    headers: { Origin: "https://echoaiii.github.io" }
  }), {});
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("access-control-allow-origin"), "https://echoaiii.github.io");
});

test("rejects wildcard origin configuration", async () => {
  const response = await worker.fetch(makeRequest("/health", {
    headers: { Origin: "https://echoaiii.github.io" }
  }), { ECHO_ALLOWED_ORIGINS: "*" });
  assert.equal(response.status, 403);
});

test("rejects insecure non-local origin configuration", async () => {
  const response = await worker.fetch(makeRequest("/health", {
    headers: { Origin: "https://echoaiii.github.io" }
  }), { ECHO_ALLOWED_ORIGINS: "http://example.com" });
  assert.equal(response.status, 403);
});

test("supports preflight only for allowed origins", async () => {
  const response = await worker.fetch(makeRequest("/health", {
    method: "OPTIONS",
    headers: { Origin: "https://echoaiii.github.io" }
  }), {});
  assert.equal(response.status, 204);
  assert.equal(response.headers.get("access-control-allow-methods"), "GET, OPTIONS");
});

test("rejects writes because this control plane is read-only", async () => {
  const response = await worker.fetch(makeRequest("/health", { method: "POST" }), {});
  assert.equal(response.status, 405);
});

test("supports HEAD without leaking a response body", async () => {
  const response = await worker.fetch(makeRequest("/health", { method: "HEAD" }), {});
  assert.equal(response.status, 200);
  assert.equal(await response.text(), "");
});

test("does not expose unknown or privileged routes", async () => {
  const response = await worker.fetch(makeRequest("/admin/secrets"), {});
  assert.equal(response.status, 404);
});

test("applies no-store and browser hardening headers", async () => {
  const response = await worker.fetch(makeRequest("/health"), {});
  assert.match(response.headers.get("cache-control"), /no-store/);
  assert.equal(response.headers.get("x-content-type-options"), "nosniff");
  assert.equal(response.headers.get("x-frame-options"), "DENY");
  assert.equal(response.headers.get("referrer-policy"), "no-referrer");
});

test("assistant health bridge probes only the existing ECHO health endpoint", async () => {
  let calledUrl = "";
  let calledMethod = "";
  let forwardedCookie = null;
  const env = {
    ECHO_API: {
      fetch: async request => {
        calledUrl = request.url;
        calledMethod = request.method;
        forwardedCookie = request.headers.get("cookie");
        return Response.json({
          service: "ECHO",
          status: "online",
          version: "12.9",
          imageAnalysis: true,
          webSearch: true,
          memory: true,
          conversations: true,
          cloudTtsConfigured: false,
          evolutionConnection: true,
          secretValue: "must-not-leak",
          modelRouter: { freeTierOnly: false }
        });
      }
    }
  };
  const response = await worker.fetch(makeRequest("/v1/platform/integrations/assistant"), env);
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(calledUrl, "https://echo-api/health");
  assert.equal(calledMethod, "GET");
  assert.equal(forwardedCookie, null);
  assert.equal(body.reachable, true);
  assert.equal(body.version, "12.9");
  assert.equal(body.capabilities.imageAnalysisConfigured, true);
  assert.equal(body.capabilities.cloudTtsConfigured, false);
  assert.equal(JSON.stringify(body).includes("must-not-leak"), false);
  assert.equal(JSON.stringify(body).includes("modelRouter"), false);
});

test("assistant health bridge fails closed when service binding is missing", async () => {
  const response = await worker.fetch(makeRequest("/v1/platform/integrations/assistant"), {});
  assert.equal(response.status, 503);
  const body = await response.json();
  assert.equal(body.reachable, false);
  assert.equal(body.status, "service_binding_missing");
});

test("assistant health bridge fails closed on an unhealthy upstream", async () => {
  const response = await worker.fetch(makeRequest("/v1/platform/integrations/assistant"), {
    ECHO_API: { fetch: async () => Response.json({ service: "ECHO", status: "offline" }) }
  });
  assert.equal(response.status, 503);
  const body = await response.json();
  assert.equal(body.status, "unexpected_upstream_health");
});


test("central brain returns a bounded free-only fast route without inference", async () => {
  const response = await worker.fetch(makeRequest("/v1/platform/brain/route?task=fast"), {});
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(body.planner, "echo-cloud-brain");
  assert.equal(body.policy, "free-only");
  assert.equal(body.route.primary, "@cf/zai-org/glm-4.7-flash");
  assert.equal(body.execution.planOnly, true);
  assert.equal(body.execution.inferenceEnabled, false);
  assert.equal(body.safeguards.paidModelsIncluded, false);
  assert.equal(body.safeguards.rawPromptForwarded, false);
  assert.ok(body.route.models.length <= 3);
});

test("central brain routes reasoning through the free-only catalog", async () => {
  const response = await worker.fetch(makeRequest("/v1/platform/brain/route?task=reasoning"), {});
  const body = await response.json();
  assert.equal(body.route.primary, "@cf/google/gemma-4-26b-a4b-it");
  assert.ok(body.route.models.includes("@cf/nvidia/nemotron-3-120b-a12b"));
  assert.ok(body.route.models.length <= 3);
});

test("voice and image flags override a generic task without receiving prompt content", async () => {
  const voice = await worker.fetch(makeRequest("/v1/platform/brain/route?task=general&voice=true"), {});
  const voiceBody = await voice.json();
  assert.equal(voiceBody.task, "voice");
  assert.equal(voiceBody.route.models.length, 1);

  const image = await worker.fetch(makeRequest("/v1/platform/brain/route?task=general&image=true"), {});
  const imageBody = await image.json();
  assert.equal(imageBody.task, "vision");
  assert.equal(imageBody.route.primary, "@cf/google/gemma-4-26b-a4b-it");
});

test("central brain rejects unknown task labels and malformed flags", async () => {
  const unknown = await worker.fetch(makeRequest("/v1/platform/brain/route?task=superuser"), {});
  assert.equal(unknown.status, 400);
  const malformed = await worker.fetch(makeRequest("/v1/platform/brain/route?task=fast&voice=yes"), {});
  assert.equal(malformed.status, 400);
});

test("central brain quota policy is honest about provider-side enforcement", async () => {
  const response = await worker.fetch(makeRequest("/v1/platform/brain/route?task=general"), {});
  const body = await response.json();
  assert.equal(body.quota.freeDailyNeurons, 10000);
  assert.equal(body.quota.preflightMetering, false);
  assert.equal(body.quota.enforcement, "provider-enforced");
  assert.equal(body.quota.onExhaustion, "stop-all-model-attempts");
  assert.equal(body.safeguards.automaticPaidFallback, false);
});
