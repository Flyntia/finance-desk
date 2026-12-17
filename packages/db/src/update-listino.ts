// Usage (web app stopped, worker running): WORKER_TOKEN=... npm run listino:aggiorna
// Downloads the official reports of the management companies not read yet and stores the NAV of every share class.
// The running app does the same once a day; this command is for the first fill.
import { join, resolve } from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { findFundReports, migrate, saveFundReport, unreadFundReports, SYNC_UA, type ParsedReport, type SqlClient } from "./index.ts";
import { assertServerStopped } from "./local.ts";
assertServerStopped();

const ROOT = resolve(import.meta.dirname, "../../../.data");
const token = process.env.WORKER_TOKEN ?? "";
if (token.length < 32) { console.error("Imposta WORKER_TOKEN (vedi apps/web/.env.local)."); process.exit(1); }
const { urls, errors } = await findFundReports({ fetch });
for (const e of errors) console.log(`! ${e}`);
console.log(`${urls.length} relazioni ufficiali trovate.`);
const db = new PGlite(join(ROOT, "pglite")) as unknown as SqlClient & { close(): Promise<void> };
await migrate(db);
const orgs = (await db.query<{ organization_id: string }>("SELECT DISTINCT organization_id FROM memberships WHERE role = 'owner'")).rows;
for (const { organization_id: org } of orgs) {
  for (const url of await unreadFundReports(db, org, urls)) {
    console.log(`Scarico ${url}…`);
    const res = await fetch(url, { headers: { "user-agent": SYNC_UA }, redirect: "follow", signal: AbortSignal.timeout(5 * 60_000) });
    if (!res.ok) { console.log(`  ✗ ${res.status}`); continue; }
    const bytes = new Uint8Array(await res.arrayBuffer());
    console.log(`  leggo ${(bytes.length / 1e6).toFixed(1)} MB (qualche minuto)…`);
    const w = await fetch("http://127.0.0.1:8765/fund-report", { method: "POST", headers: { "content-type": "application/pdf", "x-worker-token": token }, body: bytes, signal: AbortSignal.timeout(20 * 60_000) });
    if (!w.ok) { console.log(`  ✗ lettore: ${w.status}`); continue; }
    const parsed = (await w.json()) as ParsedReport;
    const n = await saveFundReport(db, org, url, parsed);
    console.log(`  ✓ ${parsed.classes.length} classi, ${n} valori della quota`);
  }
}
await db.close();
