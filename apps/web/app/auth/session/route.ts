import { NextResponse } from "next/server";
import { headers } from "next/headers";
import { registerSession, userIdForSubject } from "@finance-desk/db";
import { assertSameOrigin, getVerifiedClaims } from "@/lib/auth";
import { withDb } from "@/lib/db";

// Called by the MFA page right after a successful second factor.
export async function POST() {
  try {
    await assertSameOrigin();
  } catch {
    return NextResponse.json({ error: "forbidden" }, { status: 403 });
  }
  const claims = await getVerifiedClaims();
  if (!claims || claims.aal !== "aal2" || !claims.session_id) {
    return NextResponse.json({ error: "Verifica in due passaggi richiesta." }, { status: 401 });
  }
  const ua = (await headers()).get("user-agent");
  const ok = await withDb(async (db) => {
    const userId = await userIdForSubject(db, claims.sub);
    if (!userId) return false;
    await registerSession(db, userId, claims.session_id!, ua);
    return true;
  });
  if (!ok) return NextResponse.json({ error: "Account non abilitato in Finance Desk. Chiedi a un amministratore." }, { status: 403 });
  return new NextResponse(null, { status: 204 });
}
