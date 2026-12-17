// Usage (app stopped): npm run radar:rebaseline — re-reads the press pages with the current reading method and takes
// them as the new starting point, so that the change of method does not show up as news in the Radar.
import { PGlite } from "@electric-sql/pglite";
import { resolve } from "node:path";
import { assertServerStopped, DATA_DIR } from "./local.ts";
import { rebaselineSources } from "./sources.ts";
import type { SqlClient } from "./index.ts";
assertServerStopped();
const db = new PGlite(resolve(DATA_DIR, "pglite")) as unknown as SqlClient & { close(): Promise<void> };
const org = (await db.query<{ o: string }>("SELECT m.organization_id AS o FROM memberships m JOIN users u ON u.id = m.user_id WHERE m.role = 'owner' AND u.auth_subject IS NOT NULL ORDER BY m.organization_id LIMIT 1")).rows[0]?.o;
if (!org) { console.error("Account del titolare non collegato."); process.exit(1); }
const before = new Map((await db.query<{ url: string; n: number }>("SELECT url, length(coalesce(last_text,''))::int AS n FROM source_watch WHERE organization_id = $1 AND NOT official", [org])).rows.map((r) => [r.url, r.n]));
const r = await rebaselineSources(db, org, { fetch });
for (const x of (await db.query<{ url: string; n: number; s: string }>("SELECT url, length(coalesce(last_text,''))::int AS n, last_status AS s FROM source_watch WHERE organization_id = $1 AND NOT official AND url NOT ILIKE '%.pdf' ORDER BY url", [org])).rows)
  console.log(`${String(before.get(x.url)).padStart(6)} → ${String(x.n).padStart(6)} caratteri  ${x.s}  ${new URL(x.url).hostname}`);
console.log(`Fonti di stampa rilette: ${r.done}, non raggiungibili: ${r.errors}.`);
await db.close();
