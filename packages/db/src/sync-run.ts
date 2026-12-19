import { createHash } from "node:crypto";
import type { SqlClient, ExtractionResult, ParsedReport, FoundKid } from "./index.ts";
import { checkSource, dueSources, findFundPages, findFundReports, parseFundPage, saveLatestNavs, findOfficialKids, ingestProductDocument, recordCheck, registerOfficialKids, saveFundReport, seedSourceWatch, unreadFundReports, SYNC_UA } from "./index.ts";
import { withTenant } from "./tenant.ts";
import { fetchMarkets } from "./markets.ts";
import { setStatus } from "./cloud.ts";

export interface SyncDepsFull {
  withDb: <T>(fn: (db: SqlClient) => Promise<T>) => Promise<T>;
  saveFile: (key: string, bytes: Uint8Array) => Promise<void>;
  storageKeyFor: (orgId: string, sha: string) => string;
  extractPdf: (bytes: Uint8Array) => Promise<ExtractionResult>;
  readFundReport: (bytes: Uint8Array) => Promise<ParsedReport>;
  log?: (msg: string) => void;
  pauseMs?: number;
}
export interface SyncSummary { at: string; sources: number; changed: number; errors: number; fundReports: number; kidsFound: number; markets: boolean }

/** Full update of public sources, official KIDs, fund reports and market data. Used by the server (local) and by the
 * daily job (online). Logs only counts and public URLs, never document content. */
export async function runFullSync(deps: SyncDepsFull, opts: { searchKids?: boolean; searchFunds?: boolean; markets?: boolean } = {}): Promise<SyncSummary> {
  const log = deps.log ?? (() => {});
  const sum: SyncSummary = { at: new Date().toISOString(), sources: 0, changed: 0, errors: 0, fundReports: 0, kidsFound: 0, markets: false };
  if (opts.markets !== false) {
    const m = await fetchMarkets({ fetch });
    if (Object.keys(m.values).length) {
      const prev = await deps.withDb((db) => db.query<{ data: Record<string, unknown> }>("SELECT data FROM app_status WHERE key = 'markets'"));
      await deps.withDb((db) => setStatus(db, "markets", { ...(prev.rows[0]?.data ?? {}), ...m.values }));
      sum.markets = true;
    }
    if (m.errors.length) log(`mercati: ${m.errors.length} serie non lette`);
  }
  const orgs = await deps.withDb((db) => db.query<{ organization_id: string; user_id: string }>(
    `SELECT DISTINCT ON (m.organization_id) m.organization_id, m.user_id FROM memberships m JOIN users u ON u.id = m.user_id
      WHERE m.role = 'owner' AND u.is_active AND EXISTS (SELECT 1 FROM legacy_knowledge l WHERE l.organization_id = m.organization_id AND l.kind = 'source')
      ORDER BY m.organization_id, u.created_at`));
  let kids: FoundKid[] = [];
  if (opts.searchKids !== false) {
    const r = await findOfficialKids({ fetch });
    kids = r.found; sum.kidsFound = kids.length;
    if (r.errors.length) log(`ricerca KID: ${r.errors.length} errori`);
  }
  let reports: string[] = [];
  if (opts.searchFunds !== false) {
    const r = await findFundReports({ fetch });
    reports = r.urls;
    if (r.errors.length) log(`listino fondi: ${r.errors.length} errori`);
  }
  for (const o of orgs.rows) {
    for (const url of await deps.withDb((db) => unreadFundReports(db, o.organization_id, reports))) {
      try {
        const res = await fetch(url, { headers: { "user-agent": SYNC_UA }, redirect: "follow", signal: AbortSignal.timeout(5 * 60_000) });
        const bytes = new Uint8Array(await res.arrayBuffer());
        if (!res.ok || bytes.length > 80 * 1024 * 1024) continue;
        log(`relazione fondi: ${url}`);
        const parsed = await deps.readFundReport(bytes);
        await deps.withDb((db) => saveFundReport(db, o.organization_id, url, parsed));
        sum.fundReports++;
      } catch (e) { sum.errors++; log(`relazione fondi non letta: ${(e as Error).message}`); }
    }
    if (opts.searchFunds !== false) {
      // latest NAV of each fund from its official page (the reports only have 30/6 and 31/12)
      const pages = await findFundPages({ fetch });
      let navs = 0;
      for (const url of pages.urls) {
        try {
          const res = await fetch(url, { headers: { "user-agent": SYNC_UA }, redirect: "follow", signal: AbortSignal.timeout(30_000) });
          if (!res.ok) continue;
          const rows = parseFundPage(await res.text());
          navs += await deps.withDb((db) => saveLatestNavs(db, o.organization_id, url, rows));
        } catch { sum.errors++; }
        await new Promise((ok) => setTimeout(ok, deps.pauseMs ?? 1500));
      }
      log(`listino fondi: ${navs} quote aggiornate da ${pages.urls.length} pagine ufficiali`);
    }
    if (kids.length) await deps.withDb((db) => registerOfficialKids(db, o.organization_id, kids));
    const who = { userId: o.user_id, organizationId: o.organization_id, role: "owner" as const };
    const ingestPdf = async (productId: string, filename: string, bytes: Uint8Array) => {
      const extraction = await deps.extractPdf(bytes);
      const sha = createHash("sha256").update(bytes).digest("hex");
      if (extraction.sha256 !== sha) return;
      const key = deps.storageKeyFor(o.organization_id, sha);
      await deps.saveFile(key, bytes);
      await deps.withDb((db) => withTenant(db, who, (d) => ingestProductDocument(d, { productId, filename, storageKey: key, extraction })));
    };
    await deps.withDb((db) => seedSourceWatch(db, o.organization_id));
    const due = await deps.withDb((db) => dueSources(db, o.organization_id, 20, 80));
    for (const s of due) {
      const r = await checkSource(s, { fetch, ingestPdf });
      const changed = await deps.withDb((db) => recordCheck(db, s, r));
      sum.sources++; if (changed) sum.changed++; if (r.status !== "ok") sum.errors++;
      await new Promise((ok) => setTimeout(ok, deps.pauseMs ?? 1500));
    }
  }
  await deps.withDb((db) => setStatus(db, "sync", sum));
  return sum;
}
