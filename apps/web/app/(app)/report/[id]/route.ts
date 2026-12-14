import { createHash } from "node:crypto";
import { getReport, parseUuid, withTenant } from "@finance-desk/db";
import { requireIdentity } from "@/lib/auth";
import { withDb } from "@/lib/db";
import { loadFile } from "@/lib/storage";

// Serves a generated report only to who can see it (RLS), and only if the file still matches its recorded SHA-256.
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const id = await requireIdentity();
  const rid = parseUuid((await params).id);
  if (!rid) return new Response("Not found", { status: 404 });
  const row = await withDb((db) => withTenant(db, id, (d) => getReport(d, rid), { readOnly: true }));
  if (!row) return new Response("Not found", { status: 404 });
  const data = await loadFile(row.storageKey);
  if (createHash("sha256").update(data).digest("hex") !== row.sha256) return new Response("File alterato o mancante", { status: 500 });
  const name = `${row.title}-${row.id.slice(0, 8)}`.replace(/[^\w.\- ]/g, "_").slice(0, 100);
  return new Response(new Uint8Array(data), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `attachment; filename="${name}.pdf"`,
      "Content-Security-Policy": "sandbox",
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
