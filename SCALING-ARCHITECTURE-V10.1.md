# ECHO v10.2 — Scalability foundation

## Status

This release is a first latency and database-write optimization. It is **not** a certification that the current deployment can serve millions of concurrent users.

Worker source: `worker-v10.2.js`

## Changes implemented without touching D1 schema

1. Authentication reads the session/device state without updating `devices.last_seen_at` on every request. The activity timestamp is refreshed by the explicit `GET /auth/me` route instead. This removes a write from the hot path for chat, voice, and conversation requests.
2. Memory loading, image analysis, and opt-in web search now run concurrently because they are independent context tasks.
3. Memory extraction/saving runs as a non-critical background task using `ctx.waitUntil()`; the user receives the answer without waiting for a second Gemini call. If a local runtime has no `waitUntil`, the code falls back to awaiting the task.
4. Existing authentication, Turnstile, conversation persistence, memory-consent checks, provider routing, and D1 schema are preserved.
5. No SQL migration, CREATE, ALTER, DROP, or automatic database mutation was introduced.

6. Repeated chat/voice requests no longer rewrite `visitors.memory_consent` when the stored value already matches the request. This is a write-amplification reduction only; it does not remove the D1 dependency or make D1 horizontally scalable.

## What this release does not solve

- The main chat model still depends on the configured Cloudflare Workers AI model.
- Conversation history, session validation, and message persistence still use the existing D1 database.
- Chat messages are persisted synchronously to preserve the current read-after-write behavior.
- There is no configured global rate limiter, distributed queue, shard router, or load-test evidence yet.
- The voice provider quotas and concurrency limits remain external dependencies.

## Target architecture for 50-50-million-user growth

The explicit target is 50,000,000 users simultaneously connected and actively submitting turns. The capacity model and synchronized-burst test plan are documented in [MILLION-CONCURRENT-ARCHITECTURE.md](./MILLION-CONCURRENT-ARCHITECTURE.md). This target is not achieved by v10.2.

### Edge/API layer
- Keep Workers as the globally distributed stateless API entry point.
- Add request IDs, structured latency/error metrics, abuse protection, per-account quotas, and provider-aware circuit breakers.
- Apply bounded concurrency per provider; do not retry overloaded providers aggressively.

### Identity and hot reads
- Add a KV namespace only for cacheable, non-authoritative lookups and short-lived routing/configuration data.
- Keep revocation and security-sensitive session decisions authoritative. A stale cache must never let a revoked session remain usable.
- Use Durable Objects or a dedicated rate-limit service for distributed per-account/per-IP coordination only after its object keying and capacity are load-tested.

### Durable asynchronous work
- Add Cloudflare Queues for non-interactive work such as memory extraction, analytics, notifications, indexing, and batched persistence.
- Queue consumers must be idempotent and tolerate at-least-once delivery.
- Keep user-visible chat response generation out of the queue unless the UI is explicitly designed for asynchronous jobs.

### Data architecture
- Keep D1 for relational account/profile data and workloads that fit its documented limits.
- Before high-scale message growth, design tenant/user sharding or a dedicated horizontally scalable message store. Do not simply point every user at one D1 database.
- Move binary uploads to R2 with signed/authorized access; do not store large blobs in D1.
- Preserve existing data. Any migration must be planned, backed up, reversible, and explicitly approved by the user. No automatic D1 schema changes.

### AI and voice capacity
- Route by model capability, provider health, latency, and remaining quota.
- Add circuit breakers and bounded fallback chains; never fan out every request to all providers.
- Keep separate budgets for text inference, STT, TTS, image analysis, and web search.
- Provide a fast text-first response path; optional search/image/voice work should not block unrelated requests.

## Cloudflare platform facts to respect

- Workers scale across Cloudflare's network, but account plan quotas and upstream provider limits still apply.
- D1 is a relational serverless database; query shape, indexes, write latency, and database size matter. Each Worker invocation can open up to six D1 connections.
- Cloudflare recommends Queues for offloading work and batching writes, KV for high-volume repeated reads, R2 for blobs, and Durable Objects for strongly consistent coordination.
- A single Durable Object is single-threaded; shard coordination by account/resource and load-test hot keys rather than using one global object.

Official references:
- https://developers.cloudflare.com/workers/platform/limits/
- https://developers.cloudflare.com/d1/platform/limits/
- https://developers.cloudflare.com/workers/platform/storage-options/
- https://developers.cloudflare.com/durable-objects/platform/limits/

## Load-test gates before claiming 50-million-user readiness

Run staged tests against a production-like environment:
1. 100 concurrent active sessions.
2. 1,000 concurrent active sessions.
3. 10,000 concurrent active sessions.
4. Increase only after reviewing p50/p95/p99 latency, error rate, D1 query/write latency, queue lag, provider 429/5xx rates, and cost per 1,000 successful turns.
5. Test failure scenarios: D1 throttling, AI provider outage, voice-provider quota exhaustion, queue backlog, and region/network interruptions.

Acceptance targets (to be validated, not promised):
- p95 first text token/response start under 3 seconds for normal text turns.
- p95 voice response start under 5 seconds when a healthy voice provider is available.
- No accepted interactive request waits more than five minutes; overload should fail fast with a retryable response rather than remain stuck.
- Error budgets and cost ceilings must be defined before opening access to large traffic.

## Deployment

This Worker is a GitHub reference file only. To run it:
1. Open the existing `echo-api` Worker in Cloudflare Dashboard.
2. Replace its code with the full contents of `worker-v10.2.js`.
3. Save and Deploy.
4. Test sign-in, chat, conversation history, voice, consented memory saving, and revocation.
5. Review Worker analytics and D1 metrics before increasing traffic.

No Cloudflare deployment or real load test has been performed by this repository update.
