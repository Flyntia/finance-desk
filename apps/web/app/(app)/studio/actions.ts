"use server";
import { createHash } from "node:crypto";
import { redirect } from "next/navigation";
import { setOrgLogo, withTenant } from "@finance-desk/db";
import { validateLogo } from "@finance-desk/reports";
import { requireIdentity } from "@/lib/auth";
import { withDb } from "@/lib/db";
import { saveFile, storageKeyFor } from "@/lib/storage";

export async function logoAction(form: FormData) {
  const id = await requireIdentity();
  if (id.role !== "owner" && id.role !== "admin") redirect("/studio?r=forbidden");
  if (form.get("remove") === "1") {
    await withDb((db) => withTenant(db, id, (d) => setOrgLogo(d, null, null), { allow: ["owner", "admin"] }));
    redirect("/studio?r=removed");
  }
  const file = form.get("logo");
  if (!(file instanceof File) || file.size === 0 || file.size > 300 * 1024) redirect("/studio?r=invalid");
  const bytes = new Uint8Array(await file.arrayBuffer());
  const mime = await validateLogo(bytes); // checks the content, not the file name
  if (!mime) redirect("/studio?r=invalid");
  const key = storageKeyFor(id.organizationId, createHash("sha256").update(bytes).digest("hex"), mime === "image/png" ? "png" : "jpg");
  await saveFile(key, bytes);
  await withDb((db) => withTenant(db, id, (d) => setOrgLogo(d, key, mime), { allow: ["owner", "admin"] }));
  redirect("/studio?r=saved");
}
