import { SYNC_UA, disallowed } from "./sources.ts";
import type { SqlClient } from "./index.ts";

/** Management companies whose official reports feed the fund price list. */
export const FUND_HOUSES = [
  { name: "LUX IM", page: "https://www.bgfml.lu/site/home/prodotti/lux-im.html", report: /LUX_?IM_(AUDFS|SEMIA)_[A-Z_]*\d{8}\.html/g },
] as const;

export interface ParsedClass {
  fund: string; share_class: string; currency: string; hedged: boolean; accumulating: boolean; isin: string | null;
  navs: { date: string; nav: number }[];
}
export interface ParsedReport { sha256: string; classes: ParsedClass[] }

/** Official report links on the management company's page (annual and semi-annual). Respects robots.txt. */
export async function findFundReports(deps: { fetch: typeof fetch }): Promise<{ urls: string[]; errors: string[] }> {
  const urls: string[] = [], errors: string[] = [];
  for (const h of FUND_HOUSES) {
    try {
      const u = new URL(h.page);
      const robots = await deps.fetch(`${u.origin}/robots.txt`, { headers: { "user-agent": SYNC_UA }, signal: AbortSignal.timeout(10000) })
        .then((r) => (r.ok && (r.headers.get("content-type") ?? "").startsWith("text/plain") ? r.text() : "")).catch(() => "");
      if (disallowed(robots, u.pathname)) { errors.push(`${h.name}: pagina esclusa da robots.txt`); continue; }
      const res = await deps.fetch(h.page, { headers: { "user-agent": SYNC_UA }, redirect: "follow", signal: AbortSignal.timeout(30000) });
      if (!res.ok) { errors.push(`${h.name}: ${res.status}`); continue; }
      const html = await res.text();
      for (const m of html.matchAll(h.report)) {
        const abs = new URL(`/site/home/${m[0]}`, u.origin).toString();
        if (abs.startsWith("https://") && !urls.includes(abs)) urls.push(abs);
      }
    } catch (e) { errors.push(`${h.name}: ${(e as Error).message}`); }
  }
  return { urls, errors };
}

/** Reports not read yet for this firm. */
export async function unreadFundReports(db: SqlClient, orgId: string, urls: string[]): Promise<string[]> {
  const done = new Set((await db.query<{ url: string }>("SELECT url FROM fund_reports WHERE organization_id = $1", [orgId])).rows.map((r) => r.url));
  return urls.filter((u) => !done.has(u));
}

/** Stores the NAVs read from one official report (database owner, scheduled sync). A later report wins on the same date. */
export async function saveFundReport(db: SqlClient, orgId: string, url: string, r: ParsedReport): Promise<number> {
  let n = 0;
  for (const c of r.classes) {
    for (const p of c.navs) {
      if (!(p.nav > 0) || !/^\d{4}-\d{2}-\d{2}$/.test(p.date)) continue;
      await db.query(
        `INSERT INTO fund_navs (organization_id, fund, share_class, isin, currency, accumulating, nav_date, nav, source_url)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
         ON CONFLICT (organization_id, fund, share_class, nav_date)
         DO UPDATE SET nav = EXCLUDED.nav, isin = coalesce(EXCLUDED.isin, fund_navs.isin), source_url = EXCLUDED.source_url`,
        [orgId, c.fund, c.share_class, c.isin, c.currency, c.accumulating, p.date, p.nav, url]);
      n++;
    }
  }
  await db.query(
    `INSERT INTO fund_reports (organization_id, url, sha256, classes) VALUES ($1, $2, $3, $4)
     ON CONFLICT (organization_id, url) DO UPDATE SET sha256 = EXCLUDED.sha256, classes = EXCLUDED.classes, read_at = now()`,
    [orgId, url, r.sha256, r.classes.length]);
  return n;
}

export interface ListinoClass {
  shareClass: string; isin: string | null; currency: string; accumulating: boolean; sourceUrl: string;
  navs: { date: string; nav: number }[];
}
export interface ListinoFund { fund: string; classes: ListinoClass[] }

/** The fund price list of the signed-in firm (RLS). */
export async function fundList(d: SqlClient): Promise<ListinoFund[]> {
  const rows = (await d.query<{ fund: string; share_class: string; isin: string | null; currency: string; accumulating: boolean; nav_date: string; nav: string; source_url: string }>(
    `SELECT fund, share_class, isin, currency, accumulating, nav_date::text, nav::text, source_url FROM fund_navs
      WHERE organization_id = app_current_org_id() ORDER BY fund, share_class, nav_date`)).rows;
  const funds = new Map<string, Map<string, ListinoClass>>();
  for (const r of rows) {
    const f = funds.get(r.fund) ?? new Map<string, ListinoClass>(); funds.set(r.fund, f);
    const c = f.get(r.share_class) ?? { shareClass: r.share_class, isin: r.isin, currency: r.currency, accumulating: r.accumulating, sourceUrl: r.source_url, navs: [] };
    f.set(r.share_class, c);
    c.navs.push({ date: r.nav_date, nav: Number(r.nav) });
    if (r.nav_date >= (c.navs[c.navs.length - 2]?.date ?? "")) c.sourceUrl = r.source_url;
  }
  return [...funds].map(([fund, m]) => ({ fund, classes: [...m.values()] }));
}

const PREFERRED = ["Dl - EUR - Capitalizzazione", "Db - EUR - Capitalizzazione", "D - EUR - Capitalizzazione", "E - EUR - Capitalizzazione"];
/** The class shown in the list: the retail accumulating EUR class when there is one. */
export function mainClass(f: ListinoFund): ListinoClass {
  return PREFERRED.map((p) => f.classes.find((c) => c.shareClass === p)).find(Boolean)
    ?? f.classes.find((c) => c.accumulating && c.currency === "EUR") ?? f.classes[0]!;
}
