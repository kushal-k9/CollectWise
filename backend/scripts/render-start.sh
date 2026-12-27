#!/bin/sh
# Start command for the Render web service (see backend/render.yaml).
set -e

alembic upgrade head

# Render's free plan has no background workers, so the ARQ worker can share this container.
if [ "${RUN_WORKER_IN_WEB:-false}" = "true" ]; then
    arq app.workers.settings.WorkerSettings &
fi

exec uvicorn app.main:app --host 0.0.0.0 --port "${PORT:-8000}" --proxy-headers --forwarded-allow-ips='*'
