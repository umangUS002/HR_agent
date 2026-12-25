FROM python:3.12-slim

WORKDIR /app

# Install CPU-only PyTorch first to keep the image compact (no CUDA bloat)
RUN pip install --no-cache-dir torch --index-url https://download.pytorch.org/whl/cpu

COPY requirements.txt .
RUN pip install --no-cache-dir --retries 5 --timeout 60 -r requirements.txt

# Separate cached layer; install wheel directly from GitHub Releases to bypass raw.githubusercontent.com SSL drops
RUN pip install --no-cache-dir --retries 5 --timeout 60 \
    https://github.com/explosion/spacy-models/releases/download/en_core_web_sm-3.8.0/en_core_web_sm-3.8.0-py3-none-any.whl

COPY app ./app

EXPOSE 8000

CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8000"]
