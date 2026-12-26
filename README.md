# ECHO-PUBLIC
ECHO - Public AI Assistant

## Current release
**ECHO Worker v10.0**

- Frontend: [index.html](./index.html)
- Cloudflare Worker reference: [worker-v10.js](./worker-v10.js)
- Voice deployment guide: [VOICE-V10-DEPLOY.md](./VOICE-V10-DEPLOY.md)

The Worker is deployed manually through the Cloudflare Dashboard. GitHub Pages publishes the frontend; committing a Worker file here does not deploy it to Cloudflare.

## v10 highlights
- Arabic-first assistant with mathematics, software engineering, and global geography specialist instructions.
- Gemini Live native voice plus automatic fallback routing across 60dB, Deepgram, ElevenLabs, and Azure Speech.
- Automatic speech language detection and best-effort Arabic dialect adaptation.
- Existing account, memory consent, conversation, Turnstile, and D1 structure retained.
- No automatic database schema changes.
