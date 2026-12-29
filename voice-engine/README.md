# ECHO Private Voice Engine

A self-hosted speech service for ECHO. The repository owns the gateway code and deployment contract; the model weights are downloaded from their upstream publishers under their published licenses.

## Initial model stack

- **TTS:** VoiceTut-TTS — Egyptian Arabic, Arabic/English code-switching, built-in speakers and sentence-level streaming.
- **ASR:** QwenCleo-ASR — Egyptian Arabic and Arabic/English recognition.

Both upstream projects publish Apache-2.0 licensing. Review the upstream model cards and license files again before each production model upgrade.

## API

All /v1/* routes require Authorization: Bearer ECHO_VOICE_ENGINE_TOKEN.

- GET /health — readiness only; no secrets.
- GET /v1/voices — supported speaker IDs.
- POST /v1/tts — JSON with text, speaker and speed; returns WAV.
- POST /v1/tts/stream — same JSON, returns newline-delimited JSON audio chunks. Each audio event contains a base64 WAV chunk; the final event is done.
- POST /v1/asr — multipart audio upload, returns recognized text.

The service deliberately has one Uvicorn worker and per-model locks: a single GPU should not load duplicate copies of the model or run unbounded concurrent generations. Put a queue and multiple GPU replicas behind a private load balancer when scaling.

## Run locally (GPU required for practical performance)

    docker build -t echo-voice-engine ./voice-engine
    docker run --gpus all --rm -p 8080:8080 -e ECHO_VOICE_ENGINE_TOKEN=replace-with-a-long-random-secret echo-voice-engine

Check GET http://localhost:8080/health. Model weights are downloaded on first startup and cached in the container volume; mount /models persistently in production.

## Production requirements

1. Deploy this container on a GPU host with persistent model cache and HTTPS.
2. Generate a unique high-entropy ECHO_VOICE_ENGINE_TOKEN; store it only in the private service and the Cloudflare Worker secret store. Never put it in index.html, browser JavaScript, or Git.
3. Configure the Worker to proxy authenticated voice requests to this service. The Worker integration is a separate deployment step and must use request-scoped streaming, strict timeouts, request-size limits and no prompt/audio logging.
4. Do not expose the engine directly to browsers. Keep it behind the Worker or a private network.
5. Verify provider license, GPU compatibility, cold-start time, first-audio latency, ASR accuracy and concurrent-session capacity before production traffic.

## Important limits

- This is an initial self-hosted engine scaffold, not a trained-from-scratch ECHO foundation model.
- The model weights are not stored in this repository.
- No GPU host, endpoint, billing account or production secret is configured by this commit.
- The stream endpoint emits sentence audio chunks as NDJSON, not a raw WebRTC duplex stream. The browser/Worker adapter must decode and queue chunks.
- GPU cost depends on host, region, uptime and concurrency. No free always-on GPU capacity is assumed.
