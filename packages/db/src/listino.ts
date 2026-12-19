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
      const res = await deps.fetch(FUND_LIST, { headers: { "user-agent": SYNC_UA }, redirect: "follow", signal: AbortSignal.timeout(30000) });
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

// ---- Latest NAV from the management company's official fund pages (published every business day) ----
const FUND_PAGE = /\/site\/home\/prodotti\/lux-im\/[a-z0-9_. -]+\.html/gi;
/** The fund links are on the products page, not on the LUX IM presentation page. */
const FUND_LIST = "https://www.bgfml.lu/site/home/prodotti.html?pr=LUXIM";

/** Links to the single fund pages on the LUX IM list page. Respects robots.txt. */
export async function findFundPages(deps: { fetch: typeof fetch }): Promise<{ urls: string[]; errors: string[] }> {
  const urls: string[] = [], errors: string[] = [];
  for (const h of FUND_HOUSES) {
    try {
      const u = new URL(h.page);
      const robots = await deps.fetch(`${u.origin}/robots.txt`, { headers: { "user-agent": SYNC_UA }, signal: AbortSignal.timeout(10000) })
        .then((r) => (r.ok && (r.headers.get("content-type") ?? "").startsWith("text/plain") ? r.text() : "")).catch(() => "");
      if (disallowed(robots, "/site/home/prodotti/lux-im/")) { errors.push(`${h.name}: pagine escluse da robots.txt`); continue; }
      const res = await deps.fetch(FUND_LIST, { headers: { "user-agent": SYNC_UA }, redirect: "follow", signal: AbortSignal.timeout(30000) });
      if (!res.ok) { errors.push(`${h.name}: ${res.status}`); continue; }
      for (const m of (await res.text()).matchAll(FUND_PAGE)) {
        const abs = new URL(m[0].replace(/ /g, "%20"), u.origin).toString();
        if (abs !== h.page && !urls.includes(abs)) urls.push(abs);
      }
    } catch (e) { errors.push(`${h.name}: ${(e as Error).message}`); }
  }
  return { urls, errors };
}

/** "130.896" or "148,424" or "1.234,567" → number: the last separator is the decimal one. */
export function parseNavNumber(s: string): number {
  const t = s.trim().replace(/\s/g, "");
  if (!/^\d{1,3}([.,]\d{3})*([.,]\d+)?$|^\d+([.,]\d+)?$/.test(t)) return NaN;
  const last = Math.max(t.lastIndexOf("."), t.lastIndexOf(","));
  if (last < 0) return Number(t);
  return Number(`${t.slice(0, last).replace(/[.,]/g, "")}.${t.slice(last + 1)}`);
}

/** Latest NAV of each share class on an official fund page: ISIN, value and date (dd/mm/yyyy) from the price table. */
export function parseFundPage(html: string): { isin: string; date: string; nav: number }[] {
  const text = html.replace(/<[^>]+>/g, " ").replace(/&nbsp;/g, " ").replace(/\s+/g, " ");
  const out: { isin: string; date: string; nav: number }[] = [];
  const row = /\b(LU\d{10})\b(?:(?!\bLU\d{10}\b).){0,200}?(\d[\d.,]*\d)\s+(\d{2})\/(\d{2})\/(\d{4})/g;
  for (const m of text.matchAll(row)) {
    const nav = parseNavNumber(m[2]!), date = `${m[5]}-${m[4]}-${m[3]}`;
    if (nav > 0 && !out.some((o) => o.isin === m[1]) && /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/.test(date)) out.push({ isin: m[1]!, date, nav });
  }
  return out;
}

/** Stores the latest NAVs of share classes already known from the official reports (matched by ISIN). */
export async function saveLatestNavs(db: SqlClient, orgId: string, url: string, navs: { isin: string; date: string; nav: number }[]): Promise<number> {
  let n = 0;
  for (const p of navs) {
    const r = await db.query(
      `INSERT INTO fund_navs (organization_id, fund, share_class, isin, currency, accumulating, nav_date, nav, source_url)
       SELECT DISTINCT ON (fund, share_class) organization_id, fund, share_class, isin, currency, accumulating, $3::date, $4, $5
         FROM fund_navs WHERE organization_id = $1 AND isin = $2 ORDER BY fund, share_class, nav_date DESC
       ON CONFLICT (organization_id, fund, share_class, nav_date) DO UPDATE SET nav = EXCLUDED.nav, source_url = EXCLUDED.source_url
       RETURNING 1`, [orgId, p.isin, p.date, p.nav, url]);
    n += r.rows.length;
  }
  return n;
}
