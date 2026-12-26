# ECHO Gemini Live Voice — Deployment Notes

## Files

- Worker reference: `worker-live-voice-v6.5.js`
- Frontend: `index.html`
- Worker version: `6.5`

## What changed

- Adds automatic specialist behavior for advanced mathematics, software engineering across programming languages, and global physical/human/economic/political geography.
- The specialist instructions are shared by text chat and Gemini Live voice sessions through the common system prompt.
- Preserves the existing account, Turnstile, conversation, memory, and D1 logic; no database schema changes are included.


- Adds authenticated `POST /voice/session` to create a Gemini Live interaction and mint an interaction-scoped temporary token.
- Uses `gemini-live-1`, Live Interactions API `v1beta`, and `store: false`.
- The Google API key stays in the Cloudflare Worker secret `GEMINI_API_KEY`; it is never sent to the browser.
- Adds authenticated `POST /voice/turn` to persist the user and assistant transcript in the existing ECHO conversation and run memory extraction only when the user enables memory consent.
- Uses the existing D1 tables and helper functions. No D1 schema migration or SQL is required.
- Frontend connects through WebRTC using the pinned `@google/genai@3.7.0` browser SDK.
- Browser speech recognition and speech synthesis remain as fallback.
- Attempts up to three automatic reconnects after an unexpected Live connection loss.

## Manual deployment

1. Open `worker-live-voice-v6.5.js` in this repository and copy the complete file.
2. Open Cloudflare Dashboard → Workers & Pages → the existing `echo-api` Worker → Edit code.
3. Replace the editor contents with the complete contents of `worker-live-voice-v6.5.js`.
4. Save and Deploy the Worker.
5. The updated `index.html` is committed to GitHub Pages. Wait for the Pages build, then hard-refresh `https://echoaiii.github.io`.

## Required existing configuration

- Keep the existing Worker bindings and secrets: `AI`, `DB`, `TURNSTILE_SECRET`, `ECHO_SESSION_SECRET`, and `GEMINI_API_KEY`.
- The Gemini key must have access to the Live Interactions API on a paid tier.
- Do not add the Gemini API key to GitHub Pages or browser code.

## First test

1. Open ECHO and ensure the account session is active.
2. Open the voice modal and enable the memory checkbox only if you consent to extracting memories from the conversation.
3. Press Start and allow microphone access.
4. Speak in Arabic. Confirm that ECHO responds with audio and that the transcript appears in the voice window.
5. Close the voice session and check that the voice exchange appears in the current conversation.
6. With memory consent enabled, ECHO may extract durable facts from the user's side of the conversation. With it disabled, the conversation transcript is still saved in chat history but no new long-term memories are extracted.

## Current verification boundary

The repository files passed JavaScript syntax checks and static route/configuration checks. A real Gemini Live connection and Cloudflare deployment have not yet been tested from this repository workflow; those require the Worker to be deployed in the user's Cloudflare account.
