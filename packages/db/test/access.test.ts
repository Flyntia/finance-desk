import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { decideAccess, registerSession, userIdForSubject, type SqlClient } from "../src/index.ts";
import { ORG_A, ORG_B, U, freshDb } from "./fixtures.ts";

let db: SqlClient & { close(): Promise<void> };
beforeAll(async () => {
  db = await freshDb();
  await registerSession(db, U.advisor1A, "s-ok", null);
  await registerSession(db, U.ownerA, "s-owner", null);
  await db.query("INSERT INTO memberships (organization_id, user_id, role) VALUES ($1, $2, 'viewer')", [ORG_B, U.ownerA]);
});
afterAll(async () => db.close());

describe("decideAccess", () => {
  it("no claims → login", async () => {
    expect((await decideAccess(db, null)).kind).toBe("login");
  });
  it("password only (aal1) → MFA required, whatever the role", async () => {
    expect((await decideAccess(db, { sub: "demo|owner.alfa", aal: "aal1", session_id: "s-owner" })).kind).toBe("mfa");
  });
  it("aal2 + registered session → granted with the role from the database", async () => {
    const d = await decideAccess(db, { sub: "demo|advisor1.alfa", aal: "aal2", session_id: "s-ok" });
    expect(d).toEqual({ kind: "granted", identity: { userId: U.advisor1A, organizationId: ORG_A, role: "advisor" } });
  });
  it("aal2 but unregistered/revoked session → login", async () => {
    expect((await decideAccess(db, { sub: "demo|advisor1.alfa", aal: "aal2", session_id: "s-other" })).kind).toBe("login");
  });
  it("valid account but not enabled in Finance Desk → denied", async () => {
    expect((await decideAccess(db, { sub: "supabase-user-not-linked", aal: "aal2", session_id: "x" })).kind).toBe("denied");
  });
  it("multi-organization user → must choose; a valid choice is granted", async () => {
    expect((await decideAccess(db, { sub: "demo|owner.alfa", aal: "aal2", session_id: "s-owner" })).kind).toBe("choose_org");
    const d = await decideAccess(db, { sub: "demo|owner.alfa", aal: "aal2", session_id: "s-owner" }, ORG_B);
    expect(d.kind === "granted" && d.identity.role).toBe("viewer");
  });
  it("userIdForSubject resolves only active users", async () => {
    expect(await userIdForSubject(db, "demo|advisor1.alfa")).toBe(U.advisor1A);
    expect(await userIdForSubject(db, "demo|ex.alfa")).toBeNull();
  });
});
