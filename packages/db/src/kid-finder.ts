import type { SqlClient } from "./index.ts";
import { SYNC_UA, disallowed } from "./sources.ts";

/**
 * Finds the official KIDs that issuers publish on their public product pages, and puts them among the watched
 * sources: the scheduled sync then downloads them, reads them (machine facts, to be verified) and attaches them to the
 * product. Only public pages, robots.txt respected, one request every ~1.5 s, no login, no form.
 */
export interface KidSite { name: string; origin: string; lines: string[]; productPath: RegExp; kidLink: RegExp; docLink?: RegExp }
export const KID_SITES: KidSite[] = [
  {
    name: "BG Vita", origin: "https://www.bgvita.it",
    lines: ["/prodotti/linea-investimento", "/prodotti/linea-investimento-sostenibile", "/prodotti/linea-protezione", "/prodotti/linea-previdenza-complementare"],
    productPath: /\/prodotti\/linea-[a-z-]+\/[a-z0-9-]+/g,
    // The generic KID of the product ("Documento_Informazioni_Chiave_..."), not the option-specific documents.
    kidLink: /Informazioni_Chiave[^"']*\.pdf$/i,
    // Other official documents worth having on the product: pre-contract info, conditions, costs, rules (no forms).
    docLink: /(DIP[_ ]|Condizioni|Scheda_I_Costi|Regolamento)[^"']*\.pdf$/i,
  },
];

export interface FoundKid { site: string; title: string; pageUrl: string; pdfUrl: string; kind: "kid" | "doc" }

const decode = (s: string) => s.replace(/&amp;/g, "&").replace(/&#x27;|&#39;/g, "'").replace(/&quot;/g, '"').replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();

/** Product title from the page: first <h1>, else the <title> without the site name. */
export function pageTitle(html: string): string | null {
  const h1 = /<h1[^>]*>([\s\S]*?)<\/h1>/i.exec(html);
  if (h1 && decode(h1[1]!)) return decode(h1[1]!);
  const t = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(html);
  return t ? decode(t[1]!).replace(/^.*?\s[-–|]\s/, "") || null : null;
}

export function kidLinks(html: string, site: KidSite): string[] {
  return officialLinks(html, site).filter((l) => l.kind === "kid").map((l) => l.url);
}

export function officialLinks(html: string, site: KidSite): { url: string; kind: "kid" | "doc" }[] {
  const out = new Map<string, "kid" | "doc">();
  // Links may be plain <a href> or sit in the page's embedded data ("URL":"/assets/...pdf"): any quoted address counts.
  for (const m of html.matchAll(/["']([^"'\s<>]+\.pdf)["']/gi)) {
    const href = decode(m[1]!);
    const kind = site.kidLink.test(href) ? "kid" : site.docLink?.test(href) && !/modulo|fac-?simile/i.test(href) ? "doc" : null;
    if (!kind) continue;
    const u = new URL(href, site.origin);
    if (u.protocol === "https:" && u.origin === new URL(site.origin).origin && !out.has(u.href)) out.set(u.href, kind);
  }
  return [...out].map(([url, kind]) => ({ url, kind }));
}

export async function findOfficialKids(deps: { fetch: typeof fetch; sleep?: (ms: number) => Promise<void>; sites?: KidSite[] }): Promise<{ found: FoundKid[]; errors: string[] }> {
  const sleep = deps.sleep ?? ((ms: number) => new Promise((r) => setTimeout(r, ms)));
  const get = async (url: string) => {
    const r = await deps.fetch(url, { headers: { "user-agent": SYNC_UA }, redirect: "follow", signal: AbortSignal.timeout(30000) });
    await sleep(1500);
    return r;
  };
  const found: FoundKid[] = [], errors: string[] = [];
  for (const site of deps.sites ?? KID_SITES) {
    const robotsRes = await get(`${site.origin}/robots.txt`).catch(() => null);
    const robots = robotsRes?.ok ? await robotsRes.text() : "";
    const allowed = (path: string) => !disallowed(robots, path);
    const pages = new Set<string>();
    for (const line of site.lines) {
      if (!allowed(line)) { errors.push(`${site.name}: ${line} non consentita da robots.txt`); continue; }
      const r = await get(site.origin + line).catch((e: Error) => e);
      if (r instanceof Error || !r.ok) { errors.push(`${site.name}: ${line} non raggiungibile`); continue; }
      for (const m of (await r.text()).matchAll(site.productPath)) pages.add(m[0]);
    }
    for (const path of [...pages].sort()) {
      if (!allowed(path)) continue;
      const r = await get(site.origin + path).catch((e: Error) => e);
      if (r instanceof Error || !r.ok) { errors.push(`${site.name}: ${path} non raggiungibile`); continue; }
      const html = await r.text();
      const title = pageTitle(html);
      for (const { url: pdfUrl, kind } of officialLinks(html, site)) {
        if (title && allowed(new URL(pdfUrl).pathname)) found.push({ site: site.name, title, pageUrl: site.origin + path, pdfUrl, kind });
      }
    }
  }
  return { found, errors };
}

const norm = (s: string) => s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9]+/g, " ").trim();

/** Same product only when the names coincide once normalized: a similar name is not the same product. */
export function matchProduct(products: { id: string; name: string }[], title: string): string | null {
  const t = norm(title);
  return products.find((p) => norm(p.name) === t)?.id ?? null;
}

export const KID_PREFIX = "KID ufficiale – ";
export const DOC_PREFIX = "Documento ufficiale – ";

/**
 * Puts the found KIDs among the watched sources of the firm (database owner, scheduled job or script).
 * Unmatched titles are returned, never created. Old KID addresses are not removed: their history stays in the Radar.
 */
export async function registerOfficialKids(db: SqlClient, orgId: string, found: FoundKid[]): Promise<{ watched: number; added: number; unmatched: string[] }> {
  const products = (await db.query<{ id: string; name: string }>("SELECT id, name FROM products WHERE organization_id = $1", [orgId])).rows;
  const unmatched = new Set<string>();
  let added = 0, watched = 0;
  for (const k of found) {
    const pid = matchProduct(products, k.title);
    if (!pid) { unmatched.add(k.title); continue; }
    const r = await db.query<{ inserted: boolean }>(
      `INSERT INTO source_watch (organization_id, url, title, official, product_ids) VALUES ($1, $2, $3, TRUE, $4)
       ON CONFLICT (organization_id, url) DO UPDATE SET title = EXCLUDED.title, official = TRUE, product_ids = EXCLUDED.product_ids
       RETURNING (xmax = 0) AS inserted`,
      [orgId, k.pdfUrl, `${k.kind === "kid" ? KID_PREFIX : DOC_PREFIX}${k.title} (${k.site})`.slice(0, 300), [pid]]);
    if (r.rows[0]?.inserted) added++;
    watched++;
  }
  return { watched, added, unmatched: [...unmatched].sort() };
}
