"use server";
import { redirect } from "next/navigation";
import { MATCH_STATUSES, parseEnum, parseUuid, refreshOpportunities, setMatchStatus, withTenant } from "@finance-desk/db";
import { requireIdentity } from "@/lib/auth";
import { withDb } from "@/lib/db";

export async function refreshAction(form: FormData) {
  const id = await requireIdentity();
  const product = parseUuid(form.get("product"));
  if (!product) redirect("/opportunita?r=invalid");
  let n: { matched: number } | null = null;
  try {
    n = await withDb((db) => withTenant(db, id, (d) => refreshOpportunities(d, product), { allow: ["owner", "admin", "advisor"] }));
  } catch {
    redirect("/opportunita?r=forbidden");
  }
  redirect(n ? `/opportunita?r=refreshed&n=${n.matched}` : "/opportunita?r=invalid");
}

export async function matchStatusAction(form: FormData) {
  const id = await requireIdentity();
  const match = parseUuid(form.get("id"));
  const status = parseEnum(form.get("status"), MATCH_STATUSES);
  if (!match || !status) redirect("/opportunita?r=invalid");
  let ok = false;
  try {
    ok = await withDb((db) => withTenant(db, id, (d) => setMatchStatus(d, match, status), { allow: ["owner", "admin", "advisor"] }));
  } catch {
    redirect("/opportunita?r=forbidden");
  }
  redirect(`/opportunita?r=${ok ? status : "forbidden"}`);
}
