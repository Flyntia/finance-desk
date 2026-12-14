import type { SqlClient } from "./index.ts";
import { AuthError, resolveIdentity, type TenantIdentity } from "./tenant.ts";

/** The subset of verified JWT claims Finance Desk relies on (Supabase Auth). */
export interface VerifiedClaims {
  sub: string;
  aal?: string;
  session_id?: string;
}

export type AccessDecision =
  | { kind: "granted"; identity: TenantIdentity }
  | { kind: "login"; reason: string }
  | { kind: "mfa"; reason: string }
  | { kind: "choose_org"; reason: string }
  | { kind: "denied"; reason: string };

/**
 * Single access gate for every protected page and action.
 * Claims MUST come from a verified token (supabase.auth.getClaims()), never from request input.
 * Policy: MFA is mandatory for every operational account (brief §2), sessions must be registered and active.
 */
export async function decideAccess(
  db: SqlClient,
  claims: VerifiedClaims | null,
  requestedOrgId?: string,
): Promise<AccessDecision> {
  if (!claims?.sub) return { kind: "login", reason: "Accedi per continuare." };
  if (claims.aal !== "aal2") return { kind: "mfa", reason: "Completa la verifica in due passaggi." };
  if (!claims.session_id) return { kind: "login", reason: "Sessione non valida." };
  try {
    const identity = await resolveIdentity(db, claims.sub, requestedOrgId, claims.session_id);
    return { kind: "granted", identity };
  } catch (e) {
    if (!(e instanceof AuthError)) throw e;
    switch (e.code) {
      case "session_revoked":
        return { kind: "login", reason: e.message };
      case "organization_required":
        return { kind: "choose_org", reason: e.message };
      default:
        return { kind: "denied", reason: e.message };
    }
  }
}

/** Resolves only the user id (used to register a session right after MFA). */
export async function userIdForSubject(db: SqlClient, subject: string): Promise<string | null> {
  await db.exec("BEGIN");
  try {
    await db.exec("SET LOCAL ROLE finance_desk_app");
    const r = await db.query<{ id: string | null }>("SELECT app_user_id_for_subject($1) AS id", [subject]);
    return r.rows[0]?.id ?? null;
  } finally {
    await db.exec("ROLLBACK");
  }
}
