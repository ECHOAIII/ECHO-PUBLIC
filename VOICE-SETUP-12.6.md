# ECHO cloud voice setup

The default speech recognition path remains Cloudflare Workers AI Whisper. Browser speech synthesis remains available without cloud TTS credentials.

## Optional cloud text-to-speech

Configure these as Worker secrets in Cloudflare:

- ELEVENLABS_API_KEY: an ElevenLabs API key with text-to-speech access.
- ELEVENLABS_VOICE_ID: the voice ID selected in the ElevenLabs account.

The Worker calls the multilingual TTS model and returns MP3 audio from /voice/synthesize. Keep both values server-side; never place them in index.html, local storage, or public frontend code.

This provider may incur charges or consume plan quota. Check current ElevenLabs pricing and account limits before enabling it. Without both values, cloud TTS stays disabled and browser speech remains the fallback.

## Specialist model selection

High-complexity requests may invoke up to two parallel specialist calls. Each role prefers task-tagged models from the configured Workers AI registry and falls back to the primary route candidate if available. Registry entries are candidates, not guarantees of account access. Workers AI model usage shares provider quotas.

## Verification boundary

CI tests adapter behavior with mocked HTTP responses. It does not validate your API key, voice ID, billing status, Arabic voice quality, browser playback, or a live Worker deployment. After configuring secrets and manually deploying, test /voice/providers and a real /voice/synthesize request.
