import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { decodeEntities, diffText, importLegacy, lcsOps, listRadar, markRadarReviewed, radarDetail, radarStats, seedSourceWatch, syncSources, withTenant, type SqlClient, type TenantIdentity } from "../src/index.ts";
import { ORG_A, ORG_B, U, freshDb } from "./fixtures.ts";

const adv: TenantIdentity = { userId: U.advisor1A, organizationId: ORG_A, role: "advisor" };
const ownerA: TenantIdentity = { userId: U.ownerA, organizationId: ORG_A, role: "owner" };
const ownerB: TenantIdentity = { userId: U.ownerB, organizationId: ORG_B, role: "owner" };
let db: SqlClient & { close(): Promise<void> };
let page = "";
const fake = (async (url: string) => {
  if (String(url).endsWith("/robots.txt")) return new Response("", { status: 200 });
  return new Response(page, { status: 200, headers: { "content-type": "text/html" } });
}) as typeof fetch;
const deps = { fetch: fake, sleep: async () => {}, maxAgeHours: 0 };
const age = () => db.query("UPDATE source_watch SET last_checked_at = now() - interval '1 day'");

beforeAll(async () => {
  db = await freshDb();
  await importLegacy(db, ORG_A, {
    categories: { Z: "Conti finti" },
    products: [{ key: "p1", name: "Conto Finto Più", category: "Z", content: { fatti: [["fatto", "s1"]] } }],
    others: [{ kind: "source", key: "s1", title: "Fonte ufficiale finta", content: { titolo: "Fonte ufficiale finta", link: "https://www.bancageneraliprivate.it/finto" } }],
  });
  await seedSourceWatch(db, ORG_A);
});
afterAll(async () => db.close());

describe("text diff", () => {
  it("shows only the changed words, with context, and the figures that changed", () => {
    expect(lcsOps(["a", "b", "c"], ["a", "x", "c"])).toEqual([{ t: "=", s: "a" }, { t: "-", s: "b" }, { t: "+", s: "x" }, { t: "=", s: "c" }]);
    const d = diffText("Il conto è semplice. Il canone mensile è di 2 € al mese. Nessun vincolo.",
      "Il conto è semplice. Il canone mensile è di 3 € al mese. Nessun vincolo.");
    expect(d.hunks).toHaveLength(1);
    expect(d.hunks[0]!.parts).toEqual([{ t: "=", s: "Il canone mensile è di" }, { t: "-", s: "2" }, { t: "+", s: "3" }, { t: "=", s: "€ al mese." }]);
    expect(d.hunks[0]!.before).toBe("Il conto è semplice.");
    expect(d.numbers).toEqual({ removed: ["2€"], added: ["3€"] });
    const e = diffText("Spese correnti 1,20%. Fine.", "Spese correnti 1,35%. Fine.");
    expect(e.numbers).toEqual({ removed: ["1,20%"], added: ["1,35%"] });
    expect(diffText("Uguale.", "Uguale.").hunks).toEqual([]);
    const long = Array.from({ length: 60 }, (_, i) => `w${i}`).join(" ");
    const t = diffText(long, long.replace("w30", "NUOVA"));
    expect(t.hunks[0]!.parts[0]!.s.startsWith("… w18")).toBe(true);
    expect(t.hunks[0]!.parts.at(-1)!.s.endsWith("w42 …")).toBe(true);
    expect(decodeEntities("Today&#x27;s &#8364;")).toBe("Today's €");
  });
});

describe("product radar", () => {
  it("keeps every version, compares with the previous one, isolates firms, only owner/admin mark as seen", async () => {
    page = "<p>Canone 2,00 € al mese. Carta inclusa.</p>";
    await syncSources(db, ORG_A, deps);
    expect(await withTenant(db, adv, (d) => listRadar(d))).toEqual([]); // first version is the baseline, not a change
    await age();
    await syncSources(db, ORG_A, deps); // same content: no new version
    page = "<p>Canone 3,00 € al mese. Carta inclusa.</p>";
    await age();
    await syncSources(db, ORG_A, deps);
    const list = await withTenant(db, adv, (d) => listRadar(d));
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({ title: "Fonte ufficiale finta", official: true, reviewed: false, numbersChanged: true, products: [{ name: "Conto Finto Più" }] });
    const det = await withTenant(db, adv, (d) => radarDetail(d, list[0]!.id));
    expect(det!.diff!.numbers).toEqual({ removed: ["2,00€"], added: ["3,00€"] });
    expect(det!.previousAt).not.toBeNull();
    expect(await withTenant(db, adv, (d) => listRadar(d, { productId: list[0]!.products[0]!.id }))).toHaveLength(1);
    expect(await withTenant(db, ownerB, (d) => listRadar(d))).toEqual([]);
    expect(await withTenant(db, ownerB, (d) => radarDetail(d, list[0]!.id))).toBeNull();
    expect(await withTenant(db, ownerB, (d) => markRadarReviewed(d, list[0]!.id, U.ownerB))).toBe(false);
    expect(await withTenant(db, adv, (d) => markRadarReviewed(d, list[0]!.id, U.advisor1A))).toBe(false);
    expect((await withTenant(db, adv, (d) => radarStats(d))).toReview).toBe(1);
    await expect(withTenant(db, ownerA, (d) => markRadarReviewed(d, list[0]!.id, U.advisor1A))).rejects.toThrow(/row-level security/);
    expect(await withTenant(db, ownerA, (d) => markRadarReviewed(d, list[0]!.id, U.ownerA))).toBe(true);
    expect(await withTenant(db, adv, (d) => radarStats(d))).toMatchObject({ sources: 1, changes30: 1, toReview: 0, unreachable: 0 });
    await expect(withTenant(db, adv, (d) => d.query("UPDATE source_versions SET text = 'x'"))).rejects.toThrow(/permission denied/);
    await expect(withTenant(db, ownerA, (d) => d.query("DELETE FROM source_versions"))).rejects.toThrow(/permission denied/);
  });
});
