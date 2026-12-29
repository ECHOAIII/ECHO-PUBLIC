# ECHO Remaining Capabilities — Release 12.9

This is an implementation tracker, not a claim that every capability is already live. Status is based on the repository source and the last verified deployment information available on 2026-12-29.

## Current verified baseline

- Primary Worker 12.8 was deployed and its live health endpoint reported version 12.8.
- Evolution Worker 0.6.0 was deployed and its health endpoint reported ready.
- The latest frontend streaming-renderer update was merged to `main`; its Pages workflow completed successfully.
- The voice-streaming change in PR #43 is source-only and must not be described as deployed until CI, review, merge, Worker deployment, and a real browser voice test succeed.
- No production load test has demonstrated million-user capacity.
- No automatic database migration, data rewrite, or secret rotation is part of this tracker.

## Feature inventory and next work

| Area | Existing capability | Remaining work | Acceptance evidence |
|---|---|---|---|
| Voice input | Cloudflare Whisper STT; browser recognition fallback | Test real Arabic/Egyptian and non-Arabic clips, errors, permissions, and long recordings | Browser acceptance report with transcript quality and failure handling |
| Voice output | Browser SpeechSynthesis; optional ElevenLabs TTS adapter | Incremental sentence playback while text streams; verify interruption, queue drain, language selection, and resume listening | PR #43 CI plus real microphone/speaker round-trip |
| Cloud TTS | ElevenLabs adapter exists; not configured by default | Evaluate providers by Arabic quality, price, privacy, and quota before enabling any cloud provider | Explicit cost/consent decision and provider integration tests |
| Gemini Live | Server session-token route and frontend transport code exist | Reconcile the experimental route with the free-first voice path; test reconnect, transcript persistence, interruption, and consent | Staging round-trip; no default enablement without cost approval |
| Model routing | Task-aware registry, primary/fallback selection, fast voice route | Live-probe eligible models and quotas; record provider errors and avoid unsupported/paid models unless authorized | Automated availability report and fallback tests |
| Central cognition | Heuristic cognition planner, task runtime, bounded specialist orchestration | Improve tool execution verification, multi-step checkpoints, and model-assisted planning only when useful | Contract tests proving tools actually ran and tasks resume safely |
| Memory | Consent-aware retrieval/storage, semantic retrieval, graph and lifecycle helpers | Improve provenance, conflict handling, retrieval relevance, and user deletion controls | Ownership, consent, conflict, and deletion tests |
| Files | Browser extraction plus bounded cloud extraction for supported formats; private B2 storage | Test PDF/DOCX/XLSX/PPTX/image OCR across malformed and large files; improve unsupported-format reporting | Per-format fixture suite and browser integration results |
| Vision | Consent-aware image understanding and image-generation code paths | Test real images, multiple images, OCR, misleading prompts, and provider failure; confirm image-generation billing notice | Live tests with explicit per-request consent |
| Web research | Search intent routing and multi-engine research code | Improve source quality, page reading verification, freshness, citations, and duplicate filtering | Source-grounding tests and measured search diagnostics |
| Evolution | Isolated Worker, signed ingestion, allowlisted repair flow, GitHub PR capability | Add safe repair lifecycle, regression reproduction, rollback evidence, and dependency update policy | Evolution security suite plus reviewed PR; no automatic DB changes |
| Observability | Health endpoints and bounded logs | Add privacy-safe latency/error/provider metrics and operational dashboards | Metrics omit prompts, secrets, and private file contents |
| Scale | Nine D1 shards and object storage architecture | Measure real throughput, isolate hot partitions, add queues/rate limits/backpressure, and run staged load tests | Published load-test report; no capacity claims before results |
| Deployment | Pages workflow and separate Worker build/deploy paths | Build one release script that tests, bundles, checks config, asks for explicit production confirmation, deploys each target separately, and verifies live versions | Dry-run report and successful per-target health/functional checks |

## Release order

1. **Voice streaming phase 1:** finish PR #43 CI and review; then deploy only after explicit release approval and test a real browser round-trip.
2. **Latency and provider health:** collect first-token/total latency, model availability, quota, and failure metrics before changing routing defaults.
3. **Files and vision reliability:** run representative real-file/image acceptance tests and repair only demonstrated gaps.
4. **Memory and cognition:** improve provenance, conflict resolution, and task checkpoint correctness with regression coverage.
5. **Evolution safety:** improve diagnosis/repair/rollback inside the existing extension allowlist.
6. **Scale and operations:** rate limits, queue strategy, observability, backups, restore drills, and staged load tests.
7. **Unified release script:** only after the feature changes are merged and tested; it must not run database migrations, rotate secrets, merge PRs, or publish to production without explicit confirmation.

## Non-negotiable deployment gates

- Run relevant unit, contract, security, and frontend checks before bundling.
- Build the single-file dashboard Worker from `worker-cloudflare-editor.js` using the pinned build script.
- Keep GitHub Pages, the primary API Worker, and the isolated Evolution Worker as separate deployment targets.
- Never infer deployment success from a GitHub commit or green Pages workflow alone.
- Verify the exact live Worker version and health response after deployment.
- Do not modify D1 schemas or records, rotate secrets, weaken authentication, or change consent defaults as part of an ordinary feature release.
- Do not claim million-user readiness or a latency guarantee without measured load and latency results.

## Release 12.9 deployment

- Worker source version: 12.9.
- Incremental browser voice playback is included in the matching frontend source.
- Storage contract and post-deploy health guards are aligned to Worker 12.9.
- Production rollout is gated by the full build workflow and a live health check.
