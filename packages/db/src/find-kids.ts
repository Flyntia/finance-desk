// Usage (web app stopped, worker running): WORKER_TOKEN=... npm run kid:find
// Looks for the official KIDs on the issuers' public product pages, adds them to the watched sources, then downloads,
// reads and attaches the new ones to their product right away (the running app does the same once a day).
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { basename, join, resolve } from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { checkSource, dueSources, findOfficialKids, ingestProductDocument, migrate, recordCheck, registerOfficialKids, withTenant, KID_PREFIX, DOC_PREFIX, type ExtractionResult, type SqlClient } from "./index.ts";
import { assertServerStopped } from "./local.ts";
assertServerStopped();

const ROOT = resolve(import.meta.dirname, "../../../.data");
const token = process.env.WORKER_TOKEN ?? "";
if (token.length < 32) { console.error("Imposta WORKER_TOKEN (vedi apps/web/.env.local)."); process.exit(1); }

console.log("Cerco i KID ufficiali sui siti degli emittenti…");
const { found, errors } = await findOfficialKids({ fetch });
for (const e of errors) console.log(`! ${e}`);
const db = new PGlite(join(ROOT, "pglite")) as unknown as SqlClient & { close(): Promise<void> };
await migrate(db);
const me = (await db.query<{ user_id: string; organization_id: string }>(
  "SELECT m.user_id, m.organization_id FROM memberships m JOIN users u ON u.id = m.user_id WHERE m.role = 'owner' AND u.auth_subject IS NOT NULL ORDER BY m.organization_id LIMIT 1")).rows[0];
if (!me) { console.error("Account del titolare non collegato."); process.exit(1); }
const who = { userId: me.user_id, organizationId: me.organization_id, role: "owner" as const };
const reg = await registerOfficialKids(db, me.organization_id, found);
console.log(`${found.filter((f) => f.kind === "kid").length} KID e ${found.filter((f) => f.kind === "doc").length} altri documenti ufficiali trovati, ${reg.watched} collegati a un prodotto (${reg.added} nuovi).`);
for (const t of reg.unmatched) console.log(`  nessun prodotto con questo nome nel catalogo: ${t}`);

const ingestPdf = async (productId: string, filename: string, bytes: Uint8Array) => {
  const res = await fetch("http://127.0.0.1:8765/extract", { method: "POST", headers: { "content-type": "application/pdf", "x-worker-token": token }, body: bytes, signal: AbortSignal.timeout(120_000) });
  if (!res.ok) throw new Error(`lettore: ${res.status}`);
  const x = (await res.json()) as ExtractionResult;
  const sha = createHash("sha256").update(bytes).digest("hex");
  if (x.sha256 !== sha) throw new Error("impronta del file diversa");
  const key = `${me.organization_id}/${sha}.pdf`;
  const path = join(ROOT, "files", key);
  if (!existsSync(path)) { mkdirSync(join(path, ".."), { recursive: true }); writeFileSync(path, bytes); }
  const r = await withTenant(db, who, (d) => ingestProductDocument(d, { productId, filename, storageKey: key, extraction: x }));
  console.log(`  ${r.duplicate ? "già presente" : "✓ caricato"}: ${filename} (${x.facts.length} dati letti)`);
};
const due = (await dueSources(db, me.organization_id, 0, 500)).filter((s) => s.url.endsWith(".pdf"));
const titles = new Map((await db.query<{ url: string; title: string }>("SELECT url, title FROM source_watch WHERE organization_id = $1 AND (title LIKE $2 OR title LIKE $3)", [me.organization_id, `${KID_PREFIX}%`, `${DOC_PREFIX}%`])).rows.map((r) => [r.url, r.title]));
for (const s of due.filter((x) => titles.has(x.url))) {
  console.log(titles.get(s.url));
  const r = await checkSource(s, { fetch, ingestPdf: async (pid, _f, bytes) => ingestPdf(pid, decodeURIComponent(basename(new URL(s.url).pathname)), bytes) });
  await recordCheck(db, s, r);
  if (r.status !== "ok") console.log(`  ✗ ${r.status}`);
  await new Promise((ok) => setTimeout(ok, 1500));
}
await db.close();
