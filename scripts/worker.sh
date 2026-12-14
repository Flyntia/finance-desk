#!/usr/bin/env bash
# Development: starts the document worker on 127.0.0.1:8765 with the token from apps/web/.env.local.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
ENV="$ROOT/apps/web/.env.local"
TOKEN="$(grep -E '^WORKER_TOKEN=' "$ENV" 2>/dev/null | cut -d= -f2- || true)"
if [ ${#TOKEN} -lt 32 ]; then
  TOKEN="$(head -c 32 /dev/urandom | od -An -tx1 | tr -d ' \n')"
  printf '\n# Local secret shared by the web app and the document worker (never commit)\nWORKER_TOKEN=%s\n' "$TOKEN" >> "$ENV"
  echo "Created a new WORKER_TOKEN in apps/web/.env.local (restart the web app to pick it up)."
fi
cd "$ROOT/apps/api"
WORKER_TOKEN="$TOKEN" exec .venv/bin/python -m uvicorn app.main:app --host 127.0.0.1 --port 8765
