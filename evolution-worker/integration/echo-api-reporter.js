// Copy this helper into the server-side echo-api Worker.
// Keep EVOLUTION_REPORT_URL as a normal Worker variable and
// EVOLUTION_INGEST_SECRET as a Cloudflare secret. Never expose either in the browser.

async function reportToEchoEvolution(env, input) {
  if (!env.EVOLUTION_REPORT_URL || !env.EVOLUTION_INGEST_SECRET) return;

  const allowedComponents = new Set([
    "frontend", "api", "auth", "chat", "images",
    "attachments", "conversations", "unknown"
  ]);
  const allowedCodes = new Set([
    "HTTP_400", "HTTP_401", "HTTP_403", "HTTP_404", "HTTP_413",
    "HTTP_429", "HTTP_500", "HTTP_502", "HTTP_503", "HTTP_504",
    "NETWORK_ERROR", "TIMEOUT", "JAVASCRIPT_ERROR", "UNKNOWN"
  ]);
  const clean = (value, max) => typeof value === "string"
    ? value.replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim().slice(0, max)
    : "";

  // Construct a new object from an allowlist. Never spread input.
  const report = {
    component: allowedComponents.has(input?.component) ? input.component : "unknown",
    errorCode: allowedCodes.has(input?.errorCode) ? input.errorCode : "UNKNOWN",
    status: Number.isInteger(input?.status) && input.status >= 0 && input.status <= 599
      ? input.status : null,
    route: clean(input?.route, 100),
    appVersion: clean(input?.appVersion, 40),
    requestId: clean(input?.requestId, 80),
    occurredAt: new Date().toISOString()
  };

  const rawBody = JSON.stringify(report);
  const timestamp = String(Math.floor(Date.now() / 1000));
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(env.EVOLUTION_INGEST_SECRET),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const signatureBytes = new Uint8Array(await crypto.subtle.sign(
    "HMAC",
    key,
    new TextEncoder().encode(timestamp + "." + rawBody)
  ));
  const signature = Array.from(signatureBytes, b => b.toString(16).padStart(2, "0")).join("");

  try {
    await fetch(env.EVOLUTION_REPORT_URL, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-echo-timestamp": timestamp,
        "x-echo-signature": signature
      },
      body: rawBody,
      signal: AbortSignal.timeout(2500)
    });
  } catch {
    // Reporting is best-effort and must never break the user's primary request.
  }
}

/**
 * Call this only from trusted server-side echo-api code after an explicit
 * maintenance decision. Never expose this helper or its secret to browsers.
 * Configure EVOLUTION_DEPENDENCY_URL as the Evolution Worker /dependencies URL.
 */
async function requestDependencyProposalToEchoEvolution(env, need) {
  if (!env.EVOLUTION_DEPENDENCY_URL || !env.EVOLUTION_INGEST_SECRET) {
    return { accepted: false, error: "Dependency proposal integration is not configured." };
  }
  if (typeof need !== "string") {
    return { accepted: false, error: "A technical need is required." };
  }
  const safeNeed = need.replace(/[\u0000-\u001f\u007f]/g, " ")
    .replace(/\s+/g, " ").trim().slice(0, 500);
  if (!safeNeed) return { accepted: false, error: "A technical need is required." };

  const rawBody = JSON.stringify({ need: safeNeed });
  const timestamp = String(Math.floor(Date.now() / 1000));
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(env.EVOLUTION_INGEST_SECRET),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const signatureBytes = new Uint8Array(await crypto.subtle.sign(
    "HMAC",
    key,
    new TextEncoder().encode(timestamp + "." + rawBody)
  ));
  const signature = Array.from(signatureBytes, b => b.toString(16).padStart(2, "0")).join("");

  try {
    const response = await fetch(env.EVOLUTION_DEPENDENCY_URL, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-echo-timestamp": timestamp,
        "x-echo-signature": signature
      },
      body: rawBody,
      signal: AbortSignal.timeout(15000)
    });
    const data = await response.json().catch(() => ({}));
    return response.ok
      ? data
      : { accepted: false, error: "Evolution rejected the dependency request." };
  } catch {
    return { accepted: false, error: "Evolution dependency request failed." };
  }
}
