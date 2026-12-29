import { PLATFORM_MANIFEST } from "./manifest.js";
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
      assistant: "existing-worker-not-migrated",
      modelRouter: "planned",
      quotaGuard: "not-implemented",
      memory: "existing-worker-not-migrated",
      conversations: "existing-worker-not-migrated",
      files: "existing-worker-not-migrated",
      voice: "experimental-no-host",
      backgroundJobs: "planned",
      observability: "partial"
    },
    deployment: {
      productionRouteAttached: false,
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
    if (url.pathname === "/health") {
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
    } else if (url.pathname === "/v1/platform/capabilities") {
      result = {
        implemented: ["health", "platform-status", "service-manifest", "origin-policy"],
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
