# ECHO Central Brain — Model Routing

## Current phase: deterministic route planning

The Cloud Control Plane exposes `GET /v1/platform/brain/route`. It accepts only a small task label plus optional boolean `voice` and `image` flags. It never receives prompts, chat history, files, user identifiers, or credentials.

The route planner returns a bounded list of model IDs for the existing primary ECHO Worker to evaluate. It does not call Workers AI and does not execute inference. The primary Worker remains the only inference executor and remains authoritative for authentication, memory, conversations, files, and user data.

## Free-only policy

The initial catalog is limited to models explicitly identified by Cloudflare as available on Workers Free:
- `@cf/zai-org/glm-4.7-flash`
- `@cf/google/gemma-4-26b-a4b-it`
- `@cf/nvidia/nemotron-3-120b-a12b`

Cloudflare documents a shared allowance of 10,000 Neurons per day on Workers Free, resetting at 00:00 UTC. The provider enforces the limit; this phase does not claim to have a globally accurate preflight usage meter. When the primary Worker detects a global quota error, it must stop model attempts rather than trying another model.

No paid provider, paid-only model, billing change, automatic upgrade, or paid fallback is enabled.

## Explicit non-goals

- No database, Durable Object, KV, R2, AI, or secret binding is added to the Control Plane.
- No database schema or data is changed.
- No authentication/session path is changed.
- No model inference is enabled in the Control Plane.
- No production deployment is triggered by this change.

## Next integration phase

The primary Worker can consume this plan through a Cloudflare service binding, passing only task metadata. Integration must preserve the existing local route as a bounded resilience path when the control plane is unavailable, and must never bypass the free-only model allowlist or provider quota failure handling.
