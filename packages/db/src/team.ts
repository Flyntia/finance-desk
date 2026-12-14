import type { SqlClient } from "./index.ts";
import type { Role } from "./tenant.ts";

export interface TeamMember {
  userId: string;
  name: string;
  email: string;
  role: Role;
  active: boolean;
  activeSessions: number;
  assignedClients: number;
}
export interface ClientAssignmentRow {
  clientId: string;
  clientName: string;
  assignees: { userId: string; name: string; level: "primary" | "collaborator" | "read_only" }[];
}

/** Must be called inside withTenant (owner/admin): RLS scopes everything to the current organization. */
export async function listTeam(db: SqlClient): Promise<TeamMember[]> {
  const r = await db.query<TeamMember>(
    `SELECT u.id AS "userId", u.display_name AS name, u.email, m.role, u.is_active AS active,
            (SELECT count(*)::int FROM user_sessions s WHERE s.user_id = u.id AND s.revoked_at IS NULL) AS "activeSessions",
            (SELECT count(*)::int FROM client_assignments a WHERE a.user_id = u.id AND a.organization_id = m.organization_id) AS "assignedClients"
       FROM memberships m JOIN users u ON u.id = m.user_id
      WHERE m.organization_id = app_current_org_id()
      ORDER BY array_position(ARRAY['owner','admin','advisor','analyst','viewer'], m.role), u.display_name`,
  );
  return r.rows;
}

export async function listAssignments(db: SqlClient): Promise<ClientAssignmentRow[]> {
  const r = await db.query<{ clientId: string; clientName: string; assignees: ClientAssignmentRow["assignees"] | null }>(
    `SELECT c.id AS "clientId", c.display_name AS "clientName",
            (SELECT json_agg(json_build_object('userId', u.id, 'name', u.display_name, 'level', a.access_level) ORDER BY u.display_name)
               FROM client_assignments a JOIN users u ON u.id = a.user_id WHERE a.client_id = c.id) AS assignees
       FROM clients c WHERE c.organization_id = app_current_org_id() ORDER BY c.display_name`,
  );
  return r.rows.map((x) => ({ ...x, assignees: x.assignees ?? [] }));
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const ROLES = ["owner", "admin", "advisor", "analyst", "viewer"] as const;
export const LEVELS = ["primary", "collaborator", "read_only"] as const;

/** Strict parsing of untrusted form values. Returns null when invalid. */
export function parseUuid(v: unknown): string | null {
  return typeof v === "string" && UUID_RE.test(v) ? v.toLowerCase() : null;
}
export function parseEnum<T extends string>(v: unknown, allowed: readonly T[]): T | null {
  return typeof v === "string" && (allowed as readonly string[]).includes(v) ? (v as T) : null;
}
