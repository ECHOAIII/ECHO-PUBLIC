# ECHO 50-Million Concurrent-Active-User Architecture (Target M50)

## Explicit capacity target

The product target is **50,000,000 simultaneously connected users, all eligible to submit a message and receive a response at the same time**. This is not the same as 50 million registered accounts or 50 million mostly-idle connections.

This document is a target architecture and capacity plan, not a claim that the current deployment has achieved this capacity.

## Capacity model — the non-negotiable constraint

The platform must size every downstream dependency for the actual request rate and response-token rate.

Let:
- U = 50,000,000 simultaneously active users
- m = average messages sent per active user per minute
- L = average model response latency in seconds
- O = average generated output tokens per response

Then:
- Incoming messages/second = U × m / 60
- Average in-flight model requests (Little's Law) ≈ incoming messages/second × L
- Output token throughput = incoming messages/second × O

Examples:
- One message per user per minute = about 833,333 new turns/second.
- If each response takes 5 seconds, that is about 4,166,665 average in-flight turns even at that sustained rate.
- A synchronized 50-million-user burst is a separate, much harder requirement: the inference platform must admit and serve 50 million simultaneous turns or explicitly apply admission control. A queue cannot make this instant; it only delays work.

The AI inference layer, not the Worker edge, is likely to be the dominant capacity and cost constraint. Free-tier APIs are not a viable capacity guarantee for this target.

## Target topology

```text
50,000,000 concurrent clients
        |
        v
Cloudflare global edge / WAF / bot controls
        |
        v
Stateless API gateway Workers (multiple services)
        |
        +--> Authentication and session validation
        |       +--> hot, revocation-safe session strategy
        |
        +--> Chat streaming gateway
        |       +--> admission control / per-account quotas
        |       +--> regional AI capacity router
        |                +--> reserved primary inference pool
        |                +--> independent secondary inference pool
        |                +--> circuit breakers / quota-aware routing
        |
        +--> Voice gateway (separate capacity pool)
        |
        +--> Conversation data service
        |       +--> partitioned, horizontally scalable message store
        |       +--> existing D1 retained during migration/compatibility
        |
        +--> Cache: KV / edge cache for safe, non-authoritative data
        +--> R2 for binary attachments
        +--> Queues for non-interactive background jobs
        +--> Observability, cost controls, abuse detection
```

## Layer-by-layer design

### 1. Edge and API gateway
- Cloudflare Workers remain the globally distributed stateless ingress.
- Split authentication, chat streaming, voice, uploads, and background consumers into separate services so one hot path does not consume every service's limits.
- Use request IDs, deadlines, cancellation propagation, bounded payloads, and structured metrics.
- Use WAF/bot controls and layered per-account, per-IP, and global admission limits.
- Use Workers Paid/Enterprise and request limit increases based on measured traffic; the Free plan is not a production basis for this target.

### 2. Live chat request path
- Keep interactive inference synchronous and stream tokens as they are generated.
- Do not put every chat turn into a normal background queue: that would convert overload into a long waiting line and violate the response-time objective.
- Reserve capacity before accepting a turn. If no inference capacity is available, reject quickly with a retryable overload response and a clear retry hint rather than accepting work that cannot be served.
- Set a bounded deadline, cancel abandoned upstream generation, and avoid retry storms.
- Optional web search, image analysis, memory extraction, and analytics must be independently budgeted. Only context essential to the answer belongs on the critical path.
- Memory extraction, indexing, analytics, notifications, and other non-interactive tasks go to Queues with idempotent consumers.

### 3. AI inference capacity
- Create a capacity contract with one or more inference providers or operate dedicated GPU inference pools. Contracts must specify sustained requests/second, simultaneous in-flight requests, input/output token throughput, regional availability, burst limits, latency SLO, and failover capacity.
- Keep independent primary and secondary capacity. A provider failover is useful only if the secondary has reserved spare capacity; sending all traffic to an already-saturated provider is not failover.
- Route using live capacity, queue depth, token budgets, latency, model capability, and health.
- Do not fan out every user request to all providers.
- Keep separate capacity pools for text, speech recognition, speech generation, image understanding, and web search.
- The current GLM Workers AI binding and free provider plans do not establish million-turn concurrency. Replace or augment them only after benchmarking and commercial capacity confirmation.

### 4. Data layer — preserve the existing database first
- Do not send one million chat turns to the current single D1 database.
- Cloudflare documents that an individual D1 database is single-threaded and processes queries one at a time. D1 is designed to scale out across smaller databases, but one database is not a 50-million-user write engine.
- Keep the existing D1 database intact for current users and compatibility during the first stage.
- Introduce a versioned data-access interface. New high-volume conversation/message writes should go to a partitioned distributed datastore selected by measured write throughput, consistency needs, regional latency, backup/restore, and operational cost.
- Partition messages by stable user/account hash and time; avoid one global hot partition. Keep account ownership and conversation isolation checks.
- Migrate only through an explicitly approved, backed-up, reversible migration plan. No automatic D1 schema edits or data migration.
- KV is for cacheable, non-authoritative reads only. Do not rely on stale KV values for session revocation or security decisions.
- Store uploaded binary files in R2 with short-lived authorized URLs; store metadata and ownership references in the data store.

### 5. Real-time connection/session layer
- Use stateless HTTP streaming for ordinary request/response chat where possible.
- Use WebSockets only for actual bidirectional live features (voice/live sessions), with reconnect, heartbeat, resume tokens, and backpressure.
- Durable Objects may coordinate per-user/per-session state or WebSocket hibernation. Never route all users through one global Durable Object. Partition objects by user/session and load-test hot keys; each object instance is single-threaded.
- Keep connection state separate from durable conversation history.

### 6. Queues and background work
- Use Queues for memory extraction, attachment processing, analytics, audit events, indexing, and batched persistence where eventual consistency is acceptable.
- Consumers must be idempotent because delivery is at least once.
- Define queue age/lag alarms, dead-letter handling, retry budgets, and replay procedures.
- Do not queue the main interactive generation path as a substitute for adequate model capacity.

### 7. Reliability, security, and cost
- Multi-region/provider health checks, circuit breakers, bounded retries, and controlled degradation.
- Per-account fair scheduling so one customer cannot consume the entire model pool.
- Abuse protection, token budgets, spend ceilings, and emergency traffic shedding.
- Observability: p50/p95/p99 time-to-first-token, full response latency, accepted/rejected turns, concurrent streams, tokens/sec, provider 429/5xx, D1/store latency, queue lag, reconnect rates, and cost per successful turn.
- No provider secret in frontend or GitHub. Store secrets in the provider's secret manager/Cloudflare Worker secrets.

## Required service objectives (to validate in load tests)

Initial proposed objectives:
- Chat time-to-first-token p95 <= 2.5 seconds under the agreed normal-load profile.
- Chat time-to-first-token p99 <= 5 seconds under the agreed normal-load profile.
- Accepted turns do not wait in an unbounded queue.
- A provider outage does not take down authentication, history access, or the whole platform.
- The system sheds load safely before cascading failure.
- 50 million simultaneously active users can submit together only after a synchronized-burst test proves the full path, including model inference and persistence.

These are test targets, not present guarantees.

## Load-test programme

Use a production-like environment and a distributed load generator. Test real upstream model capacity, not only a mocked Worker endpoint.

1. 100 active users.
2. 1,000 active users.
3. 10,000 active users.
4. 50,000 active users.
5. 100,000 active users.
6. 250,000 active users.
7. 500,000 active users.
8. 1,000,000 connected and active users.
9. 5,000,000 connected and active users.
10. 10,000,000 connected and active users.
11. 25,000,000 connected and active users.
12. 50,000,000 connected and active users.
13. At each stage, run both a sustained profile (e.g. one turn/user/minute) and a synchronized burst (all clients send within the same short window).
14. Repeat with primary inference provider failure, secondary provider saturation, datastore latency, queue backlog, and reconnect storms.

Do not advance to the next stage until p50/p95/p99, error rate, token throughput, datastore write rate, provider concurrency, and cost per successful turn meet the agreed budgets.

## Rollout phases

### Phase 0 — current v10.1 baseline
- Existing Worker and D1 remain unchanged in production until a replacement passes tests.
- Capture baseline performance and query inventory.

### Phase 1 — isolate services and add observability
- Separate API gateway, chat streaming, voice, uploads, and queue consumers.
- Add request IDs, metrics, tracing, budgets, and load shedding.
- No database schema mutation.

### Phase 2 — provision model capacity
- Benchmark GLM and alternative inference endpoints.
- Obtain written concurrency/token-throughput limits and pricing.
- Implement reserved-capacity routing and tested failover.

### Phase 3 — data and background-work scale-out
- Add Queues, R2, safe caches, and a new horizontally scalable message store.
- Keep D1 untouched; design and obtain explicit approval for any later migration.

### Phase 4 — staged load tests
- Progress through the load-test programme, fix bottlenecks, and repeat.
- Publish a capacity report with demonstrated concurrent users, requests/sec, tokens/sec, latency percentiles, error rates, and monthly cost estimates.

### Phase 5 — 50-million-user production readiness
- Only claim the target after a full end-to-end 50-million-active-user test, including synchronized message submission and real model inference, has passed repeatedly.

## 50-million scale reality and critical warning

At one message per active user per minute, 50 million active users generate approximately **833,333 chat turns per second**. With a five-second average model latency, that implies approximately **4.17 million concurrent in-flight generations** before accounting for retries, voice, image analysis, or traffic spikes. If all 50 million users submit at once, the system faces a 50-million-request synchronized burst. These figures are capacity-planning arithmetic, not a promise that any current provider can supply this capacity.

This target requires a multi-provider or self-operated inference fleet with reserved GPU capacity, regional traffic engineering, a globally distributed data plane, and a substantial operating budget. A consumer/free API tier is not sufficient. The exact design and cost must be based on measured tokens per request and written provider capacity commitments.

## Current reality and critical warning

ECHO v10.1 is **not** 50-million-concurrent-user ready. It still uses the existing D1 for session/history/message operations and a configured Workers AI model for response generation. The v10.1 improvements are useful first steps, but do not prove the required throughput.

Cloudflare platform documentation:
- Workers limits: https://developers.cloudflare.com/workers/platform/limits/
- D1 limits and single-threaded throughput: https://developers.cloudflare.com/d1/platform/limits/
- Storage product selection: https://developers.cloudflare.com/workers/platform/storage-options/
- Durable Objects: https://developers.cloudflare.com/durable-objects/concepts/what-are-durable-objects/
- Queues limits: https://developers.cloudflare.com/queues/platform/limits/

## Deployment and database safety

This is an architecture specification only. It does not change the live Worker, Cloudflare resources, or D1 data/schema. Any implementation that creates resources, changes bindings, or migrates data must be reviewed and explicitly approved. Existing D1 must remain intact.
