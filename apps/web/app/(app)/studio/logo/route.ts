import { orgLogo, withTenant } from "@finance-desk/db";
import { requireIdentity } from "@/lib/auth";
import { withDb } from "@/lib/db";
import { loadFile } from "@/lib/storage";

/** The firm's own logo, for the preview on the Studio page. Only members of the firm get it. */
export async function GET() {
  const id = await requireIdentity();
  const logo = await withDb((db) => withTenant(db, id, (d) => orgLogo(d), { readOnly: true }));
  if (!logo) return new Response("Not found", { status: 404 });
  const bytes = await loadFile(logo.key);
  return new Response(new Uint8Array(bytes), {
    headers: { "Content-Type": logo.mime, "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff", "Content-Security-Policy": "sandbox" },
  });
}
