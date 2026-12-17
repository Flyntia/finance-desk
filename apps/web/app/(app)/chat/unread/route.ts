import { chatUnread, withTenant } from "@finance-desk/db";
import { requireIdentity } from "@/lib/auth";
import { withDb } from "@/lib/db";

/** Unread count and latest message, polled by the page for the badge and the browser notification. */
export async function GET() {
  const id = await requireIdentity();
  const u = await withDb((db) => withTenant(db, id, (d) => chatUnread(d), { readOnly: true }));
  return Response.json(u, { headers: { "Cache-Control": "private, no-store" } });
}
