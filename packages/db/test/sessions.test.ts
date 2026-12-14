import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { AuthError, registerSession, resolveIdentity, revokeOwnSession, withTenant, type SqlClient, type TenantIdentity } from "../src/index.ts";
import { C, ORG_A, U, freshDb } from "./fixtures.ts";

let db: SqlClient & { close(): Promise<void> };
beforeAll(async () => {
  db = await freshDb();
});
afterAll(async () => db.close());

const owner: TenantIdentity = { userId: U.ownerA, organizationId: ORG_A, role: "owner" };
const admin: TenantIdentity = { userId: U.adminA, organizationId: ORG_A, role: "admin" };
const advisor: TenantIdentity = { userId: U.advisor1A, organizationId: ORG_A, role: "advisor" };
const code = async (p: Promise<unknown>) => {
  try {
    await p;
    return "ok";
  } catch (e) {
    return e instanceof AuthError ? e.code : (e as Error).message;
  }
};

describe("session registry", () => {
  it("an unregistered session is rejected, a registered one accepted", async () => {
    expect(await code(resolveIdentity(db, "demo|advisor1.alfa", undefined, "sess-unknown"))).toBe("session_revoked");
    await registerSession(db, U.advisor1A, "sess-adv-phone", "iPhone");
    expect(await code(resolveIdentity(db, "demo|advisor1.alfa", undefined, "sess-adv-phone"))).toBe("ok");
  });

  it("a session id belonging to another user is rejected", async () => {
    expect(await code(resolveIdentity(db, "demo|advisor2.alfa", undefined, "sess-adv-phone"))).toBe("session_revoked");
  });

  it("logout revokes only the current session", async () => {
    await registerSession(db, U.advisor1A, "sess-adv-laptop", "Mac");
    await revokeOwnSession(db, U.advisor1A, "sess-adv-laptop");
    expect(await code(resolveIdentity(db, "demo|advisor1.alfa", undefined, "sess-adv-laptop"))).toBe("session_revoked");
    expect(await code(resolveIdentity(db, "demo|advisor1.alfa", undefined, "sess-adv-phone"))).toBe("ok");
  });

  it("a revoked session cannot be reactivated", async () => {
    await expect(
      withTenant(db, advisor, (d) => d.query("UPDATE user_sessions SET revoked_at = NULL WHERE auth_session_id = 'sess-adv-laptop'")),
    ).rejects.toThrow(/cannot be reactivated/);
  });

  it("users cannot register sessions for someone else", async () => {
    await expect(
      withTenant(db, advisor, (d) => d.query("INSERT INTO user_sessions (user_id, auth_session_id) VALUES ($1, 'forged')", [U.ownerA])),
    ).rejects.toThrow(/row-level security/);
  });
});

describe("revocation by owner/admin", () => {
  it("an advisor cannot revoke others", async () => {
    await expect(withTenant(db, advisor, (d) => d.query("SELECT app_revoke_user_sessions($1, 'x')", [U.advisor2A]))).rejects.toThrow(/forbidden/);
  });

  it("an admin cannot revoke an owner", async () => {
    await expect(withTenant(db, admin, (d) => d.query("SELECT app_revoke_user_sessions($1, 'x')", [U.ownerA]))).rejects.toThrow(/only an owner/);
  });

  it("an admin logs a member out of every device, and it is audited", async () => {
    await registerSession(db, U.advisor1A, "sess-adv-tablet", "iPad");
    const n = await withTenant(db, admin, async (d) =>
      (await d.query<{ n: number }>("SELECT app_revoke_user_sessions($1, 'device lost') AS n", [U.advisor1A])).rows[0]!.n,
    );
    expect(n).toBe(2); // phone + tablet (laptop was already logged out)
    expect(await code(resolveIdentity(db, "demo|advisor1.alfa", undefined, "sess-adv-phone"))).toBe("session_revoked");
    const ev = await withTenant(db, owner, async (d) =>
      (await d.query<{ details: { sessions: number } }>("SELECT details FROM audit_events WHERE action = 'user.sessions_revoked'")).rows,
    );
    expect(ev[0]!.details.sessions).toBe(2);
  });
});

describe("member removal", () => {
  it("removes membership, assignments and sessions; the user loses all access", async () => {
    await registerSession(db, U.advisor2A, "sess-adv2", null);
    await withTenant(db, admin, (d) => d.query("SELECT app_remove_member($1, 'left the firm')", [U.advisor2A]));
    expect(await code(resolveIdentity(db, "demo|advisor2.alfa"))).toBe("no_membership");
    const left = await withTenant(db, owner, async (d) => ({
      assignments: (await d.query("SELECT 1 FROM client_assignments WHERE user_id = $1", [U.advisor2A])).rows.length,
      clientStillThere: (await d.query("SELECT 1 FROM clients WHERE id = $1", [C.a2])).rows.length,
    }));
    expect(left).toEqual({ assignments: 0, clientStillThere: 1 });
  });

  it("the last owner cannot be removed, nor by an admin", async () => {
    await expect(withTenant(db, owner, (d) => d.query("SELECT app_remove_member($1, 'x')", [U.ownerA]))).rejects.toThrow(/last owner/);
    await expect(withTenant(db, admin, (d) => d.query("SELECT app_remove_member($1, 'x')", [U.ownerA]))).rejects.toThrow(/only an owner/);
  });

  it("cannot remove users of another organization", async () => {
    await expect(withTenant(db, owner, (d) => d.query("SELECT app_remove_member($1, 'x')", [U.advisorB]))).rejects.toThrow(/not a member/);
  });
});
