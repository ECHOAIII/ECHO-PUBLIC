const MAX_LEASE_MS = 10 * 60 * 1000;
const MIN_LEASE_MS = 1000;
const METRIC_RETENTION_MS = 30 * 24 * 60 * 60 * 1000;
const MAX_METRIC_BUCKETS = 1000;
const METRIC_EVENTS = new Set(["generation_completed", "generation_failed", "stream_completed", "stream_failed"]);
const LATENCY_BUCKETS_MS = [250, 500, 1000, 2000, 4000, 8000, 15000, 30000, 60000, 120000];

function validMetric(input, now = Date.now()) {
  if (!input || typeof input !== "object" || Array.isArray(input)) return null;
  const allowedKeys = new Set(["eventId", "buildCommit", "version", "event", "timestamp", "durationMs", "totalMs", "firstTokenEndToEndMs"]);
  if (Object.keys(input).some(key => !allowedKeys.has(key))) return null;
  if (typeof input.eventId !== "string" || !/^[a-f0-9]{32}$/.test(input.eventId)) return null;
  if (typeof input.buildCommit !== "string" || !/^[a-f0-9]{40}$/.test(input.buildCommit)) return null;
  if (typeof input.version !== "string" || !/^[0-9A-Za-z._-]{1,40}$/.test(input.version)) return null;
  if (!METRIC_EVENTS.has(input.event)) return null;
  if (!Number.isSafeInteger(input.timestamp) || input.timestamp < now - METRIC_RETENTION_MS || input.timestamp > now + 5 * 60 * 1000) return null;
  const number = value => Number.isFinite(value) && value >= 0 && value <= 300000 ? value : null;
  const durationMs = number(input.durationMs);
  const totalMs = number(input.totalMs);
  const firstTokenEndToEndMs = number(input.firstTokenEndToEndMs);
  if (input.durationMs !== undefined && durationMs === null) return null;
  if (input.totalMs !== undefined && totalMs === null) return null;
  if (input.firstTokenEndToEndMs !== undefined && firstTokenEndToEndMs === null) return null;
  if (durationMs === null && totalMs === null) return null;
  return { eventId: input.eventId, buildCommit: input.buildCommit, version: input.version,
    event: input.event, timestamp: input.timestamp, durationMs, totalMs, firstTokenEndToEndMs };
}

function addHistogram(histogram, value) {
  if (!Number.isFinite(value) || value < 0) return;
  const index = LATENCY_BUCKETS_MS.findIndex(boundary => value <= boundary);
  histogram[index < 0 ? LATENCY_BUCKETS_MS.length : index] += 1;
}

function estimateP95(histogram, count) {
  if (!count) return null;
  const target = Math.ceil(count * 0.95);
  let cumulative = 0;
  for (let index = 0; index < histogram.length; index++) {
    cumulative += histogram[index];
    if (cumulative >= target) return index < LATENCY_BUCKETS_MS.length ? LATENCY_BUCKETS_MS[index] : ">120000";
  }
  return null;
}

function summarizeBucket(bucket) {
  return {
    buildCommit: bucket.buildCommit,
    version: bucket.version,
    hour: bucket.hour,
    attempts: bucket.attempts,
    successes: bucket.successes,
    failures: bucket.failures,
    failureRate: bucket.attempts ? Number((bucket.failures / bucket.attempts).toFixed(4)) : 0,
    latencySamples: bucket.latencySamples,
    latencyP95Ms: estimateP95(bucket.latencyHistogram, bucket.latencySamples),
    firstTokenSamples: bucket.firstTokenSamples,
    firstTokenP95Ms: estimateP95(bucket.firstTokenHistogram, bucket.firstTokenSamples)
  };
}

export class RepairLeaseCoordinator {
  constructor(ctx) {
    this.ctx = ctx;
  }

  async fetch(request) {
    const url = new URL(request.url);
    if (request.method !== "POST" || !["/acquire", "/release", "/metrics/record", "/metrics/snapshot", "/canary/observe", "/canary/claim", "/canary/heartbeat", "/canary/heartbeat/snapshot"].includes(url.pathname)) {
      return new Response("Not found", { status: 404 });
    }
    let body;
    try { body = await request.json(); }
    catch { return Response.json({ error: "invalid_json" }, { status: 400 }); }

    if (url.pathname === "/canary/heartbeat") {
      const allowedStatuses = new Set(["completed", "skipped", "failed"]);
      const allowedStages = new Set(["startup", "primary_health", "github_release_alignment",
        "load_operational_metrics", "record_canary_assessment", "rollback_preflight", "rollback_dispatch"]);
      const allowedReasons = new Set(["preconditions_not_met", "github_token_missing",
        "repair_leases_binding_missing", "health_unavailable", "health_timeout",
        "health_network_error", "health_invalid_json", "health_identity_mismatch",
        "health_commit_missing", "release_not_identified", "branch_not_aligned",
        "baseline_unavailable", "insufficient_release_window", "insufficient_samples",
        "healthy", "inconclusive", "regression_suspected", "monitor_error"]);
      const validReason = value => allowedReasons.has(value) ||
        (typeof value === "string" && /^health_http_[1-5]\\d{2}$/.test(value));
      const validSha = value => value === undefined || (typeof value === "string" && /^[a-f0-9]{40}$/.test(value));
      if (!body || typeof body !== "object" || Array.isArray(body) ||
          Object.keys(body).some(key => !["status", "stage", "reason", "timestamp", "activeCommit",
            "baselineCommit", "baselineAttempts", "candidateAttempts"].includes(key)) ||
          !allowedStatuses.has(body.status) || !allowedStages.has(body.stage) ||
          !validReason(body.reason) || !Number.isSafeInteger(body.timestamp) ||
          body.timestamp > Date.now() + 5 * 60 * 1000 || body.timestamp < Date.now() - 10 * 60 * 1000 ||
          !validSha(body.activeCommit) || !validSha(body.baselineCommit) ||
          (body.baselineAttempts !== undefined && (!Number.isSafeInteger(body.baselineAttempts) || body.baselineAttempts < 0)) ||
          (body.candidateAttempts !== undefined && (!Number.isSafeInteger(body.candidateAttempts) || body.candidateAttempts < 0))) {
        return Response.json({ error: "invalid_canary_heartbeat" }, { status: 400 });
      }
      const key = "canary:heartbeat:" + String(body.timestamp).padStart(16, "0");
      await this.ctx.storage.put(key, body, { expirationTtl: 30 * 24 * 60 * 60 });
      const entries = await this.ctx.storage.list({ prefix: "canary:heartbeat:" });
      if (entries.size > 96) {
        const oldest = [...entries.keys()].sort().slice(0, entries.size - 96);
        for (const oldKey of oldest) await this.ctx.storage.delete(oldKey);
      }
      return Response.json({ accepted: true }, { headers: { "cache-control": "no-store" } });
    }

    if (url.pathname === "/canary/heartbeat/snapshot") {
      if (Object.keys(body || {}).length !== 0) {
        return Response.json({ error: "snapshot_requires_empty_object" }, { status: 400 });
      }
      const entries = await this.ctx.storage.list({ prefix: "canary:heartbeat:" });
      const heartbeats = [...entries.values()].sort((a, b) => a.timestamp - b.timestamp).slice(-96);
      return Response.json({ heartbeats, retentionDays: 30 }, { headers: { "cache-control": "no-store" } });
    }

    if (url.pathname === "/metrics/record") {
      const metric = validMetric(body);
      if (!metric) return Response.json({ error: "invalid_metric" }, { status: 400 });
      const dedupeKey = "metric-event:" + metric.eventId;
      const result = await this.ctx.storage.transaction(async storage => {
        if (await storage.get(dedupeKey)) return { accepted: true, duplicate: true };
        const hour = Math.floor(metric.timestamp / 3600000);
        const key = "metric:" + metric.buildCommit + ":" + hour;
        const bucket = await storage.get(key) || {
          buildCommit: metric.buildCommit,
          version: metric.version,
          hour,
          attempts: 0,
          successes: 0,
          failures: 0,
          latencySamples: 0,
          latencyHistogram: Array(LATENCY_BUCKETS_MS.length + 1).fill(0),
          firstTokenSamples: 0,
          firstTokenHistogram: Array(LATENCY_BUCKETS_MS.length + 1).fill(0)
        };
        if (bucket.version !== metric.version) return { accepted: false, error: "commit_version_conflict" };
        bucket.attempts += 1;
        const succeeded = metric.event === "generation_completed" || metric.event === "stream_completed";
        if (succeeded) bucket.successes += 1;
        else bucket.failures += 1;
        const latency = metric.totalMs ?? metric.durationMs;
        if (latency !== null) {
          bucket.latencySamples += 1;
          addHistogram(bucket.latencyHistogram, latency);
        }
        if (metric.firstTokenEndToEndMs !== null) {
          bucket.firstTokenSamples += 1;
          addHistogram(bucket.firstTokenHistogram, metric.firstTokenEndToEndMs);
        }
        await storage.put(key, bucket);
        await storage.put(dedupeKey, true, { expirationTtl: Math.ceil(METRIC_RETENTION_MS / 1000) });
        return { accepted: true, duplicate: false, summary: summarizeBucket(bucket) };
      });
      return Response.json(result, { headers: { "cache-control": "no-store" } });
    }

    if (url.pathname === "/canary/observe") {
      const commitSha = body?.commitSha;
      const fingerprint = body?.fingerprint;
      const observedAt = body?.observedAt;
      if (Object.keys(body || {}).some(key => !["commitSha", "fingerprint", "observedAt", "regression"].includes(key)) ||
          typeof commitSha !== "string" || !/^[a-f0-9]{40}$/.test(commitSha) ||
          !Number.isSafeInteger(observedAt) || observedAt > Date.now() + 5 * 60 * 1000 ||
          observedAt < Date.now() - 45 * 60 * 1000 ||
          typeof body.regression !== "boolean" ||
          (body.regression && (typeof fingerprint !== "string" || !/^[a-z0-9_:-]{1,100}$/.test(fingerprint)))) {
        return Response.json({ error: "invalid_canary_observation" }, { status: 400 });
      }
      const key = "canary:observation:" + commitSha;
      const observation = await this.ctx.storage.transaction(async storage => {
        if (!body.regression) {
          await storage.delete(key);
          return { count: 0, confirmed: false, fingerprint: null };
        }
        const previous = await storage.get(key);
        const consecutive = previous && previous.fingerprint === fingerprint &&
          observedAt - previous.observedAt >= 10 * 60 * 1000 &&
          observedAt - previous.observedAt <= 45 * 60 * 1000;
        const count = consecutive ? Math.min(2, (previous.count || 1) + 1) : 1;
        const next = { fingerprint, observedAt, count };
        await storage.put(key, next, { expirationTtl: 24 * 60 * 60 });
        return { count, confirmed: count >= 2, fingerprint };
      });
      return Response.json(observation, { headers: { "cache-control": "no-store" } });
    }

    if (url.pathname === "/canary/claim") {
      const commitSha = body?.commitSha;
      const release = body?.release === true;
      if (Object.keys(body || {}).some(key => !["commitSha", "release"].includes(key)) ||
          typeof commitSha !== "string" || !/^[a-f0-9]{40}$/.test(commitSha)) {
        return Response.json({ error: "invalid_canary_claim" }, { status: 400 });
      }
      const key = "canary:rollback-dispatched:" + commitSha;
      const result = await this.ctx.storage.transaction(async storage => {
        if (release) {
          await storage.delete(key);
          return { claimed: false, released: true };
        }
        if (await storage.get(key)) return { claimed: false, alreadyClaimed: true };
        await storage.put(key, { claimedAt: Date.now() }, { expirationTtl: 2 * 60 * 60 });
        return { claimed: true, alreadyClaimed: false };
      });
      return Response.json(result, { headers: { "cache-control": "no-store" } });
    }

    if (url.pathname === "/metrics/snapshot") {
      const now = Date.now();
      const entries = await this.ctx.storage.list({ prefix: "metric:" });
      const buckets = [];
      for (const [key, bucket] of entries) {
        if (!bucket || !Number.isSafeInteger(bucket.hour) || bucket.hour * 3600000 < now - METRIC_RETENTION_MS) {
          await this.ctx.storage.delete(key);
          continue;
        }
        buckets.push({
          ...summarizeBucket(bucket),
          latencyHistogram: [...bucket.latencyHistogram],
          firstTokenHistogram: [...bucket.firstTokenHistogram]
        });
      }
      buckets.sort((a, b) => a.hour - b.hour || a.buildCommit.localeCompare(b.buildCommit));
      if (buckets.length > MAX_METRIC_BUCKETS) {
        const remove = buckets.length - MAX_METRIC_BUCKETS;
        for (const bucket of buckets.slice(0, remove)) {
          await this.ctx.storage.delete("metric:" + bucket.buildCommit + ":" + bucket.hour);
        }
        buckets.splice(0, remove);
      }
      return Response.json({ buckets, retentionDays: 30, databaseChangesAllowed: false }, {
        headers: { "cache-control": "no-store" }
      });
    }

    if (url.pathname === "/acquire") {
      const requested = Number(body?.leaseMs);
      const leaseMs = Number.isFinite(requested)
        ? Math.min(MAX_LEASE_MS, Math.max(MIN_LEASE_MS, Math.floor(requested)))
        : MAX_LEASE_MS;
      const result = await this.ctx.storage.transaction(async storage => {
        const current = await storage.get("activeLease");
        const now = Date.now();
        if (current && Number.isFinite(current.expiresAt) && current.expiresAt > now) {
          return { acquired: false, retryAfterMs: current.expiresAt - now };
        }
        const token = crypto.randomUUID();
        await storage.put("activeLease", { token, expiresAt: now + leaseMs });
        return { acquired: true, token, expiresAt: now + leaseMs };
      });
      return Response.json(result, { headers: { "cache-control": "no-store" } });
    }

    if (typeof body?.token !== "string" || body.token.length < 16 || body.token.length > 128) {
      return Response.json({ error: "invalid_lease_token" }, { status: 400 });
    }
    const released = await this.ctx.storage.transaction(async storage => {
      const current = await storage.get("activeLease");
      if (!current || current.token !== body.token) return false;
      await storage.delete("activeLease");
      return true;
    });
    return Response.json({ released }, { headers: { "cache-control": "no-store" } });
  }
}
