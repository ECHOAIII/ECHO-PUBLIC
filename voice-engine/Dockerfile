FROM nvidia/cuda:12.1.1-cudnn8-runtime-ubuntu22.04

ENV DEBIAN_FRONTEND=noninteractive \
    PYTHONUNBUFFERED=1 \
    PIP_NO_CACHE_DIR=1 \
    HF_HOME=/models/huggingface \
    VOICE_ENABLE_TTS=true \
    VOICE_ENABLE_ASR=true

RUN apt-get update && apt-get install -y --no-install-recommends \
    python3.10 python3-pip python3.10-venv git ffmpeg libsndfile1 \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app
COPY requirements.txt .

RUN python3 -m pip install --upgrade pip setuptools wheel \
    && python3 -m pip install torch==2.5.1 torchaudio==2.5.1 \
       --index-url https://download.pytorch.org/whl/cu121 \
    && python3 -m pip install -r requirements.txt --no-deps \
    && python3 -m pip install "qwen-asr>=0.0.6" huggingface_hub \
    && python3 -m pip install git+https://github.com/k2-fsa/OmniVoice.git

COPY app.py .
EXPOSE 8080
CMD ["python3", "-m", "uvicorn", "app:app", "--host", "0.0.0.0", "--port", "8080", "--workers", "1"]
