import { parseUuid, withTenant } from "@finance-desk/db";
import { requireIdentity } from "@/lib/auth";
import { withDb } from "@/lib/db";
import { loadFile } from "@/lib/storage";

// Serves the original PDF only to members who can read the document (RLS decides).
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const id = await requireIdentity();
  const did = parseUuid((await params).id);
  if (!did) return new Response("Not found", { status: 404 });
  const row = await withDb((db) =>
    withTenant(db, id, async (d) => (await d.query<{ storage_key: string; original_filename: string }>(
      "SELECT storage_key, original_filename FROM documents WHERE id = $1", [did])).rows[0], { readOnly: true }),
  );
  if (!row) return new Response("Not found", { status: 404 });
  const data = await loadFile(row.storage_key);
  const safeName = row.original_filename.replace(/[^\w.\- ]/g, "_");
  return new Response(new Uint8Array(data), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `inline; filename="${safeName}"`,
      "Content-Security-Policy": "sandbox",
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
