import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { acceptInvitation, createInvitation, myAdvisorProfile, openInvitation, profileProblem, withTenant, type SignupProfile, type SqlClient, type TenantIdentity } from "../src/index.ts";
import { ORG_A, ORG_B, U, freshDb } from "./fixtures.ts";

const ownerA: TenantIdentity = { userId: U.ownerA, organizationId: ORG_A, role: "owner" };
let db: SqlClient & { close(): Promise<void> };
const card: SignupProfile = { name: "Mario Demo", title: "Consulente finanziario", phone: "+39 000 1234567", email: "mario.demo@example.invalid", office: "Ufficio Demo, Torino" };
const SUB = "11111111-2222-3333-4444-555555555555";
beforeAll(async () => { db = await freshDb(); });
afterAll(async () => db.close());

describe("invitations and sign-up", () => {
  it("an invitation opens once, creates the account with its card and cannot be reused", async () => {
    const { token } = await createInvitation(db, { orgId: ORG_A, email: "Mario.Demo@example.invalid", name: "Mario Demo" });
    expect((await db.query("SELECT 1 FROM invitations WHERE token_sha256 = $1", [token])).rows).toEqual([]); // only the hash is stored
    const inv = await openInvitation(db, token);
    expect(inv).toMatchObject({ email: "mario.demo@example.invalid", role: "advisor", orgId: ORG_A });
    const uid = await acceptInvitation(db, token, SUB, card);
    expect((await db.query<{ role: string }>("SELECT role FROM memberships WHERE user_id = $1 AND organization_id = $2", [uid, ORG_A])).rows[0]?.role).toBe("advisor");
    const me = await withTenant(db, { userId: uid, organizationId: ORG_A, role: "advisor" }, (d) => myAdvisorProfile(d), { readOnly: true });
    expect(me).toMatchObject({ name: "Mario Demo", title: "Consulente finanziario", office: "Ufficio Demo, Torino" });
    expect(await openInvitation(db, token)).toBeNull();
    await expect(acceptInvitation(db, token, SUB, card)).rejects.toThrow(/non valido/);
  });
  it("expired, replaced or unknown invitations do not open; existing members are not invited again", async () => {
    const a = await createInvitation(db, { orgId: ORG_B, email: "anna@example.invalid", name: "Anna Demo" });
    const b = await createInvitation(db, { orgId: ORG_B, email: "anna@example.invalid", name: "Anna Demo" });
    expect(await openInvitation(db, a.token)).toBeNull();
    expect(await openInvitation(db, b.token)).not.toBeNull();
    await db.query("UPDATE invitations SET expires_at = now() - interval '1 minute' WHERE organization_id = $1", [ORG_B]);
    expect(await openInvitation(db, b.token)).toBeNull();
    expect(await openInvitation(db, "x".repeat(43))).toBeNull();
    await expect(createInvitation(db, { orgId: ORG_A, email: "mario.demo@example.invalid", name: "Mario" })).rejects.toThrow(/già nello studio/);
  });
  it("a different account cannot take over an existing email", async () => {
    const { token } = await createInvitation(db, { orgId: ORG_B, email: "mario.demo@example.invalid", name: "Mario Demo" });
    await expect(acceptInvitation(db, token, "99999999-2222-3333-4444-555555555555", card)).rejects.toThrow(/Esiste già/);
    expect(await openInvitation(db, token)).not.toBeNull(); // rolled back
  });
  it("the card is checked and invitations are invisible to the app", async () => {
    expect(profileProblem({ ...card, phone: "abc" })).toMatch(/telefono/);
    expect(profileProblem({ ...card, website: "javascript:alert(1)" })).toMatch(/https/);
    expect(profileProblem(card)).toBeNull();
    await expect(withTenant(db, ownerA, (d) => d.query("SELECT * FROM invitations"))).rejects.toThrow(/permission denied/);
  });
});
