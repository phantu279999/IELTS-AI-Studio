FROM python:3.12-slim

WORKDIR /app

ENV HOME=/home/learner
ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1

RUN apt-get update && apt-get install -y --no-install-recommends fonts-dejavu-core espeak-ng poppler-utils tesseract-ocr tesseract-ocr-eng ffmpeg && rm -rf /var/lib/apt/lists/*

COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt

COPY . .

RUN useradd --create-home --uid 10001 learner && mkdir -p /app/storage/audio /app/storage/tts && chown -R learner:learner /app/storage
EXPOSE 8000

CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8000"]
