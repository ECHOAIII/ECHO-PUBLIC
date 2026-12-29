# ECHO Cloud architecture

## Goals

Build a project-owned cloud platform while preserving the existing public ECHO frontend and production Worker. The initial implementation is isolated and has no access to production data.

## Service map

| Domain | Target responsibility | Current foundation status |
|---|---|---|
| Edge control plane | Health, service manifest, policy and routing metadata | Implemented in this directory |
| Assistant gateway | Authenticated chat and model routing | Existing Worker; not replaced |
| Memory | Consent-aware retrieval and persistence | Existing Worker/D1; untouched |
| Conversations | Owner-scoped history and lifecycle | Existing Worker/D1; untouched |
| Files | Validation, metadata and private object storage | Existing Worker/B2 integration; untouched |
| Voice | ASR, streaming TTS and audio session protocol | Separate experimental PR #52; not deployed |
| Model runtime | Provider adapters, capability routing and quota gates | Planned; inference disabled here |
| Background jobs | Bounded, idempotent asynchronous tasks | Planned; no queue binding created |
| Observability | Privacy-safe health and service metrics | Partial existing telemetry; not modified |
| Admin control | Service status and policy management | Planned; no privileged endpoint in this slice |

## Request path (target)

Browser -> existing ECHO public API -> authentication/session boundary -> task router -> free-tier provider adapter -> response stream.

Voice target: browser microphone -> authenticated voice gateway -> ASR -> task router -> TTS chunks -> browser playback. Voice compute must be separately budgeted and may be unavailable when free GPU capacity is absent.

## Isolation rules

- This control-plane Worker is stateless and has no D1, KV, R2, Queue, Durable Object, AI, or service bindings.
- It does not receive production secrets or user payloads.
- Existing Worker, frontend, D1 databases, B2 objects, and authentication are not changed.
- No production route is attached.
- Future services must use explicit interfaces, bounded timeouts, request size limits, and account ownership checks.
- Any data migration or database schema change requires separate review and explicit approval.

## Phases

1. Foundation: control-plane contract, origin policy, tests, free-only documentation.
2. Service contracts: define chat, memory, files, voice and provider interfaces without moving production routes.
3. Quota-safe adapters: provider capability discovery, daily budget controls, fail-closed behavior.
4. Voice integration: only a genuinely free, available compute backend; no always-on GPU assumption.
5. Admin and observability: privacy-safe service health and quota state.
6. Gradual integration: separate reviewed PRs; no automatic production deployment.

## Non-goals of this slice

This is not yet a replacement cloud, GPU hosting service, chat proxy, database layer, or production deployment. It is the first independently testable control-plane component.
