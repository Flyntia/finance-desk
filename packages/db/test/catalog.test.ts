import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { catalog, catalogIssuers, compareProducts, withTenant, type SqlClient, type TenantIdentity } from "../src/index.ts";
import { advisor, buildCatalog } from "./catalog-fixture.ts";
import { ORG_B, U, freshDb } from "./fixtures.ts";

let db: SqlClient & { close(): Promise<void> };
let ids: Awaited<ReturnType<typeof buildCatalog>>;
const ro = <T,>(fn: (d: SqlClient) => Promise<T>, who: TenantIdentity = advisor) => withTenant(db, who, fn, { readOnly: true });
beforeAll(async () => {
  db = await freshDb();
  ids = await buildCatalog(db);
});
afterAll(async () => db.close());

describe("catalogue", () => {
  it("shows only verified facts, each with document and page", async () => {
    const c = await ro((d) => catalog(d));
    const policy = c.find((p) => p.id === ids.policy)!;
    expect(policy.facts.sri).toBeUndefined(); // extracted but not verified → not shown
    expect(policy.facts.ongoing_costs_pct).toMatchObject({ value: 2.4, unit: "%", page: 3, documentName: "kid-3.pdf" });
    expect(c.find((p) => p.id === ids.bond)!.facts.entry_costs_pct).toBeUndefined();
  });
  it("filters by verified SRI and costs, excluding products without the verified value", async () => {
    expect((await ro((d) => catalog(d, { sriMax: 3 }))).map((p) => p.id)).toEqual([ids.bond]);
    expect((await ro((d) => catalog(d, { ongoingMax: 2 }))).map((p) => p.id).sort()).toEqual([ids.global, ids.bond].sort());
  });
  it("filters by issuer, category, name and ISIN", async () => {
    expect((await ro((d) => catalog(d, { category: "polizze" }))).map((p) => p.id)).toEqual([ids.policy]);
    expect((await ro((d) => catalog(d, { issuer: "Emittente Fittizio Spa" })))).toHaveLength(3); // 2 here + 1 from the demo seed
    expect((await ro((d) => catalog(d, { text: "obbligazionario breve" }))).map((p) => p.id)).toEqual([ids.bond]);
    expect((await ro((d) => catalog(d, { text: "xs0000000009" }))).map((p) => p.id)).toEqual([ids.global]);
    expect(await ro((d) => catalogIssuers(d))).toEqual(["Compagnia Inventata Spa", "Emittente Fittizio Spa"]);
  });
  it("another firm sees an empty catalogue", async () => {
    const other: TenantIdentity = { userId: U.ownerB, organizationId: ORG_B, role: "owner" };
    expect((await ro((d) => catalog(d), other)).map((p) => p.name)).toEqual(["Polizza Demo Protezione"]);
  });
});

describe("product comparison", () => {
  it("one row per fact, empty cells where not verified", async () => {
    const c = (await ro((d) => compareProducts(d, [ids.global, ids.policy])))!;
    expect(c.products.map((p) => p.id)).toEqual([ids.global, ids.policy]);
    const sri = c.rows.find((r) => r.key === "sri")!;
    expect(sri.cells.map((x) => x?.value ?? null)).toEqual([4, null]);
    expect(c.rows.find((r) => r.key === "ongoing_costs_pct")!.cells.map((x) => x?.page)).toEqual([3, 3]);
  });
  it("needs 2-4 products of the same firm", async () => {
    await expect(ro((d) => compareProducts(d, [ids.global]))).rejects.toThrow(/2 a 4/);
    const other: TenantIdentity = { userId: U.ownerB, organizationId: ORG_B, role: "owner" };
    expect(await ro((d) => compareProducts(d, [ids.global, ids.bond]), other)).toBeNull();
  });
});
