"use server";
import { redirect } from "next/navigation";
import { analyzePortfolio } from "@finance-desk/engine";
import { getPortfolio, parseEnum, parseUuid, withTenant } from "@finance-desk/db";
import { portfolioDoc } from "@finance-desk/reports";
import { requireIdentity } from "@/lib/auth";
import { withDb } from "@/lib/db";
import { generateReport, orgAndMe } from "@/lib/reports";

export async function portfolioPdfAction(form: FormData) {
  const id = await requireIdentity();
  const pid = parseUuid(form.get("id"));
  const audience = parseEnum(form.get("audience"), ["client", "internal"] as const) ?? "internal";
  if (!pid) redirect("/clienti");
  const rid = await withDb((db) => withTenant(db, id, async (d) => {
    const p = await getPortfolio(d, pid);
    if (!p) return null;
    const { orgName, me } = await orgAndMe(d);
    const a = analyzePortfolio(p.holdings, p.asOf);
    const data = {
      orgName, preparedBy: me, clientName: p.clientName, name: p.name, asOf: p.asOf, filename: p.filename,
      holdings: p.holdings.map((h) => ({ name: h.name, isin: h.isin, assetClass: h.assetClass, marketValue: h.marketValue, cost: h.ongoingCost ? `${h.ongoingCost.pct.toLocaleString("it-IT")}%` : null })),
      analysis: a.value, formula: a.formula, assumptions: a.assumptions, limits: a.limits,
    };
    return generateReport(d, id.organizationId, (ref, at) => portfolioDoc(data, audience, ref, at), { clientId: p.clientId, sessionId: null, kind: "portfolio", audience, content: data });
  }, { allow: ["owner", "admin", "advisor"] })).catch(() => null);
  redirect(rid ? `/report/${rid}` : `/portafogli/${pid}?r=pdf_error`);
}
