#!/usr/bin/env bash
# Starts the document worker on a free local port with a throwaway token, runs the KID end-to-end check, stops it.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
TMP="$(mktemp -d)"
PORT=$((20000 + RANDOM % 20000))
export WORKER_TOKEN="$(head -c 32 /dev/urandom | od -An -tx1 | tr -d ' \n')"
export WORKER_URL="http://127.0.0.1:$PORT"
cd "$ROOT/apps/api"
.venv/bin/python -m tests.pdfgen "$TMP/v1.pdf" v1
.venv/bin/python -m tests.pdfgen "$TMP/v2.pdf" v2
.venv/bin/python -m uvicorn app.main:app --host 127.0.0.1 --port "$PORT" --log-level warning &
PID=$!
trap 'kill $PID 2>/dev/null; rm -rf "$TMP"' EXIT
for _ in $(seq 1 50); do curl -sf "$WORKER_URL/health" >/dev/null && break; sleep 0.2; done
cd "$ROOT"
node --experimental-strip-types scripts/e2e-kid.ts "$TMP/v1.pdf" "$TMP/v2.pdf"
