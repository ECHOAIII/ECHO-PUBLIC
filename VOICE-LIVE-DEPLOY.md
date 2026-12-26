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
- The Gemini key must have access to the Live API model and the project's currently assigned quota. Free-tier availability and limits depend on model, account, and project eligibility; verify them in Google AI Studio before deployment. Free-tier content may be used to improve Google's products, so do not send sensitive conversations through that tier.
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


## Automatic language and dialect adaptation

- Gemini Live voice instructions now tell ECHO to follow the language and dialect actually spoken, including multilingual mixing, rather than forcing Egyptian Arabic.
- A short or noisy phrase must not switch the conversation language; ECHO should wait for clearer context or repeated turns unless the user explicitly requests a change.
- The fixed `ar-EG` speech locale was removed from the Gemini Live request so the session is not explicitly pinned to Egyptian Arabic.
- This is adaptive response behavior, not a guarantee of perfect dialect identification. Real-world testing with speakers from different regions is still required.
- The browser SpeechRecognition fallback still uses `ar-EG` `recognition.lang` and has not yet been upgraded to automatic multilingual recognition. The five-provider router is also not integrated yet.

## Planned multi-provider voice layer (not yet integrated)

ECHO's existing Gemini Live connection remains the current native speech-to-speech path. The following providers are candidates for a selectable speech pipeline that keeps GLM as the conversation/reasoning model:

1. Google Gemini Live — native real-time speech conversation; verify the available model and free-tier quota in AI Studio.
2. Microsoft Azure Speech — Free F0 currently lists 5 hours/month of real-time speech recognition and 500,000 characters/month of neural text-to-speech.
3. Deepgram — currently advertises a one-time $200 developer credit with no expiration; this is trial credit, not a monthly free allowance.
4. ElevenLabs — Free API currently lists 10,000 monthly credits, with API restrictions on some voice-library voices.
5. 60dB Voice — Free plan currently lists 3,000 monthly credits; intended for personal testing, not commercial use.

These are not five interchangeable full-duplex chat models. Azure, Deepgram, ElevenLabs, and 60dB provide speech recognition and/or speech synthesis that must be connected to ECHO's GLM response pipeline. Integration requires separate secure provider credentials and implementation/testing for each API. No provider keys are included in GitHub, and no provider is considered active until its key is configured and its real audio round-trip test passes.
