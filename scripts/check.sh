#!/usr/bin/env bash
# Finance Desk — single quality gate: `npm run check`.
# Runs everything the Definition of Done requires that is available in M0.
set -euo pipefail
cd "$(dirname "$0")/.."
export NEXT_TELEMETRY_DISABLED=1
step() { printf '\n\033[1m▶ %s\033[0m\n' "$1"; }

step "Guard: no secrets, no confidential legacy content"
if git ls-files --others --cached --exclude-standard | grep -E '(^|/)(\.env|.*\.pem|.*\.key|kb\.js)$' ; then
  echo "Forbidden file tracked or untracked-but-not-ignored (secret or confidential legacy content)."; exit 1
fi
if git grep -nIE '(sk-ant-[A-Za-z0-9_-]{10,}|sk-[A-Za-z0-9]{32,}|eyJhbGciOi[A-Za-z0-9_-]{20,}|-----BEGIN [A-Z ]*PRIVATE KEY-----)' -- . ':!package-lock.json' ; then
  echo "Possible secret found."; exit 1
fi
echo "ok"

step "Lint";       npm run lint --silent
step "Typecheck";  npm run typecheck --silent
step "Local database (migrate + seed via Node)"; npm run db:reset --silent
step "Tests (engine, database isolation)"; npm run test --silent
step "Worker tests (Python)"
if [ -x apps/api/.venv/bin/python ]; then
  (cd apps/api && .venv/bin/python -m pytest -q)
else
  echo "apps/api/.venv missing: run 'python3 -m venv apps/api/.venv && apps/api/.venv/bin/pip install -r apps/api/requirements-dev.txt'"; exit 1
fi
step "KID end-to-end (worker over HTTP + database with RLS)"; bash scripts/e2e_kid.sh
step "Production build"; npm run build --silent
printf '\n\033[1;32m✔ All checks passed\033[0m\n'
