import type { SqlClient } from "./index.ts";

export type Role = "owner" | "admin" | "advisor" | "analyst" | "viewer";

/** Identity verified server-side. Never build this from browser-supplied values. */
export interface TenantIdentity {
  userId: string;
  organizationId: string;
  role: Role;
}

export type AuthErrorCode = "unknown_subject" | "no_membership" | "organization_required" | "forbidden" | "session_revoked";

export class AuthError extends Error {
  readonly code: AuthErrorCode;
  constructor(code: AuthErrorCode, message: string) {
    super(message);
    this.code = code;
    this.name = "AuthError";
  }
}

async function tx<T>(db: SqlClient, fn: () => Promise<T>, commit: boolean): Promise<T> {
  await db.exec("BEGIN");
  try {
    const r = await fn();
    await db.exec(commit ? "COMMIT" : "ROLLBACK");
    return r;
  } catch (err) {
    await db.exec("ROLLBACK");
    throw err;
  }
}

/**
 * Resolves a verified auth subject to a Finance Desk identity, running as the application role.
 * `requestedOrgId` may come from the UI (org switcher) and is only accepted if the user is an active member.
 */
export async function resolveIdentity(
  db: SqlClient,
  authSubject: string,
  requestedOrgId?: string,
  authSessionId?: string,
): Promise<TenantIdentity> {
  return tx(
    db,
    async () => {
      await db.exec("SET LOCAL ROLE finance_desk_app");
      const u = await db.query<{ id: string | null }>("SELECT app_user_id_for_subject($1) AS id", [authSubject]);
      const userId = u.rows[0]?.id;
      if (!userId) throw new AuthError("unknown_subject", "Utente non abilitato o disattivato.");
      await db.query("SELECT set_config('app.user_id', $1, true)", [userId]);
      if (authSessionId !== undefined) {
        const s = await db.query<{ ok: boolean }>("SELECT app_session_active($1) AS ok", [authSessionId]);
        if (!s.rows[0]?.ok) throw new AuthError("session_revoked", "Sessione scaduta o revocata: accedi di nuovo.");
      }
      const { rows } = await db.query<{ organization_id: string; role: Role }>(
        "SELECT organization_id, role FROM app_user_organizations() ORDER BY organization_id",
      );
      if (rows.length === 0) throw new AuthError("no_membership", "Nessuno studio associato a questo utente.");
      const pick = requestedOrgId ? rows.find((r) => r.organization_id === requestedOrgId) : rows.length === 1 ? rows[0] : undefined;
      if (!pick) {
        throw requestedOrgId
          ? new AuthError("no_membership", "Non fai parte di questo studio.")
          : new AuthError("organization_required", "Scegli lo studio con cui lavorare.");
      }
      return { userId, organizationId: pick.organization_id, role: pick.role };
    },
    false,
  );
}

/**
 * Runs `fn` inside one transaction as finance_desk_app with the verified identity.
 * Re-checks the membership inside the transaction (it may have been revoked since resolution).
 */
export async function withTenant<T>(
  db: SqlClient,
  id: TenantIdentity,
  fn: (db: SqlClient) => Promise<T>,
  opts: { allow?: Role[]; readOnly?: boolean } = {},
): Promise<T> {
  return tx(
    db,
    async () => {
      await db.query("SELECT set_config('app.user_id', $1, true), set_config('app.organization_id', $2, true)", [
        id.userId,
        id.organizationId,
      ]);
      await db.exec("SET LOCAL ROLE finance_desk_app");
      if (opts.readOnly) await db.exec("SET TRANSACTION READ ONLY");
      const r = await db.query<{ role: Role | null }>("SELECT app_current_role() AS role");
      const role = r.rows[0]?.role ?? null;
      if (!role) throw new AuthError("forbidden", "Accesso non più valido per questo studio.");
      if (opts.allow && !opts.allow.includes(role)) throw new AuthError("forbidden", "Operazione non consentita al tuo ruolo.");
      return fn(db);
    },
    !opts.readOnly,
  );
}

/** Appends an audit event for the current identity. Must be called inside withTenant. */
export async function audit(
  db: SqlClient,
  action: string,
  objectType: string,
  objectId: string | null,
  details: Record<string, unknown> = {},
): Promise<void> {
  await db.query(
    `INSERT INTO audit_events (organization_id, actor_user_id, action, object_type, object_id, details)
     VALUES (app_current_org_id(), app_current_user_id(), $1, $2, $3, $4::jsonb)`,
    [action, objectType, objectId, JSON.stringify(details)],
  );
}

/** Called once after a successful login (and MFA) with the provider's session id. */
export async function registerSession(
  db: SqlClient,
  userId: string,
  authSessionId: string,
  userAgent: string | null,
): Promise<void> {
  await tx(
    db,
    async () => {
      await db.query("SELECT set_config('app.user_id', $1, true)", [userId]);
      await db.exec("SET LOCAL ROLE finance_desk_app");
      await db.query(
        `INSERT INTO user_sessions (user_id, auth_session_id, user_agent) VALUES ($1, $2, $3)
         ON CONFLICT (auth_session_id) DO NOTHING`,
        [userId, authSessionId, userAgent?.slice(0, 300) ?? null],
      );
    },
    true,
  );
}

/** Logout: the user revokes their own current session. */
export async function revokeOwnSession(db: SqlClient, userId: string, authSessionId: string): Promise<void> {
  await tx(
    db,
    async () => {
      await db.query("SELECT set_config('app.user_id', $1, true)", [userId]);
      await db.exec("SET LOCAL ROLE finance_desk_app");
      await db.query(
        `UPDATE user_sessions SET revoked_at = now(), revoked_by = $1, revoke_reason = 'logout'
         WHERE auth_session_id = $2 AND user_id = $1 AND revoked_at IS NULL`,
        [userId, authSessionId],
      );
    },
    true,
  );
}
