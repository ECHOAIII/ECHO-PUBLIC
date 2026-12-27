# ECHO v10.4 — Voice Router Deployment

## Release files

- Worker: `worker-v10.4.js`
- Frontend: `index.html`
- Worker version: `10.5`

## What v10 adds

- Keeps Gemini Live as the preferred full-duplex speech-to-speech session.
- Adds authenticated `GET /voice/providers` to report which voice services are configured without exposing credentials.
- Adds authenticated, Turnstile-protected `POST /voice/transcribe` and `POST /voice/synthesize`.
- Adds automatic fallback recording in the browser when Gemini Live cannot connect.
- Adds automatic STT routing across 60dB, Deepgram Nova-3, and ElevenLabs Scribe.
- Prioritizes Deepgram when an Arabic regional dialect was already detected; otherwise tries automatic multilingual recognition and falls through available providers.
- Adds text-to-speech routing through Azure Speech, ElevenLabs, and 60dB, with browser speech synthesis as the final fallback.
- Detects common Arabic dialect signals from recognized text (Egyptian, Gulf, Levantine, Maghrebi, Iraqi, Sudanese). This is a heuristic, not guaranteed dialect identification; uncertain cases remain general Arabic.
- Carries the detected language/dialect into the existing GLM chat request so the text answer follows the speaker's language and dialect, then selects a matching speech locale where the provider supports it.
- Keeps the existing GLM chat model, account authentication, Turnstile, conversation persistence, memory consent, and existing D1 schema.
- No SQL, D1 migration, table creation, or automatic database change is required.

## Five voice services

| Service | Integrated capability | Free access note |
|---|---|---|
| Google Gemini Live | Native full-duplex speech conversation | Free-tier availability depends on Google account/project eligibility and quotas. |
| 60dB Voice | Automatic STT and TTS | 3,000 monthly credits; personal testing only, not commercial use. |
| Deepgram Nova-3 | STT, multilingual recognition and Arabic dialect-specific recognition | $200 initial credit; one-time credit, not a monthly allowance. |
| ElevenLabs | Scribe STT and multilingual TTS | Free API quota is limited; API access to Voice Library voices is restricted on Free. |
| Azure Speech | Neural TTS | F0 currently lists 500,000 TTS characters/month; its 5 STT hours/month are not yet wired into this v10 fallback pipeline. |

The free plans are limited and may change. They are not unlimited free compute. ECHO will only call a provider when its required Cloudflare secrets are configured. Provider errors fall through to the next configured engine; they do not silently switch to paid services outside the configured accounts.

## Cloudflare Worker secrets

Keep the existing bindings and secrets:

- `AI`
- `DB`
- `TURNSTILE_SECRET`
- `ECHO_SESSION_SECRET`
- `GEMINI_API_KEY`

Add only the providers you choose to configure:

- `SIXTYDB_API_KEY`
- `SIXTYDB_VOICE_ID`
- `DEEPGRAM_API_KEY`
- `ELEVENLABS_API_KEY`
- `ELEVENLABS_VOICE_ID`
- `AZURE_SPEECH_KEY`
- `AZURE_SPEECH_REGION`
- `AZURE_SPEECH_VOICE`

Do not put any API key in `index.html`, GitHub Pages, or public source files. The Worker reads secrets server-side.

## Manual deployment

1. Open [worker-v10.4.js](https://github.com/ECHOAIII/ECHO-PUBLIC/blob/main/worker-v10.4.js).
2. Copy the entire file.
3. In Cloudflare Dashboard, open Workers & Pages → the existing `echo-api` Worker → Edit code.
4. Replace the editor contents with the complete v10 Worker.
5. Save and Deploy.
6. Wait for GitHub Pages to publish the updated `index.html`, then hard-refresh [ECHO](https://echoaiii.github.io).

GitHub is the source/reference repository. This workflow does not deploy the Worker to Cloudflare automatically.

## First test

1. Confirm the existing ECHO account session works.
2. Open voice mode and grant microphone permission.
3. Test Gemini Live first.
4. To test automatic fallback, temporarily make Gemini Live unavailable only in a test environment, then start voice mode. ECHO should record a short clip, transcribe it using the first configured STT provider, send the text to the existing GLM chat route, and speak the answer using a configured TTS provider.
5. Test different languages and Arabic dialects. Check the transcript and detected provider/dialect status.
6. Verify that normal chat messages are saved as before and memory extraction still follows the existing consent checkbox.

## Verification boundary

- Worker and frontend JavaScript syntax were statically checked after the v10 edits.
- Routes, provider configuration checks, absence of D1 DDL, and absence of provider secrets in the frontend were checked statically.
- No external provider key was available to run a real audio round-trip from this repository workflow.
- No real Cloudflare deployment has been performed. The live Gemini, STT, and TTS calls must be tested after you deploy and add the relevant secrets.


## Scalability foundation — v10.5

Use `worker-v10.4.js` for the current performance-focused release. It reduces D1 write amplification by refreshing device activity only on `/auth/me`, updating memory consent only when it changes, running independent context retrieval tasks concurrently, and moving consented memory extraction to `ctx.waitUntil()`. The existing D1 schema is unchanged.

This is not million-user readiness certification. Read [SCALING-ARCHITECTURE-V10.1.md](SCALING-ARCHITECTURE-V10.1.md) for the target architecture, required Cloudflare bindings/services, load-test stages, and the remaining scaling work. The Worker must still be deployed manually in Cloudflare.


## Arabic voice language correction — v10.5

- Browser speech-recognition fallback now defaults to `ar-EG` when no reliable detected language is available, rather than inheriting the computer/browser locale (which may be English or another language).
- Gemini Live speech output is configured with `language` set to `ar-EG` and its system instruction explicitly requires unmistakable Arabic when the user speaks Arabic, using natural Egyptian Arabic for Egyptian speech.
- This repository update does not deploy the Cloudflare Worker. After publishing the Pages frontend, deploy the complete `worker-v10.4.js` file to the existing `echo-api` Worker and test a real Arabic voice round-trip.
