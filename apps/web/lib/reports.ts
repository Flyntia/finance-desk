import "server-only";
import { createHash, randomUUID } from "node:crypto";
import { myAdvisorProfile, orgLogo, recordReport, type ReportInput, type SqlClient } from "@finance-desk/db";
import { renderPdf, TEMPLATE_VERSION, type ReportDoc } from "@finance-desk/reports";
import { loadFile, saveFile, storageKeyFor } from "./storage";

/**
 * Renders a report, stores the PDF (content-addressed) and records it, all in the caller's tenant transaction.
 * The reference printed on every page is the record's own id.
 */
export async function generateReport(
  d: SqlClient, orgId: string,
  build: (reference: string, createdAt: string) => ReportDoc,
  meta: Pick<ReportInput, "clientId" | "sessionId" | "kind" | "audience" | "content">,
): Promise<string> {
  const id = randomUUID();
  const doc = build(id.slice(0, 8).toUpperCase(), new Date().toISOString());
  // The signed-in advisor's own card and logo; the firm logo when the advisor has none.
  const me = await myAdvisorProfile(d);
  if (me.name) doc.advisor = { name: me.name, title: me.title, phone: me.phone, email: me.email, office: me.office, website: me.website };
  const logo = me.logo ?? await orgLogo(d);
  if (logo) doc.logo = { bytes: new Uint8Array(await loadFile(logo.key)), mime: logo.mime };
  const pdf = await renderPdf(doc);
  const sha256 = createHash("sha256").update(pdf).digest("hex");
  const storageKey = storageKeyFor(orgId, sha256);
  const rid = await recordReport(d, { id, ...meta, templateVersion: TEMPLATE_VERSION, title: doc.title, sha256, storageKey, byteSize: pdf.byteLength });
  await saveFile(storageKey, pdf); // after the insert: a refused report leaves no file behind
  return rid;
}

export async function orgAndMe(d: SqlClient): Promise<{ orgName: string; me: string }> {
  const r = await d.query<{ o: string; u: string }>(
    "SELECT (SELECT name FROM organizations WHERE id = app_current_org_id()) AS o, (SELECT display_name FROM users WHERE id = app_current_user_id()) AS u");
  return { orgName: r.rows[0]?.o ?? "", me: r.rows[0]?.u ?? "" };
}
