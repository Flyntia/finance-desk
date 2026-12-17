import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { imageMime, myAdvisorProfile, setAdvisorProfile, withTenant, type SqlClient, type TenantIdentity } from "../src/index.ts";
import { ORG_A, ORG_B, U, freshDb } from "./fixtures.ts";

const adv: TenantIdentity = { userId: U.advisor1A, organizationId: ORG_A, role: "advisor" };
const ownerA: TenantIdentity = { userId: U.ownerA, organizationId: ORG_A, role: "owner" };
const ownerB: TenantIdentity = { userId: U.ownerB, organizationId: ORG_B, role: "owner" };
let db: SqlClient & { close(): Promise<void> };
beforeAll(async () => { db = await freshDb(); });
afterAll(async () => db.close());

describe("advisor card on reports", () => {
  it("each advisor gets their own card; without one, just the name", async () => {
    const before = await withTenant(db, adv, (d) => myAdvisorProfile(d), { readOnly: true });
    expect(before.name).not.toBe("");
    expect(before.phone).toBeNull();
    await setAdvisorProfile(db, ORG_A, U.advisor1A, { title: "Consulente finanziario", phone: "+39 000 0000000", logo: { key: `${ORG_A}/${"b".repeat(64)}.png`, mime: "image/png" } });
    const p = await withTenant(db, adv, (d) => myAdvisorProfile(d), { readOnly: true });
    expect(p).toMatchObject({ title: "Consulente finanziario", phone: "+39 000 0000000", logo: { mime: "image/png" } });
    expect((await withTenant(db, ownerA, (d) => myAdvisorProfile(d), { readOnly: true })).phone).toBeNull();
    await setAdvisorProfile(db, ORG_A, U.advisor1A, { phone: null });
    expect((await withTenant(db, adv, (d) => myAdvisorProfile(d), { readOnly: true })).title).toBe("Consulente finanziario");
  });
  it("cards are read-only from the app and not visible to another firm", async () => {
    await expect(withTenant(db, ownerA, (d) => d.query("UPDATE advisor_profiles SET phone = 'x'"))).rejects.toThrow(/permission denied/);
    await expect(withTenant(db, ownerA, (d) => d.query(`INSERT INTO advisor_profiles (organization_id, user_id) VALUES ('${ORG_A}', '${U.ownerA}')`))).rejects.toThrow(/permission denied/);
    expect((await withTenant(db, ownerB, (d) => d.query("SELECT * FROM advisor_profiles"), { readOnly: true })).rows).toEqual([]);
  });
  it("logo must be PNG or JPEG", () => {
    expect(imageMime(new Uint8Array([0x89, 0x50, 0x4e, 0x47]))).toBe("image/png");
    expect(imageMime(new Uint8Array([0xff, 0xd8, 0xff, 0xe0]))).toBe("image/jpeg");
    expect(imageMime(new TextEncoder().encode("<svg"))).toBeNull();
  });
});
