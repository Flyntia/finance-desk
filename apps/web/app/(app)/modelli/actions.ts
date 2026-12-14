"use server";
import { redirect } from "next/navigation";
import { parseEnum, parseUuid, saveTemplate, setTemplateApproval, withTenant, PURPOSES } from "@finance-desk/db";
import { requireIdentity } from "@/lib/auth";
import { withDb } from "@/lib/db";

export async function saveTemplateAction(form: FormData) {
  const id = await requireIdentity();
  const purpose = parseEnum(form.get("purpose"), PURPOSES);
  if (!purpose) redirect("/modelli?r=invalid");
  try {
    await withDb((db) => withTenant(db, id, (d) => saveTemplate(d, {
      id: parseUuid(form.get("id")), name: String(form.get("name") ?? ""), purpose, body: String(form.get("body") ?? ""),
    }), { allow: ["owner", "admin", "advisor"] }));
  } catch (e) {
    redirect(`/modelli?r=${e instanceof RangeError ? "invalid" : "forbidden"}`);
  }
  redirect("/modelli?r=saved");
}

export async function approveTemplateAction(form: FormData) {
  const id = await requireIdentity();
  const tpl = parseUuid(form.get("id"));
  const status = parseEnum(form.get("status"), ["approved", "rejected", "internal_draft"] as const);
  if (!tpl || !status) redirect("/modelli?r=invalid");
  try {
    await withDb((db) => withTenant(db, id, (d) => setTemplateApproval(d, tpl, status), { allow: ["owner", "admin"] }));
  } catch {
    redirect("/modelli?r=forbidden");
  }
  redirect(`/modelli?r=${status}`);
}
