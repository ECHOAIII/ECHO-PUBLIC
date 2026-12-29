import { PLATFORM_MANIFEST } from "./manifest.js";
import { createModelRoutePlan } from "./model-router.js";
import { FREE_ONLY_POLICY, getRuntimeGates } from "./policy.js";

const DEFAULT_ORIGINS = new Set([
  "https://echoaiii.github.io",
  "http://localhost:8080",
  "http://127.0.0.1:8080"
]);

function parseOrigins(env) {
  if (typeof env?.ECHO_ALLOWED_ORIGINS !== "string" || !env.ECHO_ALLOWED_ORIGINS.trim()) {
    return DEFAULT_ORIGINS;
  }
  const result = new Set();
  for (const item of env.ECHO_ALLOWED_ORIGINS.split(",")) {
    const value = item.trim();
    if (!value || value === "*") throw new Error("Invalid origin allowlist");
    const parsed = new URL(value);
    const local = parsed.hostname === "localhost" || parsed.hostname === "127.0.0.1";
    if (parsed.origin !== value || (!local && parsed.protocol !== "https:")) {
      throw new Error("Invalid origin allowlist");
    }
    result.add(value);
  }
  if (!result.size) throw new Error("Empty origin allowlist");
  return result;
}

function resolveOrigin(request, env) {
  const origin = request.headers.get("Origin");
  if (!origin) return { origin: null, denied: false };
  let origins;
  try {
    origins = parseOrigins(env);
  } catch {
    return { origin: null, denied: true };
  }
  return origins.has(origin)
    ? { origin, denied: false }
    : { origin: null, denied: true };
}

function response(data, status = 200, origin = null) {
  const headers = new Headers({
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store, max-age=0",
    "x-content-type-options": "nosniff",
    "referrer-policy": "no-referrer",
    "x-frame-options": "DENY",
    "x-robots-tag": "noindex, nofollow",
    "content-security-policy": "default-src 'none'; frame-ancestors 'none'",
    "permissions-policy": "camera=(), microphone=(), geolocation=()",
    "vary": "Origin"
  });
  if (origin) {
    headers.set("access-control-allow-origin", origin);
    headers.set("access-control-allow-methods", "GET, OPTIONS");
    headers.set("access-control-allow-headers", "content-type");
    headers.set("access-control-max-age", "600");
  }
  return new Response(data === null ? null : JSON.stringify(data), { status, headers });
}

async function inspectAssistantIntegration(env) {
  const binding = env?.ECHO_API;
  if (!binding || typeof binding.fetch !== "function") {
    return {
      integration: "echo-api-service-binding",
      configured: false,
      reachable: false,
      status: "service_binding_missing"
    };
  }

  try {
    // The control plane sends a fresh, header-minimal health request. It never
    // forwards browser cookies, session tokens, prompts, or user data.
    const upstream = await binding.fetch(new Request("https://echo-api/health", {
      method: "GET",
      headers: { Accept: "application/json" },
      signal: AbortSignal.timeout(4000)
    }));
    if (!upstream.ok) {
      return {
        integration: "echo-api-service-binding",
        configured: true,
        reachable: false,
        status: "upstream_http_" + upstream.status
      };
    }

    const health = await upstream.json();
    if (health?.service !== "ECHO" || health?.status !== "online") {
      return {
        integration: "echo-api-service-binding",
        configured: true,
        reachable: false,
        status: "unexpected_upstream_health"
      };
    }

    return {
      integration: "echo-api-service-binding",
      configured: true,
      reachable: true,
      status: "online",
      version: typeof health.version === "string" ? health.version.slice(0, 32) : null,
      capabilities: {
        imageAnalysisConfigured: health.imageAnalysis === true,
        webSearchAdvertised: health.webSearch === true,
        memoryConfigured: health.memory === true,
        conversationsConfigured: health.conversations === true,
        cloudTtsConfigured: health.cloudTtsConfigured === true,
        evolutionReachable: health.evolutionConnection === true
      },
      observedAt: new Date().toISOString()
    };
  } catch {
    return {
      integration: "echo-api-service-binding",
      configured: true,
      reachable: false,
      status: "upstream_unavailable"
    };
  }
}

function statusPayload(env) {
  const gates = getRuntimeGates(env);
  return {
    platform: "ECHO Cloud",
    version: PLATFORM_MANIFEST.version,
    controlPlane: "ready",
    operatingPolicy: FREE_ONLY_POLICY.id,
    policy: FREE_ONLY_POLICY,
    gates,
    services: {
      controlPlane: "ready",
      assistant: typeof env?.ECHO_API?.fetch === "function" ? "service-binding-configured" : "service-binding-missing",
      modelRouter: "plan-only",
      quotaGuard: "provider-enforced-no-internal-meter",
      memory: "existing-worker-not-migrated",
      conversations: "existing-worker-not-migrated",
      files: "existing-worker-not-migrated",
      voice: "experimental-no-host",
      backgroundJobs: "planned",
      observability: "partial"
    },
    deployment: {
      productionRouteAttached: false,
      assistantServiceBinding: typeof env?.ECHO_API?.fetch === "function",
      databaseBindings: false,
      secretBindings: false,
      gpuHostConfigured: false
    }
  };
}

export default {
  async fetch(request, env = {}) {
    const { origin, denied } = resolveOrigin(request, env);
    if (denied) return response({ error: "origin_not_allowed" }, 403);

    if (request.method === "OPTIONS") {
      if (!origin) return response({ error: "origin_required" }, 400);
      return response(null, 204, origin);
    }

    if (request.method !== "GET" && request.method !== "HEAD") {
      return response({ error: "method_not_allowed" }, 405, origin);
    }

    const url = new URL(request.url);
    let result;
    if (url.pathname === "/v1/platform/brain/route") {
      const task = url.searchParams.get("task") || "general";
      const voiceValue = url.searchParams.get("voice");
      const imageValue = url.searchParams.get("image");
      const parseFlag = value => value === null ? false : value === "true" ? true : value === "false" ? false : null;
      const voice = parseFlag(voiceValue);
      const image = parseFlag(imageValue);
      if (voice === null || image === null) {
        result = { error: "invalid_route_flags" };
        const invalid = response(result, 400, origin);
        return request.method === "HEAD" ? new Response(null, { status: 400, headers: invalid.headers }) : invalid;
      }
      const plan = createModelRoutePlan({ task, voice, image });
      if (!plan.ok) {
        const invalid = response({ error: plan.error }, 400, origin);
        return request.method === "HEAD" ? new Response(null, { status: 400, headers: invalid.headers }) : invalid;
      }
      result = plan;
    } else if (url.pathname === "/health") {
      result = {
        ok: true,
        service: "echo-cloud-control-plane",
        version: PLATFORM_MANIFEST.version,
        scope: "control-plane-only"
      };
    } else if (url.pathname === "/v1/platform/status") {
      result = statusPayload(env);
    } else if (url.pathname === "/v1/platform/manifest") {
      result = PLATFORM_MANIFEST;
    } else if (url.pathname === "/v1/platform/integrations/assistant") {
      const integration = await inspectAssistantIntegration(env);
      const integrationResponse = response(integration, integration.reachable ? 200 : 503, origin);
      return request.method === "HEAD"
        ? new Response(null, { status: integrationResponse.status, headers: integrationResponse.headers })
        : integrationResponse;
    } else if (url.pathname === "/v1/platform/capabilities") {
      result = {
        implemented: ["health", "platform-status", "service-manifest", "origin-policy", "assistant-health-bridge", "model-route-planning"],
        disabled: ["chat-inference", "model-routing", "voice-inference", "file-processing", "background-jobs"],
        disabledReason: "These capabilities require authenticated service contracts and verified free-tier quota enforcement."
      };
    } else {
      result = { error: "not_found" };
      const notFound = response(result, 404, origin);
      return request.method === "HEAD"
        ? new Response(null, { status: 404, headers: notFound.headers })
        : notFound;
    }

    const ok = response(result, 200, origin);
    return request.method === "HEAD"
      ? new Response(null, { status: 200, headers: ok.headers })
      : ok;
  }
};
