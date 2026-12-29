from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
APP = (ROOT / "app.py").read_text(encoding="utf-8")
DOCKER = (ROOT / "Dockerfile").read_text(encoding="utf-8")


def test_service_contract_is_present():
    for route in ('"/health"', '"/v1/voices"', '"/v1/tts"', '"/v1/tts/stream"', '"/v1/asr"'):
        assert route in APP


def test_authentication_and_upload_limits_are_present():
    assert "hmac.compare_digest" in APP
    assert "MAX_AUDIO_BYTES" in APP
    assert "MAX_TEXT_CHARS" in APP


def test_single_gpu_worker_and_model_locking():
    assert "tts_lock" in APP and "asr_lock" in APP
    assert '"--workers", "1"' in DOCKER


def test_no_secret_is_embedded_in_source():
    assert 'ENGINE_TOKEN = os.getenv("ECHO_VOICE_ENGINE_TOKEN", "")' in APP
    assert "Bearer " not in DOCKER
