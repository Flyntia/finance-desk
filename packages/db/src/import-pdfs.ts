// Usage (web app stopped, worker running): npm run import:pdfs -- <folder> [<folder> ...]
// Sends each PDF to the local worker, matches it to a product by name (or creates one), stores the file and
// its machine-extracted facts. Facts stay "machine_extracted" until reviewed. Same file twice = skipped.
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, readdirSync, writeFileSync, existsSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { createProduct, ingestProductDocument, migrate, withTenant, type ExtractionResult, type SqlClient } from "./index.ts";
import { assertServerStopped } from "./local.ts";
assertServerStopped();

const ROOT = resolve(import.meta.dirname, "../../../.data");
const token = process.env.WORKER_TOKEN ?? "";
const folders = process.argv.slice(2);
if (!folders.length || token.length < 32) { console.error("Uso: import-pdfs.ts <cartella>...  (WORKER_TOKEN impostato)"); process.exit(1); }

const norm = (s: string) => s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "")
  .replace(/\.pdf$/, "").replace(/[_+\-.]/g, " ").replace(/\b(kid|copy|ok|clean|pdf|informativa|folgio|foglio|1)\b/g, " ")
  .replace(/\s+/g, " ").trim();
const words = (s: string) => new Set(norm(s).split(" ").filter((w) => w.length > 1));
function score(a: string, b: string) {
  const A = words(a), B = words(b);
  if (!A.size || !B.size) return 0;
  let n = 0; for (const w of A) if (B.has(w)) n++;
  return n / Math.min(A.size, B.size);
}

const db = new PGlite(join(ROOT, "pglite")) as unknown as SqlClient & { close(): Promise<void>; query: SqlClient["query"] };
await migrate(db);
const me = (await db.query<{ user_id: string; organization_id: string }>(
  "SELECT m.user_id, m.organization_id FROM memberships m JOIN users u ON u.id = m.user_id WHERE m.role = 'owner' AND u.auth_subject IS NOT NULL ORDER BY m.organization_id LIMIT 1")).rows[0];
if (!me) { console.error("Account del titolare non collegato."); process.exit(1); }
const who = { userId: me.user_id, organizationId: me.organization_id, role: "owner" as const };

for (const folder of folders) {
  const category = basename(folder);
  const all: string[] = [];
  const walk = (d: string) => { for (const e of readdirSync(d, { withFileTypes: true })) { if (e.isDirectory()) walk(join(d, e.name)); else if (e.name.toLowerCase().endsWith(".pdf")) all.push(join(d, e.name)); } };
  walk(folder);
  for (const full of all.sort()) {
    const sub = dirname(full) === folder ? "" : basename(dirname(full));
    const f = sub ? `${sub}/${basename(full)}` : basename(full);
    const hint = /^(note|appunti)$/i.test(sub) ? basename(full) : sub || basename(full);
    const bytes = readFileSync(full);
    const sha = createHash("sha256").update(bytes).digest("hex");
    let x: ExtractionResult;
    try {
      const res = await fetch("http://127.0.0.1:8765/extract", { method: "POST", headers: { "content-type": "application/pdf", "x-worker-token": token }, body: bytes, signal: AbortSignal.timeout(120_000) });
      if (!res.ok) { console.log(`✗ ${f}: rifiutato dal lettore (${res.status})`); continue; }
      x = (await res.json()) as ExtractionResult;
    } catch (e) { console.log(`✗ ${f}: ${(e as Error).message}`); continue; }
    const r = await withTenant(db, who, async (d) => {
      const products = (await d.query<{ id: string; name: string }>("SELECT id, name FROM products WHERE organization_id = app_current_org_id()")).rows;
      const best = products.map((p) => ({ p, s: score(hint, p.name) })).sort((a, b) => b.s - a.s)[0];
      const name = norm(hint).replace(/\b\w/g, (c) => c.toUpperCase());
      const productId = best && best.s >= 0.6 ? best.p.id : await createProduct(d, name.slice(0, 120) || f, "Banca Generali", category);
      const key = `${me.organization_id}/${sha}.pdf`;
      const path = join(ROOT, "files", key);
      if (!existsSync(path)) { mkdirSync(join(path, ".."), { recursive: true }); writeFileSync(path, bytes); }
      const out = await ingestProductDocument(d, { productId, filename: basename(full), storageKey: key, extraction: x });
      return { ...out, product: best && best.s >= 0.6 ? best.p.name : `${name} (nuovo)` };
    });
    console.log(`${r.duplicate ? "=" : "✓"} ${f} → ${r.product}${r.duplicate ? " (già presente)" : `, ${x.page_count} pag., ${x.facts.length} dati estratti`}`);
  }
}
await db.close();
