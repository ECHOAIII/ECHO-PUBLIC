# ECHO Remaining Capabilities — Post-12.9 Release

This tracker distinguishes implemented source, verified production deployment, and acceptance tests that still require a real browser or live provider call. Updated 2026-12-29 after the ECHO 12.9 rollout.

## Verified production baseline

- Primary API Worker is deployed at `https://echo-api.khaled-alsawey-77.workers.dev`, version `12.9`, live version ID `0496070e-28de-4d12-b3eb-32c490df5b17`.
- The deployment workflow completed successfully (run `52565967528`) and verified ECHO 12.9 online with Evolution reachable and ready.
- Evolution Worker `0.6.0` was previously verified ready.
- PR #43 (incremental browser voice playback) was merged into `echo-brain-fast-path`; PR #41 deployed the Worker source; PR #44 published the frontend update to GitHub Pages. Pages deployment workflow completed successfully.
- Voice streaming uses browser `SpeechSynthesis` for incremental playback. This is not a cloud-generated audio stream. Cloud TTS is not configured by default.
- No real microphone/speaker round-trip acceptance test has been performed in this release.
- Existing Worker logs already record context latency, generation latency, stream first-token latency, and stream total latency. There is not yet an aggregated privacy-safe metrics dashboard or reliable long-term percentile report.
- Model registry contains ten candidates, but live availability and per-model quota have not been probed. The free Workers AI allowance is shared; do not describe all candidates as verified-free or available.
- Nine D1 shard bindings are configured, but binding count alone does not prove that records are distributed correctly across all shards.
- No production load test demonstrates million-user capacity or a latency guarantee.

## Remaining work and acceptance evidence

| Priority | Area | Remaining work | Acceptance evidence |
|---|---|---|---|
| P0 | Voice acceptance | Test real Arabic/Egyptian and non-Arabic microphone input, transcription, streamed sentence playback, interruption, queue drain, permission denial, and listening resume | Browser round-trip report with observed failures and transcript quality |
| P1 | Latency and observability | Aggregate existing timing signals safely; record route/model, first-token/total latency, fallback count, provider errors, and request outcome without prompts, secrets, or file contents | Privacy review, unit tests, and a measured report with p50/p95/p99 where sample size permits |
| P1 | Model/provider health | Verify candidate model IDs against live provider responses with bounded, opt-in probes; capture availability, error class, latency, and quota signals; avoid changing default routing until evidence exists | Timestamped availability report and fallback tests; no unsupported free-tier claims |
| P1 | Files and vision | Exercise PDF, DOCX, XLSX, PPTX, text, image OCR/vision, multiple images, malformed and large files, plus provider failure paths | Per-format fixtures and browser integration results |
| P2 | Memory | Improve provenance, duplicate/conflict handling, retrieval relevance, and user-controlled deletion semantics | Ownership, consent, conflict, and deletion regression tests |
| P2 | Central cognition | Strengthen tool-result verification, multi-step checkpoints, safe resume, and selective model-assisted planning without delaying ordinary responses | Tests prove tools ran, outputs were checked, and interrupted tasks resume correctly |
| P2 | Evolution | Improve diagnosis, regression reproduction, allowlisted code repair, dependency policy, rollback evidence, and audit trail | Security suite and reviewed PR; database changes remain excluded from automatic repair |
| P3 | Shard correctness | Verify deterministic routing and read/write distribution across all nine shards using non-destructive diagnostics | Per-shard counts/health report without schema or record mutation |
| P3 | Scale and operations | Add rate limits, queue/backpressure strategy, privacy-safe dashboards, backup/restore drills, and staged load tests | Published load-test and restore reports; no capacity claim before evidence |
| P3 | Unified release process | Add a dry-run-first release helper that validates, builds, checks config, requests explicit production confirmation, deploys Pages/API/Evolution separately, and verifies each live target | Dry-run evidence and successful per-target live health checks |

## Execution order

1. Complete the real browser voice acceptance test; this requires a user-controlled microphone and speaker session.
2. Build privacy-safe aggregation for latency and provider health from existing instrumentation before changing routing.
3. Add bounded model availability probes and a timestamped report; do not silently consume quota or assume a model is free.
4. Run file and vision acceptance suites and fix only demonstrated defects.
5. Improve memory provenance/conflict handling and central-cognition checkpoints.
6. Harden Evolution's allowlisted repair lifecycle and rollback evidence.
7. Verify shard distribution non-destructively, then perform staged scale tests.
8. Build the unified release helper after the above changes are reviewed.

## Safety and release gates

- Do not change D1 schemas or records, rotate secrets, weaken authentication, or alter consent defaults as part of ordinary feature work.
- Do not enable cloud TTS or other potentially billable provider paths without an explicit cost/consent decision.
- Do not run live model probes at scale or consume provider quota unexpectedly; probes must be bounded and explicitly initiated.
- Do not merge pull requests or deploy production targets without fresh explicit approval.
- Keep GitHub Pages, the primary API Worker, and isolated Evolution Worker as separate deployment targets.
- Verify exact live versions after deployment; a GitHub commit or green Pages workflow alone is not proof of Worker deployment.
- Do not claim million-user readiness or latency guarantees without measured load and latency results.
