import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { AuthError, audit, resolveIdentity, withTenant, type SqlClient, type TenantIdentity } from "../src/index.ts";
import { C, ORG_A, ORG_B, U, freshDb } from "./fixtures.ts";

let db: SqlClient & { close(): Promise<void> };
beforeAll(async () => {
  db = await freshDb();
  // a user that belongs to two organizations
  await db.query("INSERT INTO memberships (organization_id, user_id, role) VALUES ($1, $2, 'viewer')", [ORG_B, U.ownerA]);
});
afterAll(async () => db.close());

const code = async (p: Promise<unknown>) => {
  try {
    await p;
    return "ok";
  } catch (e) {
    return e instanceof AuthError ? e.code : `other:${(e as Error).message}`;
  }
};

describe("resolveIdentity", () => {
  it("maps a verified subject to user, organization and role", async () => {
    expect(await resolveIdentity(db, "demo|advisor1.alfa")).toEqual({ userId: U.advisor1A, organizationId: ORG_A, role: "advisor" });
  });

  it("rejects unknown and deactivated subjects", async () => {
    expect(await code(resolveIdentity(db, "demo|nobody"))).toBe("unknown_subject");
    expect(await code(resolveIdentity(db, "demo|ex.alfa"))).toBe("unknown_subject");
  });

  it("requires an explicit choice for multi-organization users", async () => {
    expect(await code(resolveIdentity(db, "demo|owner.alfa"))).toBe("organization_required");
    expect((await resolveIdentity(db, "demo|owner.alfa", ORG_B)).role).toBe("viewer");
    expect((await resolveIdentity(db, "demo|owner.alfa", ORG_A)).role).toBe("owner");
  });

  it("refuses an organization the user does not belong to", async () => {
    expect(await code(resolveIdentity(db, "demo|advisor1.alfa", ORG_B))).toBe("no_membership");
  });
});

describe("withTenant", () => {
  const advisor: TenantIdentity = { userId: U.advisor1A, organizationId: ORG_A, role: "advisor" };

  it("runs queries under RLS with the verified identity", async () => {
    const rows = await withTenant(db, advisor, async (d) => (await d.query<{ id: string }>("SELECT id FROM clients")).rows);
    expect(rows.map((r) => r.id)).toEqual([C.a1]);
  });

  it("ignores a role claimed by the caller: the database decides", async () => {
    const forged: TenantIdentity = { ...advisor, role: "owner" };
    const rows = await withTenant(db, forged, async (d) => (await d.query("SELECT id FROM clients")).rows);
    expect(rows).toHaveLength(1);
    expect(await code(withTenant(db, forged, async () => 1, { allow: ["owner"] }))).toBe("forbidden");
  });

  it("fails closed when the membership was revoked after resolution", async () => {
    const forged: TenantIdentity = { userId: U.advisor1A, organizationId: ORG_B, role: "advisor" };
    expect(await code(withTenant(db, forged, async () => 1))).toBe("forbidden");
  });

  it("commits writes and records audit events", async () => {
    await withTenant(db, advisor, async (d) => {
      await d.query("INSERT INTO client_tasks (organization_id, client_id, task_type, title) VALUES ($1, $2, 'call', 'M1 test')", [ORG_A, C.a1]);
      await audit(d, "task.created", "client_task", null, { title: "M1 test" });
    });
    const owner: TenantIdentity = { userId: U.ownerA, organizationId: ORG_A, role: "owner" };
    const ev = await withTenant(db, owner, async (d) =>
      (await d.query<{ actor_user_id: string; action: string }>("SELECT actor_user_id, action FROM audit_events WHERE action = 'task.created'")).rows,
    );
    expect(ev).toEqual([{ actor_user_id: U.advisor1A, action: "task.created" }]);
  });

  it("rolls back everything if the work fails", async () => {
    await expect(
      withTenant(db, advisor, async (d) => {
        await d.query("INSERT INTO client_tasks (organization_id, client_id, task_type, title) VALUES ($1, $2, 'call', 'rollback me')", [ORG_A, C.a1]);
        throw new Error("boom");
      }),
    ).rejects.toThrow("boom");
    const n = await withTenant(db, advisor, async (d) => (await d.query("SELECT 1 FROM client_tasks WHERE title = 'rollback me'")).rows.length);
    expect(n).toBe(0);
  });

  it("read-only mode refuses writes", async () => {
    await expect(
      withTenant(db, advisor, (d) => d.query("INSERT INTO client_tasks (organization_id, client_id, task_type, title) VALUES ($1, $2, 'call', 'x')", [ORG_A, C.a1]), { readOnly: true }),
    ).rejects.toThrow(/read-only/);
  });
});
