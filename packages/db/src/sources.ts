import { createHash } from "node:crypto";
import type { SqlClient } from "./index.ts";

/**
 * Automatic watch of public sources (run as database owner, by the server's schedule).
 * Respects robots.txt, one request every ~1.5 s, identifies itself. Official PDFs that change are re-ingested
 * through `ingestPdf` (machine-extracted facts, to be reviewed); pages store their text for search and "Novità".
 */
const OFFICIAL = /(^|\.)(bancagenerali\.(it|com)|bancageneraliprivate\.it|bgvita\.it|ows\.farm|generali\.it|covip\.it)$/;
export const SYNC_UA = "FinanceDesk-sync/1.0 (uso interno di uno studio di consulenza)";

export async function seedSourceWatch(db: SqlClient, orgId: string): Promise<number> {
  const src = await db.query<{ key: string; title: string; link: string }>(
    "SELECT key, title, content->>'link' AS link FROM legacy_knowledge WHERE organization_id = $1 AND kind = 'source'", [orgId]);
  const prods = await db.query<{ product_id: string; content: { fatti?: [string, string][] } }>(
    "SELECT product_id, content FROM legacy_knowledge WHERE organization_id = $1 AND kind = 'product' AND product_id IS NOT NULL", [orgId]);
  let n = 0;
  for (const s of src.rows) {
    if (!s.link?.startsWith("https://")) continue;
    const host = URL.canParse(s.link) ? new URL(s.link).hostname : null;
    if (!host) continue;
    const ids = prods.rows.filter((p) => (p.content.fatti ?? []).some((f) => f[1] === s.key)).map((p) => p.product_id);
    await db.query(
      `INSERT INTO source_watch (organization_id, url, title, official, product_ids) VALUES ($1, $2, $3, $4, $5)
       ON CONFLICT (organization_id, url) DO UPDATE SET title = EXCLUDED.title, official = EXCLUDED.official, product_ids = EXCLUDED.product_ids`,
      [orgId, s.link, s.title.slice(0, 300), OFFICIAL.test(host), ids]);
    n++;
  }
  return n;
}

export function htmlToText(html: string): string {
  return html.replace(/<(script|style|noscript|svg)[\s\S]*?<\/\1>/gi, " ").replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/&#39;|&rsquo;/g, "'").replace(/&quot;/g, '"').replace(/&[a-z]+;/g, " ")
    .replace(/\s+/g, " ").trim().slice(0, 30000);
}

/** Removes whole elements (with what they contain) whose opening tag matches `open`, counting nested tags of the same name. */
function dropBlocks(html: string, open: RegExp): string {
  let out = html;
  for (let guard = 0; guard < 400; guard++) {
    const m = open.exec(out);
    if (!m) break;
    const tag = m[1]!.toLowerCase();
    const re = new RegExp(`<(/?)${tag}\\b[^>]*>`, "gi");
    re.lastIndex = m.index + m[0].length;
    let depth = 1, end = out.length, t: RegExpExecArray | null;
    if (!/\/>$/.test(m[0])) {
      while ((t = re.exec(out))) { depth += t[1] ? -1 : 1; if (depth === 0) { end = t.index + t[0].length; break; } }
    } else end = m.index + m[0].length;
    out = out.slice(0, m.index) + " " + out.slice(end);
  }
  return out;
}

/** Inner HTML of the first element whose opening tag matches `open`, or null. */
function blockInner(html: string, open: RegExp): string | null {
  const m = open.exec(html);
  if (!m) return null;
  const tag = m[1]!.toLowerCase();
  const re = new RegExp(`<(/?)${tag}\\b[^>]*>`, "gi");
  re.lastIndex = m.index + m[0].length;
  let depth = 1, t: RegExpExecArray | null;
  while ((t = re.exec(html))) { depth += t[1] ? -1 : 1; if (depth === 0) return html.slice(m.index + m[0].length, t.index); }
  return html.slice(m.index + m[0].length);
}

const FURNITURE = /<(aside|nav|footer|header|form|figure|iframe)\b[^>]*>/i;
const SIDE = /<(div|section|ul|ol|aside|p|span)\b[^>]*\b(?:class|id)=["'][^"']*(related|correlat|sidebar|widget|comment|share|social|newsletter|consigliat|popular|recent|breadcrumb|menu|tags?\b|author-box|cookie|banner|advert|adv-|podcast|potrebbe|leggi-anche|read-more)[^"']*["'][^>]*>/i;

/**
 * Text of the article body of a press page: the <article> (or <main>) without side columns, menus, related articles,
 * comments or banners. Falls back to the whole page when no article body is found.
 */
export function articleText(html: string): string {
  const clean = html.replace(/<(script|style|noscript|svg|template)[\s\S]*?<\/\1>/gi, " ").replace(/<!--[\s\S]*?-->/g, " ");
  // Candidates, most specific first: the body containers of news sites, then the longest <article>, then <main>.
  const articles: string[] = [];
  for (let rest = clean, guard = 0; guard < 60; guard++) {
    const at = rest.search(/<article\b/i);
    if (at < 0) break;
    const inner = blockInner(rest.slice(at), /<(article)\b[^>]*>/i) ?? "";
    articles.push(inner);
    rest = rest.slice(at + 8 + inner.length);
  }
  const candidates = [
    blockInner(clean, /<(div|section)\b[^>]*\b(?:class|id)=["'][^"']*(?:entry-content|post-content|article-body|articleBody|article__body|td-post-content|content-inner|testo-articolo)[^"']*["'][^>]*>/i),
    blockInner(clean, /<(div|section)\b[^>]*itemprop=["']articleBody["'][^>]*>/i),
    articles.sort((x, y) => y.length - x.length)[0] ?? null,
    blockInner(clean, /<(main)\b[^>]*>/i),
  ];
  for (const body of candidates) {
    if (!body) continue;
    // "giovedì, 17 dicembre 2026": the date of the day that newspapers print on every page, not news.
    const text = htmlToText(dropBlocks(dropBlocks(body, FURNITURE), SIDE))
      .replace(/\b(lunedì|martedì|mercoledì|giovedì|venerdì|sabato|domenica),? \d{1,2} (gennaio|febbraio|marzo|aprile|maggio|giugno|luglio|agosto|settembre|ottobre|novembre|dicembre)( \d{4})?/gi, " ")
      .replace(/\s+/g, " ").trim();
    if (text.length >= 200) return text;
  }
  return htmlToText(html);
}

const robotsCache = new Map<string, string[]>();
export function disallowed(robots: string, path: string): boolean {
  let applies = false;
  const rules: string[] = [];
  for (const raw of robots.split("\n")) {
    const line = raw.split("#")[0]!.trim();
    const [k, ...rest] = line.split(":");
    const v = rest.join(":").trim();
    if (/^user-agent$/i.test(k ?? "")) applies = v === "*";
    else if (applies && /^disallow$/i.test(k ?? "") && v) rules.push(v);
  }
  return rules.some((r) => path.startsWith(r.replace(/\*.*$/, "")));
}

export interface SyncDeps {
  fetch: typeof fetch;
  ingestPdf?: (productId: string, filename: string, bytes: Uint8Array) => Promise<void>;
  sleep?: (ms: number) => Promise<void>;
  maxAgeHours?: number;
  batch?: number;
}

export interface DueSource { id: string; url: string; official: boolean; product_ids: string[]; last_hash: string | null }
export interface CheckResult { status: string; hash: string | null; text: string | null }

export async function dueSources(db: SqlClient, orgId: string, maxAgeHours = 20, limit = 80): Promise<DueSource[]> {
  return (await db.query<DueSource>(
    `SELECT id, url, official, product_ids, last_hash FROM source_watch WHERE organization_id = $1
       AND (last_checked_at IS NULL OR last_checked_at < now() - make_interval(hours => $2)) ORDER BY last_checked_at NULLS FIRST LIMIT $3`,
    [orgId, maxAgeHours, limit])).rows;
}

/** Reads one source from the network. No database access: safe to run outside a unit of work. */
export async function checkSource(s: DueSource, deps: SyncDeps): Promise<CheckResult> {
  let status = "ok", text: string | null = null, hash: string | null = null;
  try {
    const u = new URL(s.url);
    if (!robotsCache.has(u.origin)) {
      const r = await deps.fetch(`${u.origin}/robots.txt`, { headers: { "user-agent": SYNC_UA }, signal: AbortSignal.timeout(10000) }).catch(() => null);
      robotsCache.set(u.origin, [r?.ok ? await r.text() : ""]);
    }
    if (disallowed(robotsCache.get(u.origin)![0]!, u.pathname)) return { status: "robots", hash, text };
    const res = await deps.fetch(s.url, { headers: { "user-agent": SYNC_UA }, redirect: "follow", signal: AbortSignal.timeout(30000) });
    if (!res.ok) return { status: `http_${res.status}`, hash, text };
    const bytes = new Uint8Array(await res.arrayBuffer());
    if (bytes.byteLength > 15 * 1024 * 1024) return { status: "too_large", hash, text };
    const isPdf = (res.headers.get("content-type") ?? "").includes("pdf") || /\.pdf($|\?)/i.test(s.url);
    if (isPdf) {
      hash = createHash("sha256").update(bytes).digest("hex");
      if (hash !== s.last_hash && s.official && s.product_ids[0] && deps.ingestPdf) {
        await deps.ingestPdf(s.product_ids[0], decodeURIComponent(u.pathname.split("/").pop() || "documento.pdf"), bytes);
      }
    } else {
      const html = new TextDecoder().decode(bytes);
      // Press: only the article body, so that side columns and "related articles" do not show up as changes.
      text = s.official ? htmlToText(html) : articleText(html);
      hash = createHash("sha256").update(text).digest("hex");
    }
  } catch (e) {
    status = `error: ${(e as Error).message.slice(0, 80)}`;
  }
  return { status, hash, text };
}

export async function recordCheck(db: SqlClient, s: DueSource, r: CheckResult): Promise<boolean> {
  const isChange = r.hash !== null && s.last_hash !== null && r.hash !== s.last_hash;
  await db.query(
    `UPDATE source_watch SET last_checked_at = now(), last_status = $2, last_hash = coalesce($3, last_hash), last_text = coalesce($4, last_text),
            last_changed_at = CASE WHEN $5 THEN now() ELSE last_changed_at END, changes = changes + CASE WHEN $5 THEN 1 ELSE 0 END WHERE id = $1`,
    [s.id, r.status, r.hash, r.text, isChange]);
  // Product Radar: every new version is kept, never overwritten.
  if (r.hash !== null && r.hash !== s.last_hash) {
    await db.query(
      `INSERT INTO source_versions (organization_id, watch_id, hash, text, is_first, reviewed_at)
       SELECT organization_id, id, $2, $3, $4, CASE WHEN $4 THEN now() END FROM source_watch WHERE id = $1`,
      [s.id, r.hash, r.text, s.last_hash === null]);
  }
  return isChange;
}

export async function syncSources(db: SqlClient, orgId: string, deps: SyncDeps): Promise<{ checked: number; changed: number; errors: number }> {
  const sleep = deps.sleep ?? ((ms: number) => new Promise((r) => setTimeout(r, ms)));
  let checked = 0, changed = 0, errors = 0;
  for (const s of await dueSources(db, orgId, deps.maxAgeHours ?? 20, deps.batch ?? 80)) {
    const r = await checkSource(s, deps);
    if (r.status !== "ok") errors++;
    if (await recordCheck(db, s, r)) changed++;
    checked++;
    await sleep(1500);
  }
  return { checked, changed, errors };
}

export interface WatchRow { id: string; title: string; url: string; official: boolean; lastStatus: string | null; lastCheckedAt: string | null; lastChangedAt: string | null; changes: number }
export async function listWatch(d: SqlClient): Promise<WatchRow[]> {
  const r = await d.query<{ id: string; title: string; url: string; official: boolean; last_status: string | null; last_checked_at: string | null; last_changed_at: string | null; changes: number }>(
    `SELECT id, title, url, official, last_status, last_checked_at::text, last_changed_at::text, changes FROM source_watch
      WHERE organization_id = app_current_org_id() ORDER BY last_changed_at DESC NULLS LAST, official DESC, title`);
  return r.rows.map((x) => ({ id: x.id, title: x.title, url: x.url, official: x.official, lastStatus: x.last_status, lastCheckedAt: x.last_checked_at, lastChangedAt: x.last_changed_at, changes: x.changes }));
}

/**
 * After a change in how pages are read: takes the current text of the chosen sources as the new starting point, so that
 * the change of method does not appear as news in the Radar (kept as a "first" version, already seen).
 */
export async function rebaselineSources(db: SqlClient, orgId: string, deps: SyncDeps, onlyPress = true): Promise<{ done: number; errors: number }> {
  const sleep = deps.sleep ?? ((ms: number) => new Promise((r) => setTimeout(r, ms)));
  const rows = (await db.query<DueSource>(
    `SELECT id, url, official, product_ids, last_hash FROM source_watch WHERE organization_id = $1 AND url NOT ILIKE '%.pdf'
       AND ($2 = FALSE OR official = FALSE) ORDER BY url`, [orgId, onlyPress])).rows;
  let done = 0, errors = 0;
  for (const s of rows) {
    const r = await checkSource(s, deps);
    if (r.status === "ok" && r.hash && r.hash !== s.last_hash) {
      await db.query("UPDATE source_watch SET last_checked_at = now(), last_status = 'ok', last_hash = $2, last_text = $3 WHERE id = $1", [s.id, r.hash, r.text]);
      await db.query(
        `INSERT INTO source_versions (organization_id, watch_id, hash, text, is_first, reviewed_at)
         SELECT organization_id, id, $2, $3, TRUE, now() FROM source_watch WHERE id = $1`, [s.id, r.hash, r.text]);
      done++;
    } else if (r.status !== "ok") errors++;
    await sleep(1500);
  }
  return { done, errors };
}
