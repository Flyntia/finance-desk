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
      text = htmlToText(new TextDecoder().decode(bytes));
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
