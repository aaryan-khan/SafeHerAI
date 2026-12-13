#!/usr/bin/env bash
# Starts the SafeHerAI AI service on this computer only (127.0.0.1:8000).
# Run from anywhere:   bash ai-service/run.sh
# It reads ONLY AI_SERVICE_TOKEN from the root .env (no other secrets), and never prints it.
set -euo pipefail
cd "$(dirname "$0")"

if [ ! -x .venv/bin/uvicorn ]; then
  echo "The Python environment is missing. Set it up first (see ai-service/README.md)." >&2
  exit 1
fi

AI_SERVICE_TOKEN="$(grep -E '^AI_SERVICE_TOKEN=' ../.env 2>/dev/null | tail -1 | cut -d= -f2- || true)"
if [ -z "$AI_SERVICE_TOKEN" ]; then
  echo "AI_SERVICE_TOKEN is not in the root .env. See ai-service/README.md." >&2
  exit 1
fi
export AI_SERVICE_TOKEN

exec .venv/bin/uvicorn app.main:app --host 127.0.0.1 --port "${AI_SERVICE_PORT:-8000}"
