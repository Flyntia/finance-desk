import { chatFile, withTenant } from "@finance-desk/db";
import { requireIdentity } from "@/lib/auth";
import { withDb } from "@/lib/db";
import { loadFile } from "@/lib/storage";

/** A file attached in a conversation: only its participants get it (RLS). */
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const id = await requireIdentity();
  const { id: mid } = await params;
  if (!/^[0-9a-f-]{36}$/.test(mid)) return new Response("Not found", { status: 404 });
  const f = await withDb((db) => withTenant(db, id, (d) => chatFile(d, mid), { readOnly: true }));
  if (!f) return new Response("Not found", { status: 404 });
  const bytes = await loadFile(f.key);
  return new Response(new Uint8Array(bytes), {
    headers: {
      "Content-Type": f.mime, "Content-Disposition": `inline; filename*=UTF-8''${encodeURIComponent(f.name)}`,
      "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff", "Content-Security-Policy": "sandbox",
    },
  });
}
