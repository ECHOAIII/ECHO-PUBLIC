/**
 * Best-effort per-isolate repair loop guard.
 * Prevents concurrent/repeated automatic attempts for the same incident key.
 * State is intentionally in-memory: it never writes to D1 or stores user data.
 * Cloudflare isolate restarts clear this guard; durable cross-isolate throttling
 * requires an explicitly provisioned KV/Durable Object binding.
 */
const COOLDOWN_MS = 15 * 60 * 1000;
const MAX_ENTRIES = 1000;
const attempts = new Map();

function validKey(key) {
  return typeof key === "string" && /^inc_[a-f0-9]{20}$/.test(key);
}

function prune(now) {
  for (const [key, value] of attempts) {
    if (value.until <= now) {
      if (Array.isArray(value.fingerprints) && value.fingerprints.length) {
        attempts.set(key, {
          state: "ready",
          outcome: value.outcome || null,
          fingerprints: value.fingerprints.slice(-10),
          until: 0
        });
      } else {
        attempts.delete(key);
      }
    }
  }
  while (attempts.size >= MAX_ENTRIES) {
    const oldest = attempts.keys().next().value;
    if (!oldest) break;
    attempts.delete(oldest);
  }
}

export function claimRepairAttempt(incidentKey, now = Date.now()) {
  if (!validKey(incidentKey)) return { allowed: false, reason: "invalid_incident_key" };
  prune(now);
  const current = attempts.get(incidentKey);
  if (current && current.until > now) {
    return {
      allowed: false,
      reason: current.state === "running" ? "attempt_in_progress" : "cooldown",
      retryAfterMs: current.until - now,
      previousOutcome: current.outcome || null
    };
  }
  attempts.set(incidentKey, {
    state: "running",
    outcome: null,
    fingerprints: current?.fingerprints || [],
    until: now + COOLDOWN_MS
  });
  return { allowed: true, retryAfterMs: COOLDOWN_MS };
}

export function finishRepairAttempt(incidentKey, outcome, now = Date.now(), fingerprint = null) {
  if (!validKey(incidentKey) ||
      !["accepted", "rejected", "failed"].includes(outcome)) return false;
  const current = attempts.get(incidentKey);
  if (!current) return false;
  const fingerprints = new Set(current.fingerprints || []);
  if (typeof fingerprint === "string" && /^[a-f0-9]{64}$/.test(fingerprint)) {
    fingerprints.add(fingerprint);
  }
  attempts.set(incidentKey, {
    state: "cooldown",
    outcome,
    fingerprints: [...fingerprints].slice(-10),
    until: now + COOLDOWN_MS
  });
  return true;
}

export function previousRepairFingerprints(incidentKey) {
  if (!validKey(incidentKey)) return [];
  return [...(attempts.get(incidentKey)?.fingerprints || [])];
}

export function repairGuardSnapshot() {
  return { trackedIncidents: attempts.size, cooldownMs: COOLDOWN_MS, scope: "per-isolate-best-effort" };
}
