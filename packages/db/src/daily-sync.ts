// Daily automatic update for the online app (run by GitHub Actions, see .github/workflows/aggiornamento.yml):
// public sources, official KIDs, fund price list and market data, written to the online database.
// Needs DATABASE_URL and the document reader (apps/api) running with WORKER_TOKEN. Prints counts only.
import pg from "pg";
import { migrate, putStoredFile, runFullSync, type ExtractionResult, type ParsedReport, type SqlClient } from "./index.ts";

const url = process.env.DATABASE_URL, token = process.env.WORKER_TOKEN ?? "", worker = process.env.WORKER_URL ?? "http://127.0.0.1:8765";
if (!url) { console.error("DATABASE_URL mancante."); process.exit(1); }
if (token.length < 32) { console.error("WORKER_TOKEN mancante."); process.exit(1); }
const pool = new pg.Pool({ connectionString: url, max: 3 });
const withDb = async <T,>(fn: (db: SqlClient) => Promise<T>): Promise<T> => {
  const c = await pool.connect();
  try {
    return await fn({ query: async <R,>(s: string, p?: unknown[]) => (await c.query(s, p)) as unknown as { rows: R[] }, exec: (s: string) => c.query(s) });
  } finally { c.release(); }
};
const post = async <T,>(path: string, bytes: Uint8Array, ms: number): Promise<T> => {
  const r = await fetch(`${worker}${path}`, { method: "POST", headers: { "content-type": "application/pdf", "x-worker-token": token }, body: Buffer.from(bytes), signal: AbortSignal.timeout(ms) });
  if (!r.ok) throw new Error(`lettore: ${r.status}`);
  return (await r.json()) as T;
};
try {
  const applied = await withDb((db) => migrate(db));
  if (applied.length) console.log(`Aggiornamenti del database applicati: ${applied.length}`);
  const s = await runFullSync({
    withDb,
    saveFile: (key, bytes) => withDb((db) => putStoredFile(db, key, bytes)),
    storageKeyFor: (org, sha) => `${org}/${sha}.pdf`,
    extractPdf: (b) => post<ExtractionResult>("/extract", b, 120_000),
    readFundReport: (b) => post<ParsedReport>("/fund-report", b, 30 * 60_000),
    log: (m) => console.log(`- ${m}`),
    pauseMs: 800,
  });
  console.log(`Fatto: ${s.sources} fonti controllate, ${s.changed} cambiate, ${s.fundReports} relazioni fondi lette, mercati ${s.markets ? "aggiornati" : "non aggiornati"}, ${s.errors} errori.`);
} finally { await pool.end(); }
