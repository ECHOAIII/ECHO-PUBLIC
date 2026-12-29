import { PLATFORM_MANIFEST } from "./manifest.js";

const DEFAULT_ORIGINS = new Set([
  "https://echoaiii.github.io",
  "http://localhost:8080",
  "http://127.0.0.1:8080"
]);

function allowedOrigins(env) {
  const configured = typeof env?.ECHO_ALLOWED_ORIGINS === "string"
    ? env.ECHO_ALLOWED_ORIGINS.split(",").map(value => value.trim()).filter(Boolean)
    : [];
  return configured.length ? new Set(configured) : DEFAULT_ORIGINS;
}

function json(data, status = 200, origin = null) {
  const headers = new Headers({
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store",
    "x-content-type-options": "nosniff",
    "referrer-policy": "no-referrer",
    "x-frame-options": "DENY",
    "content-security-policy": "default-src 'none'; frame-ancestors 'none'",
    "vary": "Origin"
  });
  if (origin) {
    headers.set("access-control-allow-origin", origin);
    headers.set("access-control-allow-methods", "GET, OPTIONS");
    headers.set("access-control-allow-headers", "content-type");
    headers.set("access-control-max-age", "600");
  }
  return new Response(JSON.stringify(data), { status, headers });
}

function resolveOrigin(request, env) {
  const origin = request.headers.get("Origin");
  if (!origin) return { origin: null, denied: false };
  return allowedOrigins(env).has(origin)
    ? { origin, denied: false }
    : { origin: null, denied: true };
}

export default {
  async fetch(request, env) {
    const { origin, denied } = resolveOrigin(request, env);
    if (denied) return json({ error: "origin_not_allowed" }, 403);

    if (request.method === "OPTIONS") {
      if (!origin) return json({ error: "origin_required" }, 400);
      return new Response(null, {
        status: 204,
        headers: {
          "access-control-allow-origin": origin,
          "access-control-allow-methods": "GET, OPTIONS",
          "access-control-allow-headers": "content-type",
          "access-control-max-age": "600",
          "vary": "Origin"
        }
      });
    }

    if (request.method !== "GET") {
      return json({ error: "method_not_allowed" }, 405, origin);
    }

    const url = new URL(request.url);
    if (url.pathname === "/health") {
      return json({
        ok: true,
        service: "echo-cloud-control-plane",
        version: "0.1.0",
        scope: "control-plane-only"
      }, 200, origin);
    }

    if (url.pathname === "/v1/platform/status") {
      return json({
        platform: "ECHO Cloud",
        controlPlane: "ready",
        operatingPolicy: "free-only",
        productionDataAccess: false,
        paidServicesAllowed: false,
        inference: {
          enabled: false,
          reason: "A verified free-tier quota guard and provider integration are not implemented yet."
        },
        deployment: {
          productionRouteAttached: false,
          databaseBindings: false,
          secretBindings: false,
          gpuHostConfigured: false
        }
      }, 200, origin);
    }

    if (url.pathname === "/v1/platform/manifest") {
      return json(PLATFORM_MANIFEST, 200, origin);
    }

    return json({ error: "not_found" }, 404, origin);
  }
};
