# ECHO engineering baseline audit
Date: 2026-12-27
Repository: ECHOAIII/ECHO-PUBLIC
Audited source: main branch, dashboard Worker 11.8

## Executive finding

ECHO has a substantial feature foundation, but it is not yet a verified end-to-end intelligent-agent platform. Several capabilities are implemented as bounded helpers or experimental paths; production deployment, browser/device acceptance, real provider capacity, and full integration behavior remain separate verification tasks.

This audit deliberately distinguishes source presence, runtime wiring, automated tests, and production verification.

## Verified repository inventory

| Domain | Source present | Runtime integration evidence | Verification boundary |
|---|---|---|---|
| Chat/model routing | Worker model registry, task classification, fallback routing | Main chat generation calls model router | Unit tests cover routing; live provider quotas remain external |
| Cognition | `src/brain/orchestrator.js` | `generateReply` creates cognition plan and adds instruction | Heuristic classification, not calibrated confidence |
| Specialist agents | `src/brain/agent-orchestrator.js` | Complex requests may run up to two bounded specialist calls and a review pass | Same selected Workers AI model; not independent provider fleet |
| Memory | Persistence, consent, semantic retrieval, knowledge graph, lifecycle, candidate matching | Chat retrieval and background extraction are connected | Heuristic similarity; user approval remains required |
| Conversations | `src/conversations/conversation-core.js` | Worker delegates history and persistence operations | D1 ownership/unit tests; no distributed-store proof |
| Files | Browser/cloud extractors, file metadata, B2 helper | Authenticated file routes in Worker | Unit tests exist; browser/device and difficult PDF/OCR cases need acceptance tests |
| Vision | Moondream module and image routes | Consent-gated Worker image-analysis path | Provider availability and quota are account-dependent |
| Voice | Frontend microphone, Whisper transcription, browser speech synthesis | Active fallback route uses normal authenticated chat | Not end-to-end streaming; default spoken reply waits for text |
| Device control | Windows agent and allowlisted commands | Frontend has pairing/vision/action path | Requires real Windows pairing and acceptance tests |
| Evolution | Research workflow, isolated Evolution Worker, constrained PR gate | Scheduled workflow can create proposals | Not equivalent to unrestricted self-modification or production self-repair |
| Scale | Architecture documents and build artifact workflow | Stateless Worker ingress exists | No end-to-end load-test evidence or capacity certification |

## Important findings

1. **The cognition planner is heuristic.** Intent and complexity are estimated with patterns and thresholds. Its output must not be presented as a calibrated confidence score.
2. **Specialists are bounded, not fully independent agents.** Up to two calls may run in parallel using the same selected Workers AI model. This is useful decomposition, not a multi-provider agent economy.
3. **Voice is not live streaming.** The active path records/transcribes, calls chat, then uses browser speech synthesis. The Worker synthesis route is not a verified active TTS service.
4. **Chat is not token-streamed in the current Worker response path.** The normal chat flow awaits model generation and returns JSON.
5. **Capacity is unmeasured.** Architecture documents specify future targets, but no full-path distributed load test demonstrates those targets.
6. **Device execution is not acceptance-tested by repository CI.** Python syntax checks do not prove pairing, screen capture, UI targeting, or safe execution on a real Windows desktop.
7. **Memory matching is heuristic.** Similarity and negation markers can miss paraphrases or flag false conflicts. It must remain a suggestion requiring user review.
8. **CI coverage gap fixed in this audit.** The candidate-matcher module and its regression test were not part of the broad Evolution CI. This audit adds syntax and regression-test steps there.
9. **Documentation drift fixed in this audit.** README incorrectly described the current dashboard Worker as version 11.0; the actual source is 11.8.

## Priority order after the audit

### P0 — prove the current baseline
- Keep all current module unit tests in CI.
- Add missing contract tests for Worker route ownership, consent gates, and error behavior.
- Test the real deployed dashboard Worker version and frontend deployment separately.
- Add a smoke test that verifies health, login/session, chat, history, memory consent, and file access without mutating user data.

### P1 — close correctness and safety gaps
- Add D1 contract tests for shard selection and owner isolation across every memory/conversation/file route.
- Add failure-injection tests for AI quota, provider timeout, D1 failure, and partial memory metadata writes.
- Test candidate matching against Arabic paraphrases, negation scope, time markers, and false-positive cases.
- Add idempotency and bounded retry contracts for background tasks.

### P2 — improve actual intelligence
- Replace brittle keyword-only intent decisions with a measurable task classifier while retaining deterministic safety gates.
- Add evidence/source tracking to research and file answers.
- Add plan execution state, checkpoints, cancellation, and recovery rather than prompt-only plans.
- Add memory temporal events and user-reviewed supersession only after lifecycle semantics are specified.

### P3 — interaction and operations
- Implement text streaming and then voice streaming behind provider capability checks.
- Add real browser tests for mobile/desktop, uploads, voice permissions, and interrupted network.
- Add real Windows bridge acceptance tests.
- Add structured latency, failure, quota, and queue metrics without logging private message/file content.
- Run staged load tests against real upstream inference, beginning with small controlled concurrency.

## Safety invariants

- No DROP, reset, truncation, or automatic database migration.
- No automatic confirmation, merge, supersession, or deletion of user memories.
- No automatic execution of unrestricted shell commands on user devices.
- No claims of deployment, live capability, concurrency, or test success without direct evidence.
- Paid or experimental providers must not silently become mandatory.

## Current deployment status

This document is a source audit and CI/documentation update. It does not deploy the dashboard Worker, modify Cloudflare bindings, alter D1 schemas/data, or prove production behavior.

 
## Task runtime implementation — Worker 11.9

- Added `src/brain/task-runtime.js` with bounded task plans (maximum 8 steps), explicit pending/running/completed/failed/blocked states, guarded transitions, and a registered-handler execution adapter.
- Added capability allowlisting and explicit approval checks for steps marked as requiring approval. Missing or unregistered handlers are blocked; arbitrary shell commands are not a supported capability.
- Connected the chat route to create a task plan from the existing cognition intent, include its constraints in the model instruction, and return the structured plan in the `cognition.taskPlan` response field.
- Added regression tests for state transitions, blocked device action without approval, successful registered capability execution, and denial of an unregistered shell capability.
- No database, persistent task storage, D1 schema, or device-agent command surface was changed. Task state is request-scoped and is not yet resumable across conversations.
- The current Worker does not register external task handlers in this release. Therefore the runtime is an executable framework and the chat route provides plans; it does not yet autonomously execute arbitrary user tasks.
- Worker source version advanced to 11.9. CI validation is pending at the time of this update.

 
## Task tools and checkpoints — Worker 12.0

- Added a bounded recursive-descent arithmetic evaluator. It supports Arabic/Persian numerals, decimal values, parentheses, unary signs, and basic arithmetic/percent operations. It never uses eval or Function.
- The chat route records search completion only when the existing web-search result is present, and records file inspection/extraction only when uploaded text was actually supplied and readable.
- Calculation intent invokes the deterministic calculator; the expression is evaluated twice and compared before the result is added as trusted context. Unsupported expressions are explicitly blocked rather than guessed.
- Task checkpoints are stored in the existing `background_jobs` table with `job_type='echo_task_checkpoint'`. The table is present in the primary schema export and shard-01 through shard-09 schema exports. No DDL or migration was run or added.
- Checkpoint reads are owner-scoped and available through authenticated `GET /tasks` and `GET /tasks?taskId=...`.
- A checkpoint is saved after a successful chat exchange. This is not yet a background execution queue and does not resume unfinished external side effects. Remaining steps stay pending or blocked and are not falsely marked complete.
- No new automatic device actions, external writes, or database schema changes were introduced.
