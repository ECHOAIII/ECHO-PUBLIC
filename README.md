# ECHO-PUBLIC
ECHO - Public AI Assistant

## Current source files

- Frontend: [index.html](./index.html)
- Current Cloudflare Dashboard Worker source: [worker-cloudflare-editor.js](./worker-cloudflare-editor.js) — source version **11.0**
- Legacy Worker snapshot: [worker-v10.4.js](./worker-v10.4.js) — not the current dashboard source
- Voice deployment notes: [VOICE-V10-DEPLOY.md](./VOICE-V10-DEPLOY.md)
- Scalability architecture and load-test plan: [SCALING-ARCHITECTURE-V10.1.md](./SCALING-ARCHITECTURE-V10.1.md)

GitHub Pages publishes the frontend. The Cloudflare Worker is deployed manually through the Cloudflare Dashboard; a GitHub commit does not deploy it. Always compare the deployed Worker version with the source before claiming a backend fix is live.

## v10 highlights
- Arabic-first assistant with mathematics, software engineering, and global geography specialist instructions.
- Gemini Live native voice plus automatic fallback routing across 60dB, Deepgram, ElevenLabs, and Azure Speech.
- Automatic speech language detection and best-effort Arabic dialect adaptation.
- Existing account, memory consent, conversation, Turnstile, and D1 structure retained.
- No automatic database schema changes.


## v10.2 scalability foundation
- Runs memory retrieval, image analysis, and optional web search concurrently.
- Moves consented memory extraction off the critical response path using `ctx.waitUntil()`.
- Avoids writing device activity to D1 on every authenticated request; refreshes it on `/auth/me`.
- Updates the stored memory-consent flag only when the value actually changes, avoiding redundant writes on repeated chat/voice turns.
- Preserves the current D1 schema and does not perform automatic database changes.
- This is an initial latency/write-amplification improvement, not a claim of 50-50-million-user capacity. Production scale requires sharding/data architecture, queues, rate limiting, observability, provider capacity planning, and staged load tests.
