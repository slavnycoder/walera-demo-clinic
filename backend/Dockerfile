FROM python:3.14-slim AS base
ENV PYTHONUNBUFFERED=1 PYTHONDONTWRITEBYTECODE=1
WORKDIR /app
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt
COPY . .

FROM base AS test
RUN pip install --no-cache-dir -r requirements-dev.txt
CMD ["pytest"]

FROM base
# One process: every process would have a signing key of its own.
CMD ["gunicorn", "config.wsgi", "--bind=0.0.0.0:8000", "--workers=1", "--threads=16"]
