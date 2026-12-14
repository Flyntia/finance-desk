import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { academyCards, recordAcademyAnswer, withTenant, type SqlClient, type TenantIdentity } from "../src/index.ts";
import { advisor, analyst, buildCatalog } from "./catalog-fixture.ts";
import { ORG_A, ORG_B, U, freshDb } from "./fixtures.ts";

const KEYS = ["sri", "ongoing_costs_pct", "entry_costs_pct", "recommended_holding_years", "isin"];
const advisor2: TenantIdentity = { userId: U.advisor2A, organizationId: ORG_A, role: "advisor" };
const ownerB: TenantIdentity = { userId: U.ownerB, organizationId: ORG_B, role: "owner" };
let db: SqlClient & { close(): Promise<void> };
beforeAll(async () => {
  db = await freshDb();
  await buildCatalog(db);
});
afterAll(async () => db.close());

describe("academy cards", () => {
  it("only verified facts of current documents become cards, each with source", async () => {
    const cards = await withTenant(db, advisor, (d) => academyCards(d, KEYS), { readOnly: true });
    // global: isin, sri, ongoing, entry, years (5) · bond: sri, ongoing, years (3; entry not verified) · policy: ongoing, years (2; sri not verified)
    expect(cards).toHaveLength(10);
    expect(cards.every((c) => c.documentName && c.page !== null && c.box === null)).toBe(true);
    expect(cards.some((c) => c.productName === "Polizza Demo Multiramo" && c.key === "sri")).toBe(false);
  });
  it("progress is personal", async () => {
    const card = (await withTenant(db, advisor, (d) => academyCards(d, KEYS)))[0]!;
    await withTenant(db, advisor, (d) => recordAcademyAnswer(d, card.factId, true, 1, new Date("2026-12-15T09:00:00Z")));
    await withTenant(db, advisor, (d) => recordAcademyAnswer(d, card.factId, false, 0, new Date("2026-12-15T09:00:00Z")));
    const mine = (await withTenant(db, advisor, (d) => academyCards(d, KEYS))).find((c) => c.factId === card.factId)!;
    expect(mine).toMatchObject({ box: 0, answers: 2 });
    const theirs = (await withTenant(db, advisor2, (d) => academyCards(d, KEYS))).find((c) => c.factId === card.factId)!;
    expect(theirs.box).toBeNull();
    const rows = await withTenant(db, advisor2, async (d) => (await d.query("SELECT * FROM academy_progress")).rows.length);
    expect(rows).toBe(0);
  });
  it("cannot write progress for someone else", async () => {
    const card = (await withTenant(db, advisor, (d) => academyCards(d, KEYS)))[1]!;
    await expect(withTenant(db, advisor, (d) => d.query(
      "INSERT INTO academy_progress (organization_id, user_id, fact_id) VALUES ($1, $2, $3)", [ORG_A, U.advisor2A, card.factId]))).rejects.toThrow(/row-level security/);
  });
  it("cannot record progress on unverified facts or on another firm's facts", async () => {
    const unverified = await withTenant(db, analyst, async (d) =>
      (await d.query<{ id: string }>("SELECT id FROM product_facts WHERE verified_status = 'machine_extracted' LIMIT 1")).rows[0]!.id);
    await expect(withTenant(db, advisor, (d) => recordAcademyAnswer(d, unverified, true, 1, new Date()))).rejects.toThrow(/verified fact/);
    const card = (await withTenant(db, advisor, (d) => academyCards(d, KEYS)))[2]!;
    await expect(withTenant(db, ownerB, (d) => recordAcademyAnswer(d, card.factId, true, 1, new Date()))).rejects.toThrow(/verified fact/);
    expect(await withTenant(db, ownerB, (d) => academyCards(d, KEYS))).toEqual([]);
  });
});
