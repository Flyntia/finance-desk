import { createHash, randomBytes } from "node:crypto";
import type { SqlClient } from "./index.ts";

const sha = (t: string) => createHash("sha256").update(t).digest("hex");
const EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
export type InviteRole = "admin" | "advisor" | "analyst" | "viewer";

/** Owner's tool (database owner connection). Any earlier pending invitation for the same email is revoked. */
export async function createInvitation(db: SqlClient, x: { orgId: string; email: string; name: string; role?: InviteRole; days?: number }):
  Promise<{ token: string; expiresAt: string }> {
  const email = x.email.trim().toLowerCase();
  if (!EMAIL.test(email)) throw new Error("email non valida");
  const member = await db.query("SELECT 1 FROM memberships m JOIN users u ON u.id = m.user_id WHERE m.organization_id = $1 AND lower(u.email) = $2", [x.orgId, email]);
  if (member.rows.length) throw new Error("questa persona è già nello studio");
  await db.query("UPDATE invitations SET revoked_at = now() WHERE organization_id = $1 AND lower(email) = $2 AND accepted_at IS NULL AND revoked_at IS NULL", [x.orgId, email]);
  const token = randomBytes(32).toString("base64url");
  const r = await db.query<{ e: string }>(
    `INSERT INTO invitations (organization_id, email, display_name, role, token_sha256, expires_at)
     VALUES ($1, $2, $3, $4, $5, now() + make_interval(days => $6)) RETURNING expires_at::text AS e`,
    [x.orgId, email, x.name.trim(), x.role ?? "advisor", sha(token), x.days ?? 7]);
  return { token, expiresAt: r.rows[0]!.e };
}

export interface OpenInvitation { id: string; orgId: string; orgName: string; email: string; name: string; role: InviteRole; expiresAt: string }

/** A valid invitation for this token (not expired, revoked or used), or null. */
export async function openInvitation(db: SqlClient, token: string): Promise<OpenInvitation | null> {
  if (!/^[A-Za-z0-9_-]{40,60}$/.test(token)) return null;
  const r = (await db.query<{ id: string; o: string; on: string; email: string; name: string; role: InviteRole; e: string }>(
    `SELECT i.id, i.organization_id AS o, g.name AS on, i.email, i.display_name AS name, i.role, i.expires_at::text AS e
       FROM invitations i JOIN organizations g ON g.id = i.organization_id
      WHERE i.token_sha256 = $1 AND i.accepted_at IS NULL AND i.revoked_at IS NULL AND i.expires_at > now()`, [sha(token)])).rows[0];
  return r ? { id: r.id, orgId: r.o, orgName: r.on, email: r.email, name: r.name, role: r.role, expiresAt: r.e } : null;
}

export interface SignupProfile {
  name: string; title: string; phone: string; email: string; office: string; website?: string | null;
  logo?: { key: string; mime: "image/png" | "image/jpeg" } | null;
}

/** Checks the advisor card asked at sign-up; returns the Italian message of the first problem, or null. */
export function profileProblem(p: SignupProfile): string | null {
  if (p.name.trim().length < 2 || p.name.length > 120) return "Scrivi nome e cognome.";
  if (p.title.trim().length < 2 || p.title.length > 120) return "Scrivi la qualifica (es. Consulente finanziario).";
  if (!/^\+?[\d\s./-]{6,25}$/.test(p.phone.trim())) return "Scrivi un numero di telefono valido.";
  if (!EMAIL.test(p.email.trim()) || p.email.length > 200) return "Scrivi un'email valida da mostrare nei report.";
  if (p.office.trim().length < 2 || p.office.length > 200) return "Scrivi la sede o l'ufficio.";
  if (p.website && (!/^https?:\/\/[^\s]+$/.test(p.website.trim()) || p.website.length > 200)) return "Il sito deve iniziare con https://";
  return null;
}

/**
 * Completes the sign-up in one transaction: the invitation is locked and checked again, then the user, the membership
 * and the advisor card are created and the invitation is closed. authSubject is the id of the account just created at the
 * identity provider for the invited email.
 */
export async function acceptInvitation(db: SqlClient, token: string, authSubject: string, p: SignupProfile): Promise<string> {
  const problem = profileProblem(p);
  if (problem) throw new Error(problem);
  await db.exec("BEGIN");
  try {
    const inv = (await db.query<{ id: string; o: string; email: string; role: string }>(
      `SELECT id, organization_id AS o, email, role FROM invitations
        WHERE token_sha256 = $1 AND accepted_at IS NULL AND revoked_at IS NULL AND expires_at > now() FOR UPDATE`, [sha(token)])).rows[0];
    if (!inv) throw new Error("Invito non valido o scaduto.");
    const existing = (await db.query<{ id: string; s: string | null }>("SELECT id, auth_subject AS s FROM users WHERE lower(email) = lower($1)", [inv.email])).rows[0];
    let userId: string;
    if (existing) {
      if (existing.s && existing.s !== authSubject) throw new Error("Esiste già un account con questa email: chiedi al titolare.");
      await db.query("UPDATE users SET auth_subject = $2, display_name = $3, is_active = TRUE WHERE id = $1", [existing.id, authSubject, p.name.trim()]);
      userId = existing.id;
    } else {
      userId = (await db.query<{ id: string }>("INSERT INTO users (email, display_name, auth_subject) VALUES ($1, $2, $3) RETURNING id",
        [inv.email, p.name.trim(), authSubject])).rows[0]!.id;
    }
    await db.query("INSERT INTO memberships (organization_id, user_id, role) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING", [inv.o, userId, inv.role]);
    await db.query(
      `INSERT INTO advisor_profiles (organization_id, user_id, title, phone, email, office, website, logo_storage_key, logo_mime)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
       ON CONFLICT (organization_id, user_id) DO UPDATE SET title = EXCLUDED.title, phone = EXCLUDED.phone, email = EXCLUDED.email,
         office = EXCLUDED.office, website = EXCLUDED.website, logo_storage_key = EXCLUDED.logo_storage_key, logo_mime = EXCLUDED.logo_mime, updated_at = now()`,
      [inv.o, userId, p.title.trim(), p.phone.trim(), p.email.trim(), p.office.trim(), p.website?.trim() || null, p.logo?.key ?? null, p.logo?.mime ?? null]);
    await db.query("UPDATE invitations SET accepted_at = now(), accepted_user_id = $2 WHERE id = $1", [inv.id, userId]);
    await db.exec("COMMIT");
    return userId;
  } catch (e) {
    await db.exec("ROLLBACK");
    throw e;
  }
}
