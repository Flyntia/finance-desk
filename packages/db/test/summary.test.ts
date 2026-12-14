import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { compareOptions, compareSummaries, importLegacy, productSummaries, productSummary, withTenant, type SqlClient, type TenantIdentity } from "../src/index.ts";
import { advisor, buildCatalog } from "./catalog-fixture.ts";
import { ORG_A, ORG_B, U, freshDb } from "./fixtures.ts";

const ownerB: TenantIdentity = { userId: U.ownerB, organizationId: ORG_B, role: "owner" };
let db: SqlClient & { close(): Promise<void> };
let ids: Awaited<ReturnType<typeof buildCatalog>>;
let conto = "";
beforeAll(async () => {
  db = await freshDb();
  ids = await buildCatalog(db);
  await importLegacy(db, ORG_A, {
    categories: { Z: "Conti finti" },
    products: [{ key: "p1", name: "Conto Finto Più", category: "Z", content: {
      tag: "Il conto finto per tutti.", serve: "Gestire la liquidità.", chi: "Famiglie finte.", cas: "Quotidiano",
      costi: [["Canone annuo", "50 €, azzerabile", "s1"], ["Bonifici online", "gratuiti", "sconosciuta"], ["rotto"]],
      rischi: ["Il canone scatta se non ci sono condizioni.", 3] } }],
    others: [{ kind: "source", key: "s1", title: "Documento di sintesi finto", content: { titolo: "Documento di sintesi finto", link: "https://www.bancageneraliprivate.it/finto.pdf" } }],
  });
  conto = (await db.query<{ id: string }>("SELECT id FROM products WHERE name = 'Conto Finto Più'")).rows[0]!.id;
});
afterAll(async () => db.close());

describe("scheda in breve", () => {
  it("brings archive and documents together, each value with its origin", async () => {
    const c = (await withTenant(db, advisor, (d) => productSummary(d, conto)))!;
    expect(c).toMatchObject({ whatItIs: "Il conto finto per tutti.", purpose: "Gestire la liquidità.", forWhom: "Famiglie finte.", drawer: "Quotidiano", documents: 0 });
    expect(c.costs).toEqual([
      { label: "Canone annuo", value: "50 €, azzerabile", source: { title: "Documento di sintesi finto", link: "https://www.bancageneraliprivate.it/finto.pdf" } },
      { label: "Bonifici online", value: "gratuiti", source: null },
    ]);
    expect(c.risks).toEqual(["Il canone scatta se non ci sono condizioni."]);
    expect(c.missing).toEqual(["documenti ufficiali"]);

    const bond = (await withTenant(db, advisor, (d) => productSummary(d, ids.bond)))!;
    expect(bond.facts.sri).toMatchObject({ value: 2, origin: "verified", documentName: "kid-2.pdf", page: 2 });
    expect(bond.facts.entry_costs_pct).toMatchObject({ value: 1, unit: "%", origin: "to_verify", page: 3 });
    expect(bond.facts.isin).toBeUndefined();
    expect(bond.missing).toEqual(["descrizione", "a chi si rivolge"]);
  });

  it("compares 2-4 products of the same firm and offers same-category products first", async () => {
    const list = (await withTenant(db, advisor, (d) => compareSummaries(d, [ids.global, conto, ids.global])))!;
    expect(list.map((s) => s.id)).toEqual([ids.global, conto]);
    await expect(withTenant(db, advisor, (d) => compareSummaries(d, [conto]))).rejects.toThrow(RangeError);
    expect(await withTenant(db, ownerB, (d) => compareSummaries(d, [ids.global, conto]))).toBeNull();
    expect(await withTenant(db, ownerB, (d) => productSummaries(d, [conto]))).toEqual([]);
    const opts = await withTenant(db, advisor, (d) => compareOptions(d, ids.global));
    expect(opts.find((o) => o.id === ids.bond)?.sameCategory).toBe(true);
    expect(opts.find((o) => o.id === conto)?.sameCategory).toBe(false);
    const flags = opts.map((o) => o.sameCategory);
    expect(flags).toEqual([...flags].sort((a, b) => Number(b) - Number(a)));
    expect(opts.some((o) => o.id === ids.global)).toBe(false);
    const optsB = await withTenant(db, ownerB, (d) => compareOptions(d, ids.global));
    expect(optsB.some((o) => o.id === ids.bond || o.id === conto)).toBe(false);
    expect(optsB.every((o) => o.sameCategory === false)).toBe(true);
  });
});
