# ECHO-PUBLIC
ECHO - Public AI Assistant

## Current source files

- Remaining capability tracker and release gates: [REMAINING-FEATURES-12.9.md](./REMAINING-FEATURES-12.9.md)

- Architecture baseline and modular roadmap: [ARCHITECTURE-ROADMAP-2026-12-27.md](./ARCHITECTURE-ROADMAP-2026-12-27.md)

- Frontend: [index.html](./index.html)
- Current Cloudflare Dashboard Worker source: [worker-cloudflare-editor.js](./worker-cloudflare-editor.js) — source version **12.9**
- Legacy Worker snapshot: [worker-v10.4.js](./worker-v10.4.js) — not the current dashboard source
- Voice deployment notes: [VOICE-V10-DEPLOY.md](./VOICE-V10-DEPLOY.md)
- Scalability architecture and load-test plan: [SCALING-ARCHITECTURE-V10.1.md](./SCALING-ARCHITECTURE-V10.1.md)

GitHub Pages publishes the frontend. The Cloudflare Worker is deployed manually through the Cloudflare Dashboard; a GitHub commit does not deploy it. Always compare the deployed Worker version with the source before claiming a backend fix is live.

## Current voice and assistant behavior
- Arabic-first assistant with mathematics, software engineering, and global geography specialist instructions.
- Current free voice path: browser microphone recording, Cloudflare Workers AI Whisper speech-to-text, and browser speech synthesis. For simple voice turns, the chat response now streams to the UI and speech synthesis speaks completed sentence chunks while later text is still arriving; this is incremental browser TTS, not cloud-generated audio streaming.
- If cloud transcription is unavailable, the frontend can fall back to the browser SpeechRecognition API when the browser supports it.
- The Gemini Live session endpoints and additional provider integrations are experimental code paths; they are not the active default voice experience.
- Voice turns in the active fallback path use the regular authenticated chat route and the same server-side streaming response path as text chat when no files, images, web search, or task plan are involved. The Worker keeps voice routing on the fast model path and skips specialist fan-out to protect first-token latency. Successful text exchanges are saved through the existing conversation flow.
- Existing account, memory consent, conversation, Turnstile, and D1 structure retained.
- No automatic database schema changes.


## v10.2 scalability foundation
- Runs memory retrieval, image analysis, and optional web search concurrently.
- Moves consented memory extraction off the critical response path using `ctx.waitUntil()`.
- Avoids writing device activity to D1 on every authenticated request; refreshes it on `/auth/me`.
- Updates the stored memory-consent flag only when the value actually changes, avoiding redundant writes on repeated chat/voice turns.
- Preserves the current D1 schema and does not perform automatic database changes.
- This is an initial latency/write-amplification improvement, not a claim of 50-50-million-user capacity. Production scale requires sharding/data architecture, queues, rate limiting, observability, provider capacity planning, and staged load tests.

## Reproducible Cloudflare Worker build

The Worker source imports maintained modules from `src/`. Run `node scripts/build-worker.mjs` to create `dist/worker-cloudflare-dashboard.mjs`. CI builds and syntax-checks the output, then uploads it as the `echo-cloudflare-worker` artifact. Download that artifact and deploy its single-file ESM contents through the Cloudflare Dashboard. GitHub Pages does not deploy the Worker, and this workflow does not publish to Cloudflare automatically.


## Engineering baseline audit — 2026-12-27
- The current dashboard Worker source is version 11.8. Historical `worker-v10.x.js` files are snapshots, not deployment sources.
- The repository contains cognition planning, bounded specialist/reviewer calls, semantic memory retrieval, a request-scoped memory graph, lifecycle assessment, candidate matching, conversation persistence, file extraction, Moondream image understanding, a browser-first voice path, and an allowlisted local Windows device bridge.
- The central cognition planner is heuristic. It does not provide calibrated model confidence or prove that every planned tool ran.
- Specialist calls are bounded and use the selected Workers AI model; they are not independent external-provider agents.
- The default voice path remains record/transcribe/chat/browser speech synthesis. It is not end-to-end streaming speech; the Worker synthesis route is not a functioning default synthesis provider.
- The dashboard Worker has no SSE token stream in its current response path. Full response generation is awaited before returning JSON.
- The current repo does not demonstrate production load capacity. The scale architecture is a target design and test plan, not a measured capacity result.
- Memory candidate matching is heuristic and owner-scoped. It supplies review hints; it does not prove duplicate identity or contradiction.
- Evolution CI now explicitly syntax-checks and tests the candidate matcher so changes to that module cannot silently bypass its dedicated regression test.
- Deployment truth remains separate: Pages workflow status does not deploy the dashboard Worker. Verify both targets independently.

- Worker 11.9 adds a bounded task runtime with explicit step states, registered-capability execution, and approval gates; the chat route exposes task plans without claiming unperformed steps are complete.

- Worker 12.0 adds a bounded arithmetic tool, connects task progress to existing web-search and extracted-file context, and persists owner-scoped task checkpoints in the existing `background_jobs` table. Checkpoints are readable through authenticated `GET /tasks`; no database migration is required.


## Fast-path orchestration — Worker 12.9
- Keeps the default response path on one primary model call; independent specialist calls and a second quality-review generation are opt-in internal flags, not automatic latency on every complex request.
- Caps the model fallback chain at three candidates (primary plus at most two alternatives), including voice routing, to limit sequential retries and shared-quota consumption.
- Preserves cognition planning, specialist-role instructions, evidence context, and existing tools. No database schema, records, or secrets are changed.
- This is a source-level latency optimization. Actual response-time improvement must be measured against production traffic; this branch is not deployed.
