"use server";
import { createHash } from "node:crypto";
import { redirect } from "next/navigation";
import { openDirectChat, openStudioChat, sendChatMessage, shareableReports, withTenant } from "@finance-desk/db";
import { requireIdentity } from "@/lib/auth";
import { withDb } from "@/lib/db";
import { saveFile, storageKeyFor } from "@/lib/storage";

const UUID = /^[0-9a-f-]{36}$/;

export async function openDirectAction(form: FormData) {
  const id = await requireIdentity();
  const other = String(form.get("with") ?? "");
  if (!UUID.test(other)) redirect("/chat");
  const t = await withDb((db) => withTenant(db, id, (d) => openDirectChat(d, other)));
  redirect(`/chat?t=${t}`);
}

export async function openStudioAction() {
  const id = await requireIdentity();
  const t = await withDb((db) => withTenant(db, id, (d) => openStudioChat(d)));
  redirect(`/chat?t=${t}`);
}

/** File type by content, never by the name the browser sends. */
function kindOf(b: Uint8Array): { mime: "application/pdf" | "image/png" | "image/jpeg"; ext: "pdf" | "png" | "jpg" } | null {
  if (b[0] === 0x25 && b[1] === 0x50 && b[2] === 0x44 && b[3] === 0x46) return { mime: "application/pdf", ext: "pdf" };
  if (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return { mime: "image/png", ext: "png" };
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return { mime: "image/jpeg", ext: "jpg" };
  return null;
}

export async function sendAction(form: FormData) {
  const id = await requireIdentity();
  const thread = String(form.get("thread") ?? "");
  if (!UUID.test(thread)) redirect("/chat");
  const body = String(form.get("body") ?? "");
  let file: { key: string; name: string; mime: string; size: number } | null = null;
  const f = form.get("file");
  const reportId = String(form.get("report") ?? "");
  if (f instanceof File && f.size > 0) {
    if (f.size > 10 * 1024 * 1024) redirect(`/chat?t=${thread}&e=size`);
    const bytes = new Uint8Array(await f.arrayBuffer());
    const k = kindOf(bytes);
    if (!k) redirect(`/chat?t=${thread}&e=type`);
    const key = storageKeyFor(id.organizationId, createHash("sha256").update(bytes).digest("hex"), k.ext);
    await saveFile(key, bytes);
    file = { key, name: f.name.replace(/[^\p{L}\p{N} ._()-]/gu, "_").slice(0, 200) || `allegato.${k.ext}`, mime: k.mime, size: bytes.length };
  } else if (UUID.test(reportId)) {
    const r = (await withDb((db) => withTenant(db, id, (d) => shareableReports(d, 200), { readOnly: true }))).find((x) => x.id === reportId);
    if (r) file = { key: r.key, name: `${r.title}.pdf`.slice(0, 200), mime: "application/pdf", size: r.size };
  }
  if (!body.trim() && !file) redirect(`/chat?t=${thread}`);
  await withDb((db) => withTenant(db, id, (d) => sendChatMessage(d, thread, body, file)));
  redirect(`/chat?t=${thread}`);
}
