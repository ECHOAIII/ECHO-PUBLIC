FROM python:3.12-slim

ENV PYTHONUNBUFFERED=1 \
    PIP_NO_CACHE_DIR=1 \
    HF_HOME=/models/huggingface \
    VOICE_ENABLE_TTS=true \
    VOICE_ENABLE_ASR=true

RUN apt-get update && apt-get install -y --no-install-recommends \
    git ffmpeg libsndfile1 \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app
COPY requirements.txt .

# Install a CUDA-enabled PyTorch wheel compatible with Python 3.12.
RUN python -m pip install --upgrade pip setuptools wheel \
    && python -m pip install torch==2.5.1 torchaudio==2.5.1 \
       --index-url https://download.pytorch.org/whl/cu121 \
    && python -m pip install -r requirements.txt --no-deps \
    && python -m pip install "qwen-asr>=0.0.6" huggingface_hub \
    && python -m pip install git+https://github.com/k2-fsa/OmniVoice.git

COPY app.py .
EXPOSE 8080
CMD ["python", "-m", "uvicorn", "app:app", "--host", "0.0.0.0", "--port", "8080", "--workers", "1"]
