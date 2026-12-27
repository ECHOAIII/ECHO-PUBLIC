# ECHO-PUBLIC
ECHO - Public AI Assistant

## Current source files

- Architecture baseline and modular roadmap: [ARCHITECTURE-ROADMAP-2026-12-27.md](./ARCHITECTURE-ROADMAP-2026-12-27.md)

- Frontend: [index.html](./index.html)
- Current Cloudflare Dashboard Worker source: [worker-cloudflare-editor.js](./worker-cloudflare-editor.js) — source version **11.0**
- Legacy Worker snapshot: [worker-v10.4.js](./worker-v10.4.js) — not the current dashboard source
- Voice deployment notes: [VOICE-V10-DEPLOY.md](./VOICE-V10-DEPLOY.md)
- Scalability architecture and load-test plan: [SCALING-ARCHITECTURE-V10.1.md](./SCALING-ARCHITECTURE-V10.1.md)

GitHub Pages publishes the frontend. The Cloudflare Worker is deployed manually through the Cloudflare Dashboard; a GitHub commit does not deploy it. Always compare the deployed Worker version with the source before claiming a backend fix is live.

## Current voice and assistant behavior
- Arabic-first assistant with mathematics, software engineering, and global geography specialist instructions.
- Current free voice path: browser microphone recording, Cloudflare Workers AI Whisper speech-to-text when available, and browser-installed speech synthesis for spoken replies.
- If cloud transcription is unavailable, the frontend can fall back to the browser SpeechRecognition API when the browser supports it.
- The Gemini Live session endpoints and additional provider integrations are experimental code paths; they are not the active default voice experience.
- Voice turns in the active fallback path use the regular authenticated chat route, so successful text exchanges are saved through the existing conversation flow.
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
