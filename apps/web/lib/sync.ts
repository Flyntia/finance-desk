import "server-only";
import { createHash } from "node:crypto";
import { checkSource, dueSources, findOfficialKids, ingestProductDocument, recordCheck, registerOfficialKids, seedSourceWatch, withTenant, type FoundKid } from "@finance-desk/db";
import { withDb } from "./db";
import { saveFile, storageKeyFor } from "./storage";
import { extractPdf } from "./worker";

/** Daily automatic update of public sources for every firm (runs inside the web server). */
export async function runSourceSync(): Promise<void> {
  const orgs = await withDb((db) => db.query<{ organization_id: string; user_id: string }>(
    `SELECT DISTINCT ON (m.organization_id) m.organization_id, m.user_id FROM memberships m JOIN users u ON u.id = m.user_id
      WHERE m.role = 'owner' AND u.is_active AND EXISTS (SELECT 1 FROM legacy_knowledge l WHERE l.organization_id = m.organization_id AND l.kind = 'source')
      ORDER BY m.organization_id, u.created_at`));
  // Official KIDs published by the issuers: searched at most once a day, then handled like any other official source.
  const g = globalThis as unknown as { __fdKidSearch?: number };
  let kids: FoundKid[] = [];
  if (!g.__fdKidSearch || Date.now() - g.__fdKidSearch > 20 * 60 * 60 * 1000) {
    g.__fdKidSearch = Date.now();
    const r = await findOfficialKids({ fetch }); // network outside the database queue
    kids = r.found;
    if (r.errors.length) console.warn("[ricerca KID]", r.errors.join("; "));
  }
  for (const o of orgs.rows) {
    if (kids.length) await withDb((db) => registerOfficialKids(db, o.organization_id, kids));
    const who = { userId: o.user_id, organizationId: o.organization_id, role: "owner" as const };
    const ingestPdf = async (productId: string, filename: string, bytes: Uint8Array) => {
      const extraction = await extractPdf(bytes);
      const sha = createHash("sha256").update(bytes).digest("hex");
      if (extraction.sha256 !== sha) return;
      const key = storageKeyFor(o.organization_id, sha);
      await saveFile(key, bytes);
      await withDb((db) => withTenant(db, who, (d) => ingestProductDocument(d, { productId, filename, storageKey: key, extraction })));
    };
    // Each source is a short unit of work so that the app stays responsive while the sync runs.
    await withDb((db) => seedSourceWatch(db, o.organization_id));
    const due = await withDb((db) => dueSources(db, o.organization_id, 20, 80));
    for (const s of due) {
      const r = await checkSource(s, { fetch, ingestPdf }); // network outside the database queue
      await withDb((db) => recordCheck(db, s, r));
      await new Promise((ok) => setTimeout(ok, 1500));
    }
  }
}
