import "server-only";
import { fetchMarkets, getStatus, type SeriesId, type SeriesValue } from "@finance-desk/db";
import { withDb } from "./db";

interface Cache { values: Partial<Record<SeriesId, SeriesValue>>; at: number; complete: boolean; running?: Promise<void> }
const cache = () => {
  const g = globalThis as unknown as { __fdMarkets?: Cache };
  return (g.__fdMarkets ??= { values: {}, at: 0, complete: false });
};

/** Reads the ECB series again, keeping the last good value of any series that does not answer this time. */
export function refreshMarkets(): Promise<void> {
  const c = cache();
  c.running ??= fetchMarkets({ fetch }).then((r) => {
    c.values = { ...c.values, ...r.values };
    c.at = Date.now();
    c.complete = r.errors.length === 0;
    if (r.errors.length) console.warn("[mercati]", r.errors.join("; "));
  }).catch(() => {}).finally(() => { c.running = undefined; });
  return c.running;
}

/** Never makes the page wait: answers with what is known and refreshes in the background when stale
 * (6 hours, or 15 minutes while a series is missing). */
export async function marketSnapshot(): Promise<{ values: Partial<Record<SeriesId, SeriesValue>>; loading: boolean }> {
  // Online: the daily job stores the values in the database (web functions do not keep memory between requests).
  if (process.env.DATABASE_URL) {
    const s = await withDb((db) => getStatus<Partial<Record<SeriesId, SeriesValue>>>(db, "markets")).catch(() => null);
    return { values: s?.data ?? {}, loading: false };
  }
  const c = cache();
  if (Date.now() - c.at > (c.complete ? 6 * 3600_000 : 15 * 60_000)) void refreshMarkets();
  return { values: c.values, loading: !!c.running };
}

/** When the online daily update last ran (undefined locally, where the server updates by itself). */
export async function lastSyncAt(): Promise<string | null | undefined> {
  if (!process.env.DATABASE_URL) return undefined;
  const s = await withDb((db) => getStatus<{ at: string }>(db, "sync")).catch(() => null);
  return s?.data.at ?? null;
}
