import { NextResponse } from "next/server";
import { revokeOwnSession, userIdForSubject } from "@finance-desk/db";
import { assertSameOrigin, getVerifiedClaims } from "@/lib/auth";
import { withDb } from "@/lib/db";
import { createClient } from "@/lib/supabase/server";

export async function POST(request: Request) {
  try {
    await assertSameOrigin();
  } catch {
    return NextResponse.json({ error: "forbidden" }, { status: 403 });
  }
  const claims = await getVerifiedClaims();
  if (claims?.session_id) {
    await withDb(async (db) => {
      const userId = await userIdForSubject(db, claims.sub);
      if (userId) await revokeOwnSession(db, userId, claims.session_id!);
    });
  }
  const supabase = await createClient();
  await supabase.auth.signOut();
  return NextResponse.redirect(new URL("/login?r=logout", request.url), { status: 303 });
}
