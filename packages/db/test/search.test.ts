import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { disallowed, htmlToText, importLegacy, listWatch, productCards, searchAll, seedSourceWatch, syncSources, tokens, withTenant, type SqlClient, type TenantIdentity } from "../src/index.ts";
import { ORG_A, ORG_B, U, freshDb } from "./fixtures.ts";

const adv: TenantIdentity = { userId: U.advisor1A, organizationId: ORG_A, role: "advisor" };
const ownerB: TenantIdentity = { userId: U.ownerB, organizationId: ORG_B, role: "owner" };
let db: SqlClient & { close(): Promise<void> };
beforeAll(async () => {
  db = await freshDb();
  await importLegacy(db, ORG_A, {
    categories: { Z: "Conti finti" },
    products: [{ key: "p1", name: "Conto Finto Più", category: "Z", content: { tag: "conto per tutti", serve: "gestire la liquidità", costi: [["canone", "0 €", "nota"]], fatti: [["fatto", "s1"]] } }],
    others: [{ kind: "source", key: "s1", title: "Fonte ufficiale finta", content: { titolo: "Fonte ufficiale finta", link: "https://www.bancageneraliprivate.it/finto" } },
      { kind: "source", key: "s2", title: "Giornale finto", content: { titolo: "Giornale finto", link: "https://news.example.com/articolo" } }],
  });
});
afterAll(async () => db.close());

describe("unified search", () => {
  it("ignores stop words and accents, finds archive cards, stays inside the firm", async () => {
    expect(tokens("Qual è il canone del conto più? Quanto costa?")).toEqual(["qual", "canon", "cont", "piu", "cost"]);
    const h = await withTenant(db, adv, (d) => searchAll(d, "canone conto"));
    expect(h[0]).toMatchObject({ type: "scheda", title: "Conto Finto Più" });
    expect(await withTenant(db, ownerB, (d) => searchAll(d, "canone conto"))).toEqual([]);
    expect(await withTenant(db, adv, (d) => searchAll(d, "di la"))).toEqual([]);
    const cards = await withTenant(db, adv, (d) => productCards(d));
    expect(cards.find((c) => c.name === "Conto Finto Più")).toMatchObject({ tag: "conto per tutti", category: "Conti finti" });
  });
});

describe("source watch", () => {
  it("respects robots.txt, records changes, marks official sources and links products", async () => {
    expect(disallowed("User-agent: *\nDisallow: /private\n", "/private/x")).toBe(true);
    expect(disallowed("User-agent: other\nDisallow: /\n", "/x")).toBe(false);
    expect(htmlToText("<p>Ciao&nbsp;<b>mondo</b></p><script>x()</script>")).toBe("Ciao mondo");
    expect(await seedSourceWatch(db, ORG_A)).toBe(2);
    let page = "<html><body>Canone 0 euro</body></html>";
    const fake = (async (url: string) => {
      if (String(url).endsWith("/robots.txt")) return new Response(String(url).includes("news.example.com") ? "User-agent: *\nDisallow: /\n" : "", { status: 200 });
      return new Response(page, { status: 200, headers: { "content-type": "text/html" } });
    }) as typeof fetch;
    const deps = { fetch: fake, sleep: async () => {}, maxAgeHours: 0 };
    expect(await syncSources(db, ORG_A, deps)).toEqual({ checked: 2, changed: 0, errors: 1 });
    page = "<html><body>Canone 2 euro</body></html>";
    await db.query("UPDATE source_watch SET last_checked_at = now() - interval '1 day'");
    expect((await syncSources(db, ORG_A, deps)).changed).toBe(1);
    const w = await withTenant(db, adv, (d) => listWatch(d));
    expect(w[0]).toMatchObject({ title: "Fonte ufficiale finta", official: true, changes: 1 });
    expect(w.find((x) => x.title === "Giornale finto")?.lastStatus).toBe("robots");
    expect((await withTenant(db, adv, (d) => searchAll(d, "canone 2 euro"))).some((x) => x.type === "fonte")).toBe(true);
    await expect(withTenant(db, adv, (d) => d.query("UPDATE source_watch SET title = 'x'"))).rejects.toThrow(/permission denied/);
  });
});
