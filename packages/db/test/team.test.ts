import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { withTenant, type SqlClient, type TenantIdentity } from "../src/index.ts";
import { C, ORG_A, U, freshDb } from "./fixtures.ts";

let db: SqlClient & { close(): Promise<void> };
beforeAll(async () => {
  db = await freshDb();
});
afterAll(async () => db.close());

const owner: TenantIdentity = { userId: U.ownerA, organizationId: ORG_A, role: "owner" };
const admin: TenantIdentity = { userId: U.adminA, organizationId: ORG_A, role: "admin" };
const roleOf = async (u: string) =>
  withTenant(db, owner, async (d) => (await d.query<{ role: string }>("SELECT role FROM memberships WHERE user_id = $1 AND organization_id = $2", [u, ORG_A])).rows[0]?.role);

describe("role changes", () => {
  it("an admin cannot demote an owner", async () => {
    await withTenant(db, admin, (d) => d.query("UPDATE memberships SET role = 'viewer' WHERE user_id = $1", [U.ownerA])).catch(() => undefined);
    expect(await roleOf(U.ownerA)).toBe("owner");
  });

  it("the last owner cannot demote themselves", async () => {
    await expect(withTenant(db, owner, (d) => d.query("UPDATE memberships SET role = 'admin' WHERE user_id = $1", [U.ownerA]))).rejects.toThrow(/last owner/);
  });

  it("app_set_member_role changes a role and audits it", async () => {
    await withTenant(db, admin, (d) => d.query("SELECT app_set_member_role($1, 'analyst')", [U.advisor2A]));
    expect(await roleOf(U.advisor2A)).toBe("analyst");
    const ev = await withTenant(db, owner, async (d) =>
      (await d.query<{ details: { from: string; to: string } }>("SELECT details FROM audit_events WHERE action = 'member.role_changed'")).rows,
    );
    expect(ev[0]!.details).toEqual({ from: "advisor", to: "analyst" });
  });

  it("an admin cannot promote to owner through the function either", async () => {
    await expect(withTenant(db, admin, (d) => d.query("SELECT app_set_member_role($1, 'owner')", [U.viewerA]))).rejects.toThrow(/only an owner/);
  });
});

describe("client assignments", () => {
  it("cannot assign a client of another organization", async () => {
    await expect(
      withTenant(db, owner, (d) => d.query("INSERT INTO client_assignments (organization_id, client_id, user_id) VALUES ($1, $2, $3)", [ORG_A, C.b1, U.advisor1A])),
    ).rejects.toThrow(/same organization/);
  });

  it("cannot assign to someone who is not a member", async () => {
    await expect(
      withTenant(db, owner, (d) => d.query("INSERT INTO client_assignments (organization_id, client_id, user_id) VALUES ($1, $2, $3)", [ORG_A, C.a3, U.advisorB])),
    ).rejects.toThrow(/same organization/);
  });

  it("valid assignment gives the advisor access, and it is audited", async () => {
    await withTenant(db, admin, (d) => d.query("SELECT app_assign_client($1, $2, 'primary')", [C.a3, U.advisor1A]));
    const seen = await withTenant(db, { userId: U.advisor1A, organizationId: ORG_A, role: "advisor" }, async (d) => (await d.query("SELECT id FROM clients")).rows.length);
    expect(seen).toBe(2);
    await withTenant(db, admin, (d) => d.query("SELECT app_unassign_client($1, $2)", [C.a3, U.advisor1A]));
    const after = await withTenant(db, { userId: U.advisor1A, organizationId: ORG_A, role: "advisor" }, async (d) => (await d.query("SELECT id FROM clients")).rows.length);
    expect(after).toBe(1);
    const n = await withTenant(db, owner, async (d) => (await d.query("SELECT 1 FROM audit_events WHERE action IN ('client.assigned','client.unassigned')")).rows.length);
    expect(n).toBe(2);
  });
});

describe("team listing", async () => {
  const { listTeam, listAssignments, parseUuid, parseEnum, ROLES } = await import("../src/index.ts");
  it("lists only the current organization's members and clients", async () => {
    const t = await withTenant(db, owner, (d) => listTeam(d), { readOnly: true });
    expect(t.map((m) => m.userId)).not.toContain(U.advisorB);
    expect(t[0]!.role).toBe("owner");
    const a = await withTenant(db, owner, (d) => listAssignments(d), { readOnly: true });
    expect(a.map((c) => c.clientId)).not.toContain(C.b1);
    expect(a.find((c) => c.clientId === C.a1)!.assignees.length).toBeGreaterThan(0);
  });
  it("parses form values strictly", () => {
    expect(parseUuid("x' OR 1=1")).toBeNull();
    expect(parseUuid(U.ownerA.toUpperCase())).toBe(U.ownerA);
    expect(parseEnum("superuser", ROLES)).toBeNull();
    expect(parseEnum("viewer", ROLES)).toBe("viewer");
  });
});
