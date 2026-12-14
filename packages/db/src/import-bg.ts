// Usage (app stopped): npm run import:bg -- <path to kb.js> [organization id]
// Reads the legacy file at run time and writes only to the local database. Never commit kb.js or its content.
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import vm from "node:vm";
import { PGlite } from "@electric-sql/pglite";
import { importLegacy, migrate, type LegacyImport, type SqlClient } from "./index.ts";
import { assertServerStopped, DATA_DIR } from "./local.ts";
assertServerStopped();

const [file, orgArg] = process.argv.slice(2);
if (!file) { console.error("Uso: import-bg.ts <kb.js> [organization id]"); process.exit(1); }
if (process.env.DATABASE_URL) { console.error("Solo database locale."); process.exit(1); }

const ctx: Record<string, unknown> = {};
vm.createContext(ctx);
vm.runInContext(`${readFileSync(file, "utf8")}\n;globalThis.__kb = { SRC, CATS, P, BANCA, PAC_HOUSES, PAC_ASSETS };`, ctx, { timeout: 5000 });
const kb = ctx.__kb as {
  SRC: Record<string, [string, string]>; CATS: Record<string, { n: string }>;
  P: Record<string, unknown>[]; BANCA: { areas: Record<string, unknown>[] };
  PAC_HOUSES: Record<string, unknown>[]; PAC_ASSETS: Record<string, unknown>[];
};
// Answers to the clients' questions ("dom"), written for the owner and kept beside the database (never committed).
const answersFile = resolve(DATA_DIR, "faq-answers.json");
const ANSWERS: Record<string, string[]> = existsSync(answersFile) ? JSON.parse(readFileSync(answersFile, "utf8")) : {};

/** Questions become question + answer pairs; study cards become { q, a, spiegazione, esempio } (wrong options dropped). */
function shapeProduct(c: Record<string, unknown>, answers: string[]): Record<string, unknown> {
  const out: Record<string, unknown> = { ...c };
  if (Array.isArray(c.dom)) out.dom = (c.dom as string[]).map((q, i) => ({ q, a: answers[i] ?? "" }));
  if (Array.isArray(c.cards)) out.cards = (c.cards as unknown[][]).map((r) => ({ q: r[0], a: r[1], spiegazione: r[4] ?? "", esempio: r[5] ?? "" }));
  return out;
}

const data: LegacyImport = {
  categories: Object.fromEntries(Object.entries(kb.CATS).map(([k, v]) => [k, v.n])),
  products: kb.P.map((p) => {
    const { id, cat, name, ...rest } = p;
    return { key: String(id), name: String(name), category: String(cat), content: shapeProduct(rest, ANSWERS[String(id)] ?? []) };
  }),
  others: [
    ...kb.BANCA.areas.map((a) => ({ kind: "bank_area" as const, key: String(a.id), title: String(a.n), content: a })),
    ...kb.PAC_HOUSES.map((h) => ({ kind: "pac_house" as const, key: String(h.id), title: String(h.n), content: h })),
    ...kb.PAC_ASSETS.map((h) => ({ kind: "pac_asset" as const, key: String(h.id), title: String(h.n), content: h })),
    ...Object.entries(kb.SRC).map(([k, v]) => ({ kind: "source" as const, key: k, title: v[0], content: { titolo: v[0], link: v[1] } })),
  ],
};
const db = new PGlite(resolve(import.meta.dirname, "../../../.data/pglite"));
await migrate(db as unknown as SqlClient);
const org = orgArg ?? (await db.query<{ id: string }>(
  "SELECT m.organization_id AS id FROM memberships m JOIN users u ON u.id = m.user_id WHERE m.role = 'owner' AND u.auth_subject IS NOT NULL ORDER BY m.organization_id LIMIT 1")).rows[0]?.id;
if (!org) { console.error("Studio non trovato: indica l'id dello studio."); process.exit(1); }
const n = await importLegacy(db as unknown as SqlClient, org, data);
console.log(`Import completato: ${n.products} prodotti, ${n.others} altre schede (aree banca, PAC, fonti).`);
await db.close();
