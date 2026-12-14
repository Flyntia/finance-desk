"use server";
import { redirect } from "next/navigation";
import { deletePortfolio, getPortfolio, parseUuid, withTenant } from "@finance-desk/db";
import { requireIdentity } from "@/lib/auth";
import { withDb } from "@/lib/db";

export async function deletePortfolioAction(form: FormData) {
  const id = await requireIdentity();
  const pid = parseUuid(form.get("id"));
  if (!pid) redirect("/clienti");
  const clientId = await withDb((db) => withTenant(db, id, async (d) => {
      const p = await getPortfolio(d, pid);
      return p && (await deletePortfolio(d, pid)) ? p.clientId : null;
    }, { allow: ["owner", "admin", "advisor"] })).catch(() => null);
  redirect(clientId ? `/clienti/${clientId}?r=portfolio_deleted` : `/portafogli/${pid}?r=forbidden`);
}
