"use server";
import { redirect } from "next/navigation";
import { markRadarReviewed, parseUuid, withTenant } from "@finance-desk/db";
import { requireIdentity } from "@/lib/auth";
import { withDb } from "@/lib/db";

export async function markSeenAction(formData: FormData) {
  const id = await requireIdentity();
  const vid = parseUuid(String(formData.get("id") ?? ""));
  if (!vid) redirect("/novita");
  if (id.role !== "owner" && id.role !== "admin") redirect(`/novita/${vid}?r=forbidden`);
  await withDb((db) => withTenant(db, id, (d) => markRadarReviewed(d, vid, id.userId)));
  redirect(`/novita/${vid}?r=seen`);
}
