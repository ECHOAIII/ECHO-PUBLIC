from __future__ import annotations

import asyncio
import base64
import hmac
import io
import json
import os
import tempfile
import threading
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Any, Iterator

import numpy as np
import soundfile as sf
from fastapi import Depends, FastAPI, File, Header, HTTPException, UploadFile
from fastapi.responses import JSONResponse, Response, StreamingResponse
from pydantic import BaseModel, Field

MAX_TEXT_CHARS = int(os.getenv("VOICE_MAX_TEXT_CHARS", "1800"))
MAX_AUDIO_BYTES = int(os.getenv("VOICE_MAX_AUDIO_BYTES", str(20 * 1024 * 1024)))
DEFAULT_SPEAKER = os.getenv("VOICE_DEFAULT_SPEAKER", "Mohammed")
ALLOWED_SPEAKERS = {
    item.strip()
    for item in os.getenv("VOICE_ALLOWED_SPEAKERS", "Mohammed,Ahmed,Yasmin").split(",")
    if item.strip()
}
ENGINE_TOKEN = os.getenv("ECHO_VOICE_ENGINE_TOKEN", "")

tts_model: Any = None
asr_model: Any = None
tts_lock = threading.Lock()
asr_lock = threading.Lock()


def require_engine_token(authorization: str | None = Header(default=None)) -> None:
    if not ENGINE_TOKEN:
        raise HTTPException(status_code=503, detail="Voice engine authentication is not configured")
    supplied = authorization.removeprefix("Bearer ").strip() if authorization else ""
    if not hmac.compare_digest(supplied, ENGINE_TOKEN):
        raise HTTPException(status_code=401, detail="Unauthorized")


def _load_models() -> None:
    global tts_model, asr_model
    if os.getenv("VOICE_ENABLE_TTS", "true").lower() == "true":
        from voicetut_tts import VoiceTutTTS
        tts_model = VoiceTutTTS.from_pretrained(
            os.getenv("VOICE_TTS_MODEL", "mohammedaly22/VoiceTut-TTS")
        )
    if os.getenv("VOICE_ENABLE_ASR", "true").lower() == "true":
        from qwencleo_asr import QwenCleoASR
        asr_model = QwenCleoASR()


@asynccontextmanager
async def lifespan(_: FastAPI):
    await asyncio.to_thread(_load_models)
    yield


app = FastAPI(
    title="ECHO Private Voice Engine",
    version="0.1.0",
    description="Self-hosted Egyptian Arabic speech service for ECHO.",
    lifespan=lifespan,
)


class SynthesisRequest(BaseModel):
    text: str = Field(min_length=1, max_length=MAX_TEXT_CHARS)
    speaker: str = Field(default=DEFAULT_SPEAKER, min_length=1, max_length=40)
    speed: float = Field(default=1.0, ge=0.75, le=1.25)


def _speaker(value: str) -> str:
    if value not in ALLOWED_SPEAKERS:
        raise HTTPException(status_code=400, detail="Unsupported voice")
    return value


def _wav_bytes(audio: Any, sample_rate: int) -> bytes:
    if hasattr(audio, "detach"):
        audio = audio.detach().cpu().numpy()
    array = np.asarray(audio)
    if array.size == 0:
        raise ValueError("The TTS model returned an empty audio chunk")
    if array.ndim > 1 and array.shape[0] <= 2 and array.shape[-1] > array.shape[0]:
        array = array.T
    buffer = io.BytesIO()
    sf.write(buffer, array, int(sample_rate), format="WAV", subtype="PCM_16")
    return buffer.getvalue()


@app.get("/health")
def health() -> dict[str, Any]:
    return {
        "service": "ECHO Private Voice Engine",
        "version": "0.1.0",
        "status": "ready" if (tts_model is not None or asr_model is not None) else "loading_or_disabled",
        "tts_ready": tts_model is not None,
        "asr_ready": asr_model is not None,
        "models": {
            "tts": os.getenv("VOICE_TTS_MODEL", "mohammedaly22/VoiceTut-TTS"),
            "asr": os.getenv("VOICE_ASR_MODEL", "mohammedaly22/QwenCleo-ASR"),
        },
    }


@app.get("/v1/voices", dependencies=[Depends(require_engine_token)])
def voices() -> dict[str, Any]:
    return {
        "default": DEFAULT_SPEAKER,
        "voices": sorted(ALLOWED_SPEAKERS),
        "language": ["ar-EG", "ar", "en"],
    }


@app.post("/v1/tts", dependencies=[Depends(require_engine_token)])
def synthesize(payload: SynthesisRequest) -> Response:
    if tts_model is None:
        raise HTTPException(status_code=503, detail="TTS model is not ready")
    speaker = _speaker(payload.speaker)
    try:
        with tts_lock:
            audio_path = tempfile.NamedTemporaryFile(suffix=".wav", delete=False)
            audio_path.close()
            try:
                tts_model.synthesize(
                    payload.text,
                    speaker=speaker,
                    speed=payload.speed,
                    output=audio_path.name,
                )
                audio = Path(audio_path.name).read_bytes()
            finally:
                Path(audio_path.name).unlink(missing_ok=True)
        if not audio:
            raise ValueError("Empty audio result")
        return Response(
            content=audio,
            media_type="audio/wav",
            headers={"Cache-Control": "no-store", "X-ECHO-Voice-Engine": "voicetut"},
        )
    except HTTPException:
        raise
    except Exception as exc:
        raise HTTPException(status_code=502, detail="TTS synthesis failed") from exc


@app.post("/v1/tts/stream", dependencies=[Depends(require_engine_token)])
def synthesize_stream(payload: SynthesisRequest) -> StreamingResponse:
    if tts_model is None:
        raise HTTPException(status_code=503, detail="TTS model is not ready")
    speaker = _speaker(payload.speaker)

    def events() -> Iterator[bytes]:
        sequence = 0
        try:
            with tts_lock:
                for sample_rate, audio_chunk in tts_model.stream(payload.text, speaker=speaker):
                    wav = _wav_bytes(audio_chunk, sample_rate)
                    event = {
                        "type": "audio",
                        "sequence": sequence,
                        "sample_rate": int(sample_rate),
                        "mime_type": "audio/wav",
                        "audio_base64": base64.b64encode(wav).decode("ascii"),
                    }
                    yield (json.dumps(event, ensure_ascii=False) + "\n").encode("utf-8")
                    sequence += 1
            yield (json.dumps({"type": "done", "chunks": sequence}) + "\n").encode("utf-8")
        except Exception:
            yield (json.dumps({"type": "error", "code": "TTS_STREAM_FAILED"}) + "\n").encode("utf-8")

    return StreamingResponse(
        events(),
        media_type="application/x-ndjson",
        headers={"Cache-Control": "no-store", "X-Accel-Buffering": "no"},
    )


@app.post("/v1/asr", dependencies=[Depends(require_engine_token)])
async def transcribe(file: UploadFile = File(...)) -> JSONResponse:
    if asr_model is None:
        raise HTTPException(status_code=503, detail="ASR model is not ready")
    if not file.content_type or not (
        file.content_type.startswith("audio/") or file.content_type == "application/octet-stream"
    ):
        raise HTTPException(status_code=415, detail="An audio file is required")

    data = await file.read(MAX_AUDIO_BYTES + 1)
    if not data or len(data) > MAX_AUDIO_BYTES:
        raise HTTPException(status_code=413, detail="Audio is empty or exceeds the size limit")

    suffix = Path(file.filename or "speech.wav").suffix[:10] or ".wav"
    temp_path: str | None = None
    try:
        with tempfile.NamedTemporaryFile(suffix=suffix, delete=False) as temp:
            temp.write(data)
            temp_path = temp.name
        def run_asr() -> str:
            with asr_lock:
                result = asr_model.transcribe(temp_path, normalize=True)
            return str(getattr(result, "text", result))
        text = await asyncio.to_thread(run_asr)
        return JSONResponse({"text": text, "language": "ar-EG", "engine": "qwencleo"})
    except Exception as exc:
        raise HTTPException(status_code=502, detail="Speech recognition failed") from exc
    finally:
        if temp_path:
            Path(temp_path).unlink(missing_ok=True)
