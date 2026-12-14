import type { SqlClient } from "./index.ts";
import { diffText, type TextDiff } from "./textdiff.ts";

/** Product Radar: what changed in the watched sources, when, and for which products. Runs inside withTenant. */
export interface RadarChange {
  id: string; watchId: string; title: string; url: string; official: boolean; fetchedAt: string;
  reviewed: boolean; isDocument: boolean; products: { id: string; name: string }[];
  numbersChanged: boolean; removedWords: number; addedWords: number;
}
export interface RadarStats { sources: number; changes30: number; toReview: number; unreachable: number; lastCheck: string | null }
export interface RadarDetail extends RadarChange { previousAt: string | null; diff: TextDiff | null; reviewedAt: string | null }

type Row = { id: string; watch_id: string; title: string; url: string; official: boolean; fetched_at: string; reviewed_at: string | null;
  text: string | null; prev_text: string | null; prev_at: string | null; products: { id: string; name: string }[] | null };

const SELECT = `
  SELECT v.id, v.watch_id, w.title, w.url, w.official, v.fetched_at::text, v.reviewed_at::text, v.text,
         p.text AS prev_text, p.fetched_at::text AS prev_at,
         (SELECT json_agg(json_build_object('id', pr.id, 'name', pr.name) ORDER BY pr.name) FROM products pr
           WHERE pr.id = ANY(w.product_ids)) AS products
    FROM source_versions v JOIN source_watch w ON w.id = v.watch_id
    LEFT JOIN LATERAL (SELECT text, fetched_at FROM source_versions q WHERE q.watch_id = v.watch_id AND q.fetched_at < v.fetched_at
                        ORDER BY q.fetched_at DESC LIMIT 1) p ON TRUE
   WHERE v.organization_id = app_current_org_id() AND NOT v.is_first`;

function shape(r: Row): RadarChange & { diff: TextDiff | null } {
  const diff = r.text !== null && r.prev_text !== null ? diffText(r.prev_text, r.text) : null;
  return {
    id: r.id, watchId: r.watch_id, title: r.title, url: r.url, official: r.official, fetchedAt: r.fetched_at,
    reviewed: r.reviewed_at !== null, isDocument: r.text === null, products: r.products ?? [],
    numbersChanged: !!diff && diff.numbers.removed.length + diff.numbers.added.length > 0,
    removedWords: diff?.removedWords ?? 0, addedWords: diff?.addedWords ?? 0, diff,
  };
}

export async function listRadar(d: SqlClient, opts: { days?: number; productId?: string; limit?: number } = {}): Promise<RadarChange[]> {
  const r = await d.query<Row>(
    `${SELECT} AND v.fetched_at > now() - make_interval(days => $1) AND ($2::uuid IS NULL OR $2::uuid = ANY(w.product_ids))
     ORDER BY v.fetched_at DESC LIMIT $3`, [opts.days ?? 90, opts.productId ?? null, opts.limit ?? 200]);
  return r.rows.map((x) => { const { diff, ...rest } = shape(x); void diff; return rest; });
}

export async function radarDetail(d: SqlClient, versionId: string): Promise<RadarDetail | null> {
  const r = await d.query<Row>(`${SELECT} AND v.id = $1`, [versionId]);
  const row = r.rows[0];
  if (!row) return null;
  return { ...shape(row), previousAt: row.prev_at, reviewedAt: row.reviewed_at };
}

export async function radarStats(d: SqlClient): Promise<RadarStats> {
  const r = await d.query<{ sources: number; changes30: number; to_review: number; unreachable: number; last_check: string | null }>(
    `SELECT (SELECT count(*)::int FROM source_watch WHERE organization_id = app_current_org_id()) AS sources,
            (SELECT count(*)::int FROM source_versions WHERE organization_id = app_current_org_id() AND NOT is_first
               AND fetched_at > now() - interval '30 days') AS changes30,
            (SELECT count(*)::int FROM source_versions WHERE organization_id = app_current_org_id() AND NOT is_first AND reviewed_at IS NULL) AS to_review,
            (SELECT count(*)::int FROM source_watch WHERE organization_id = app_current_org_id() AND last_status IS NOT NULL
               AND last_status NOT IN ('ok', 'robots')) AS unreachable,
            (SELECT max(last_checked_at)::text FROM source_watch WHERE organization_id = app_current_org_id()) AS last_check`);
  const x = r.rows[0]!;
  return { sources: x.sources, changes30: x.changes30, toReview: x.to_review, unreachable: x.unreachable, lastCheck: x.last_check };
}

/** Marks a change as seen. Only owner/admin (enforced by the database policy); returns false if nothing was updated. */
export async function markRadarReviewed(d: SqlClient, versionId: string, userId: string): Promise<boolean> {
  const r = await d.query<{ id: string }>(
    "UPDATE source_versions SET reviewed_at = now(), reviewed_by = $2 WHERE id = $1 AND reviewed_at IS NULL RETURNING id", [versionId, userId]);
  return r.rows.length > 0;
}
