import "server-only";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { decideAccess, type TenantIdentity, type VerifiedClaims } from "@finance-desk/db";
import { createClient } from "./supabase/server";
import { withDb } from "./db";

/** Verified claims from the Supabase token (signature checked by getClaims), or null. */
export async function getVerifiedClaims(): Promise<VerifiedClaims | null> {
  const supabase = await createClient();
  const { data } = await supabase.auth.getClaims();
  const c = data?.claims;
  if (!c?.sub) return null;
  return { sub: c.sub, aal: c.aal, session_id: c.session_id };
}

/** Gate for every protected page/action. Never returns without a fully verified identity. */
export async function requireIdentity(): Promise<TenantIdentity> {
  const claims = await getVerifiedClaims();
  const org = (await cookies()).get("fd_org")?.value;
  const d = await withDb((db) => decideAccess(db, claims, org));
  if (d.kind === "granted") return d.identity;
  if (d.kind === "mfa") redirect("/mfa");
  // Only fixed codes travel in the URL: the login page maps them to its own texts (no free text injection).
  redirect(`/login?r=${!claims ? "login" : d.kind === "login" ? "session" : d.kind}`);
}

/** Basic CSRF defence for state-changing route handlers: same-origin requests only. */
export async function assertSameOrigin(): Promise<void> {
  const h = await headers();
  const origin = h.get("origin");
  const host = h.get("x-forwarded-host") ?? h.get("host");
  if (!origin || !host || new URL(origin).host !== host) throw new Error("cross-origin request refused");
}
