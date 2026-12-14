# Finance Desk — Claude Code project instructions

## Read first
- `docs/brief/MASTER_BUILD_BRIEF_IT.md` (specification), `docs/IMPLEMENTATION_PLAN.md` (milestones),
  `docs/DECISIONS.md`, `docs/SECURITY_AND_DATA_GOVERNANCE.md`, all of `db/migrations/`.

## Commands
- `npm run check` — the quality gate. Must pass before claiming anything is done.
- `npm run test` · `npm run lint` · `npm run typecheck` · `npm run build`
- `npm run db:reset` — local embedded PostgreSQL (PGlite in `.data/`) + synthetic seed.
- Python worker: `apps/api/.venv/bin/python -m pytest -q` (from `apps/api`).

## Conventions
- Monorepo with npm workspaces: `apps/web`, `packages/engine`, `packages/db`; Python in `apps/api`.
- New schema changes = new numbered file in `db/migrations/`. Never edit an applied migration
  (the runner rejects checksum changes). Every new tenant table needs RLS + a test in `packages/db/test`.
- Tenant access goes through `asUser()` semantics: set `app.user_id` / `app.organization_id` from the
  verified session, `SET LOCAL ROLE finance_desk_app`, one transaction.
- Financial maths only in `packages/engine`: pure functions returning `Explained<T>` (value, formula,
  inputs, assumptions, limits). Golden values must be computed independently, never copied from the code.
- UI copy in Italian. No button may look functional if it is not.

## Rules
- Never use real client personal data in development, tests, screenshots or seed files.
- Legacy BG PRODOTTI `kb.js` (partly confidential sources): on 14/12/2026 the owner authorized importing its content
  into Finance Desk (private app among advisors, see DECISIONS D-25). Import only via a script that reads it at runtime:
  never commit kb.js or its content, never use it in tests/fixtures, never cite it as a source in client PDFs or publish it.
- Never commit secrets, API keys, credentials, tokens, private keys or `.env`.
- Do not claim a feature is complete unless it is implemented and tested.
- Enforce server-side authorization on every tenant-owned resource; never trust org IDs or roles from the browser.
- Keep financial calculations deterministic and separate from AI-generated text.
- Cite source document/version/page for material product facts; mark extracted facts unverified until reviewed.
- Never scrape sources contrary to access controls or terms.
- Never automatically contact clients, recommend products, assess suitability or execute orders.
- Ask before paid service activation, production deployment, real-data migration or irreversible action.
- Update README, docs and CHANGELOG when behavior or architecture changes.
