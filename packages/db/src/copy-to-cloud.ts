// Copies the local database (.data/pglite) and its files to the online database, WITHOUT client data.
// Usage (web app stopped):  DATABASE_URL=... npm run cloud:copia --workspace @finance-desk/db
// Trial into a new, empty local folder:  npm run cloud:copia --workspace @finance-desk/db -- --prova /percorso/cartella
// Rows that belong to clients, or point to rows not copied, are left out; so are logs, sessions and invitations.
// Users without an account in the online sign-in service are copied as inactive (they cannot sign in).
import { readFileSync, existsSync } from "node:fs";
import { join, resolve } from "node:path";
import { PGlite } from "@electric-sql/pglite";
import pg from "pg";
import { migrate, type SqlClient } from "./index.ts";
import { assertServerStopped } from "./local.ts";
assertServerStopped();

const ROOT = resolve(import.meta.dirname, "../../../.data");
const SKIP = new Set(["schema_migrations", "clients", "client_preferences", "client_segments", "client_segment_members", "client_interactions",
  "client_assignments", "communication_events", "opportunity_client_matches", "portfolios", "portfolio_holdings", "advisory_sessions",
  "ai_activity", "audit_events", "user_sessions", "invitations", "academy_progress", "stored_files", "app_status"]);
const KEY_RE = /[0-9a-f]{8}-[0-9a-f-]{27}\/[0-9a-f]{64}\.(?:pdf|png|jpg)/g;

const trial = process.argv.includes("--prova");
const trialDir = trial ? process.argv[process.argv.indexOf("--prova") + 1] : undefined;
if (trial && (!trialDir || existsSync(trialDir))) { console.error("Indica una cartella nuova che non esiste ancora."); process.exit(1); }
if (!trial && !process.env.DATABASE_URL) { console.error("Imposta DATABASE_URL (database online) oppure usa --prova <cartella>."); process.exit(1); }

const src = new PGlite(join(ROOT, "pglite")) as unknown as SqlClient & { close(): Promise<void> };
let dst: SqlClient, closeDst: () => Promise<void>;
if (trial) {
  const lite = new PGlite(trialDir!);
  dst = lite as unknown as SqlClient; closeDst = () => lite.close();
} else {
  const c = new pg.Client({ connectionString: process.env.DATABASE_URL });
  await c.connect();
  dst = { query: async <R,>(s: string, p?: unknown[]) => (await c.query(s, p)) as unknown as { rows: R[] }, exec: (s: string) => c.query(s) };
  closeDst = () => c.end();
}

try {
  await migrate(src);
  await migrate(dst);
  const already = (await dst.query<{ n: number }>("SELECT count(*)::int AS n FROM organizations")).rows[0]!.n;
  if (already) throw new Error("Il database online contiene già dati: copia annullata per non sovrascrivere nulla.");

  // Accounts that exist in the online sign-in service (Supabase); in a trial every local account counts.
  let realSubjects: Set<string> | null = null;
  try { realSubjects = new Set((await dst.query<{ id: string }>("SELECT id::text FROM auth.users")).rows.map((r) => r.id)); } catch { realSubjects = null; }

  const tables = (await src.query<{ t: string }>("SELECT tablename AS t FROM pg_tables WHERE schemaname = 'public' ORDER BY tablename")).rows.map((r) => r.t).filter((t) => !SKIP.has(t));
  const fks = (await src.query<{ t: string; col: string; ref: string }>(
    `SELECT c.conrelid::regclass::text AS t, a.attname AS col, c.confrelid::regclass::text AS ref
       FROM pg_constraint c JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = c.conkey[1]
      WHERE c.contype = 'f' AND array_length(c.conkey, 1) = 1 AND c.connamespace = 'public'::regnamespace`)).rows;
  // Dependency order: referenced tables first.
  const order: string[] = [], seen = new Set<string>();
  const visit = (t: string, path: Set<string>) => {
    if (seen.has(t) || path.has(t)) return;
    path.add(t);
    for (const f of fks.filter((f) => f.t === t && f.ref !== t)) if (tables.includes(f.ref)) visit(f.ref, path);
    seen.add(t); order.push(t);
  };
  for (const t of tables) visit(t, new Set());

  const copied = new Map<string, Set<string>>(); // table -> ids copied
  const keys = new Set<string>();
  await dst.exec("BEGIN");
  await dst.exec("SET LOCAL session_replication_role = replica"); // the guards and audit triggers are for live use
  for (const t of order) {
    let rows = (await src.query<Record<string, unknown>>(`SELECT * FROM ${t}`)).rows;
    const myFks = fks.filter((f) => f.t === t);
    rows = rows.filter((r) => myFks.every((f) => {
      const v = r[f.col];
      if (v == null) return true;
      if (SKIP.has(f.ref)) return false; // points to client data
      const ids = copied.get(f.ref);
      return !ids || ids.has(String(v)) || f.ref === t;
    }));
    if (t === "users") rows = rows.map((r) => (realSubjects && !realSubjects.has(String(r.auth_subject)) ? { ...r, auth_subject: null, is_active: false } : r));
    if (!rows.length) { copied.set(t, new Set()); continue; }
    const cols = Object.keys(rows[0]!);
    for (let i = 0; i < rows.length; i += 200) {
      const chunk = rows.slice(i, i + 200), params: unknown[] = [];
      const values = chunk.map((r) => `(${cols.map((c) => {
        const v = r[c];
        params.push(v instanceof Uint8Array ? Buffer.from(v) : v !== null && typeof v === "object" && !(v instanceof Date) && !Array.isArray(v) ? JSON.stringify(v) : v);
        return `$${params.length}`;
      }).join(",")})`).join(",");
      await dst.query(`INSERT INTO ${t} (${cols.map((c) => `"${c}"`).join(",")}) VALUES ${values}`, params);
    }
    copied.set(t, new Set(rows.map((r) => String(r.id ?? ""))));
    for (const r of rows) for (const v of Object.values(r)) if (typeof v === "string") for (const m of v.match(KEY_RE) ?? []) keys.add(m);
    console.log(`${t}: ${rows.length}`);
  }
  let files = 0;
  for (const k of keys) {
    const p = join(ROOT, "files", k);
    if (!existsSync(p)) continue;
    await dst.query("INSERT INTO stored_files (key, bytes) VALUES ($1, $2) ON CONFLICT (key) DO NOTHING", [k, readFileSync(p)]);
    files++;
  }
  await dst.exec("COMMIT");
  console.log(`File copiati: ${files}. Copia completata (nessun dato dei clienti).`);
} catch (e) {
  await dst.exec("ROLLBACK").catch(() => {});
  console.error(`Copia non riuscita: ${(e as Error).message}`);
  process.exitCode = 1;
} finally {
  await src.close(); await closeDst();
}
