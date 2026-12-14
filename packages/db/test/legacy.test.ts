import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { importLegacy, legacyByKind, legacyForProduct, withTenant, type SqlClient, type TenantIdentity } from "../src/index.ts";
import { ORG_A, ORG_B, U, freshDb } from "./fixtures.ts";

// Synthetic data shaped like the legacy file (never its real content).
const DATA = {
  categories: { Z: "Categoria finta" },
  products: [{ key: "p1", name: "Prodotto Finto", category: "Z", content: { serve: "testo finto", costi: [["voce", "1%", "nota"]] } }],
  others: [{ kind: "pac_house" as const, key: "h1", title: "Casa Finta", content: { n: "Casa Finta" } }],
};
let db: SqlClient & { close(): Promise<void> };
const adv: TenantIdentity = { userId: U.advisor1A, organizationId: ORG_A, role: "advisor" };
const ownerB: TenantIdentity = { userId: U.ownerB, organizationId: ORG_B, role: "owner" };
beforeAll(async () => { db = await freshDb(); });
afterAll(async () => db.close());

describe("legacy import", () => {
  it("is idempotent, readable by the firm only, and not writable by the app", async () => {
    await importLegacy(db, ORG_A, DATA);
    await importLegacy(db, ORG_A, DATA);
    const pid = (await db.query<{ id: string }>("SELECT id FROM products WHERE name = 'Prodotto Finto'")).rows;
    expect(pid).toHaveLength(1);
    const g = await withTenant(db, adv, (d) => legacyForProduct(d, pid[0]!.id));
    expect(g?.content).toMatchObject({ categoria: "Categoria finta", serve: "testo finto" });
    expect((await withTenant(db, adv, (d) => legacyByKind(d, "pac_house"))).map((x) => x.title)).toEqual(["Casa Finta"]);
    expect(await withTenant(db, ownerB, (d) => legacyByKind(d, "pac_house"))).toEqual([]);
    await expect(withTenant(db, adv, (d) => d.query("UPDATE legacy_knowledge SET title = 'x'"))).rejects.toThrow(/permission denied/);
  });
});
