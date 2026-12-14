// Usage (web app stopped, worker running): WORKER_TOKEN=... npm run reextract:kid
// Re-reads every product PDF already stored with the current KID reader and replaces only the machine-extracted facts.
// Facts reviewed by a person are kept. Files that are not KIDs end up with no machine facts.
import { existsSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { migrate, refreshMachineFacts, type ExtractionResult, type SqlClient } from "./index.ts";
import { assertServerStopped } from "./local.ts";
assertServerStopped();

const ROOT = resolve(import.meta.dirname, "../../../.data");
const token = process.env.WORKER_TOKEN ?? "";
if (token.length < 32) { console.error("Imposta WORKER_TOKEN (vedi apps/web/.env.local)."); process.exit(1); }

const db = new PGlite(join(ROOT, "pglite")) as unknown as SqlClient & { close(): Promise<void> };
await migrate(db);
const me = (await db.query<{ user_id: string; organization_id: string }>(
  "SELECT m.user_id, m.organization_id FROM memberships m JOIN users u ON u.id = m.user_id WHERE m.role = 'owner' AND u.auth_subject IS NOT NULL ORDER BY m.organization_id LIMIT 1")).rows[0];
if (!me) { console.error("Account del titolare non collegato."); process.exit(1); }
const docs = (await db.query<{ id: string; original_filename: string; storage_key: string; product: string }>(
  `SELECT d.id, d.original_filename, d.storage_key, p.name AS product FROM documents d JOIN products p ON p.id = d.product_id
    WHERE d.organization_id = $1 AND d.client_id IS NULL ORDER BY p.name, d.original_filename`, [me.organization_id])).rows;
let kids = 0, total = 0;
for (const doc of docs) {
  const path = join(ROOT, "files", doc.storage_key);
  if (!existsSync(path)) { console.log(`? ${doc.original_filename}: file non trovato`); continue; }
  const res = await fetch("http://127.0.0.1:8765/extract", { method: "POST", headers: { "content-type": "application/pdf", "x-worker-token": token },
    body: readFileSync(path), signal: AbortSignal.timeout(120_000) }).catch((e: Error) => e);
  if (res instanceof Error || !res.ok) { console.log(`✗ ${doc.original_filename}: ${res instanceof Error ? res.message : res.status}`); continue; }
  const x = (await res.json()) as ExtractionResult & { is_kid?: boolean };
  await db.exec("BEGIN");
  try {
    const r = await refreshMachineFacts(db, me.organization_id, me.user_id, doc.id, x.facts);
    await db.exec("COMMIT");
    if (x.is_kid) kids++;
    total += r.added;
    console.log(`${x.is_kid ? "KID" : "   "} ${doc.product} · ${doc.original_filename}: -${r.removed} +${r.added} ${x.facts.map((f) => `${f.key}=${f.value}`).join(", ")}`);
  } catch (e) { await db.exec("ROLLBACK"); console.log(`✗ ${doc.original_filename}: ${(e as Error).message}`); }
}
console.log(`\n${docs.length} documenti, ${kids} KID veri, ${total} dati letti (da verificare).`);
await db.close();
