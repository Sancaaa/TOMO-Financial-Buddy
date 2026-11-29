# --- Stage 1: build web PWA ---
FROM node:20-slim AS web
WORKDIR /web
COPY web/package.json web/package-lock.json ./
RUN npm ci
COPY web/ ./
RUN npm run build

# --- Stage 2: backend + web statis ---
FROM python:3.12-slim

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    STATIC_DIR=/app/web

WORKDIR /app

COPY backend/requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt

COPY backend/app ./app
COPY backend/migrations ./migrations
COPY backend/scripts ./scripts
COPY --from=web /web/dist ./web

# Run as a non-root user (S7); /data holds tomo.db, receipts and backups.
RUN adduser --disabled-password --gecos "" tomo \
    && mkdir -p /data/receipts /data/backups \
    && chown -R tomo:tomo /app /data
USER tomo

EXPOSE 8000

# One worker only (the scheduler and SQLite writes assume it). --proxy-headers makes
# request.client.host the real client from X-Forwarded-For, but only when the sender
# is in FORWARDED_ALLOW_IPS (set in docker-compose.yml, default 127.0.0.1).
CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8000", "--proxy-headers"]
