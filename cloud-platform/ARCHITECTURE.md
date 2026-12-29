# ECHO Cloud architecture

## Objective

Build an ECHO-owned cloud platform without breaking the current public ECHO assistant or creating a paid-service dependency.

## Current deployment slice

The control plane is an isolated, stateless, read-only Worker. It exposes health, status, capabilities, service-manifest, and assistant-health endpoints. It has no production routes, database bindings, AI binding, secrets, or privileged operations. A narrowly scoped Cloudflare service binding calls only `GET /health` on the existing `echo-api` Worker; no browser credentials or user payloads are forwarded.

## Target service topology

| Service | Responsibility | Current state |
|---|---|---|
| Edge control plane | Service health, capability manifest, policy status | Implemented |
| Assistant gateway | Session/auth boundary, chat stream | Existing Worker; health-only service-binding bridge connected |
| Model router | Task classification and capability-based selection | Planned |
| Quota guard | Shared daily budget, per-user caps, concurrency-safe reservations | Planned |
| Memory | Consent-aware retrieval and persistence | Existing Worker/D1; untouched |
| Conversations | Owner-scoped history | Existing Worker/D1; untouched |
| Files | Validation, parsing, private object storage | Existing integration; untouched |
| Voice | ASR and chunked TTS | Experimental; no cloud GPU host |
| Jobs | Bounded idempotent background work | Planned |
| Observability | Privacy-safe service and quota metrics | Partial elsewhere |
| Admin | Authenticated operator-only service control | Planned |

## Target request flow

Browser -> ECHO gateway -> auth/session check -> task classifier -> quota reservation -> free provider adapter -> bounded stream -> browser.

Voice flow: microphone -> authenticated voice ingress -> ASR -> assistant/model router -> TTS chunk stream -> browser playback.

No provider call is allowed before the quota guard has atomically reserved budget. If a provider's free allowance is unknown, unavailable, or exhausted, the task fails closed. There is no paid fallback.

## Scaling strategy

- Keep the edge gateway stateless.
- Store shared quotas and ownership in a strongly consistent coordination layer before enabling multi-instance inference.
- Apply per-user, per-IP, per-task, and global budgets.
- Bound body size, output tokens, concurrency, retries, and queue age.
- Use idempotency keys for jobs and reservations.
- Apply circuit breakers and provider cooldowns.
- Cache only public, non-sensitive metadata; never shared-cache private prompts or files.
- Add regional processing only after data residency and privacy requirements are reviewed.
- Run load tests and fault injection before any capacity claims.

## Free-only invariants

1. No paid provider or paid fallback.
2. No automatic plan upgrade or billing change.
3. No inference until an authoritative quota guard exists.
4. Quota exhaustion produces temporary unavailability, never a billing surprise.
5. No database schema, data, or secret mutation in this control plane.
6. Deployment is manual-only and isolated.

## Phases

1. Foundation and contracts — complete in this branch.
2. Provider-neutral model router and quota interfaces — next.
3. Free provider adapters with verified limits and hard caps.
4. Voice adapter only when genuinely free compute is available.
5. Admin, observability, and service lifecycle.
6. Gradual migration through separately reviewed changes.

## Honest limitations

The current control plane is not an AI inference server, GPU host, or production replacement for existing ECHO. Free edge functions cannot substitute for permanent GPU compute.
