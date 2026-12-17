import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { articleText, importLegacy, listRadar, rebaselineSources, seedSourceWatch, syncSources, withTenant, type SqlClient } from "../src/index.ts";
import { ORG_A, U, freshDb } from "./fixtures.ts";

// Synthetic newspaper page: article body plus the usual furniture that changes every day.
const BODY = "La compagnia di prova ha presentato oggi una nuova polizza multiramo con una gestione separata e quattro linee di fondi interni. " +
  "Il premio minimo è di diecimila euro e i costi di gestione dipendono dalla linea scelta dal cliente al momento della sottoscrizione.";
const page = (day: string, extra = "") => `<html><head><title>Giornale finto</title><script>var x = 1;</script></head><body>
  <header><nav><a href="/">Home</a><a href="/mercati">Mercati</a></nav></header>
  <main><article><h1>Nuova polizza della compagnia di prova</h1><p class="data">${day}</p>
    <div class="entry-content"><p>${BODY}${extra}</p>
      <div class="share-buttons">Condividi su LinkedIn</div>
      <aside>Leggi anche: articolo ${day}</aside>
      <div class="related-posts"><ul><li>Articolo correlato del ${day}</li><li>Un altro titolo del ${day}</li></ul></div>
    </div></article>
  <div class="sidebar"><div class="widget">Più letti di ${day}: titolo A, titolo B</div></div></main>
  <footer>Newsletter · Privacy · ${day}</footer></body></html>`;

describe("press pages: only the article body", () => {
  it("keeps the article and drops menus, side columns, related articles and footer", () => {
    const t = articleText(page("lunedì 14 dicembre"));
    expect(t).toContain("nuova polizza multiramo");
    for (const noise of ["Mercati", "correlato", "Più letti", "Newsletter", "Condividi", "Leggi anche"]) expect(t).not.toContain(noise);
  });
  it("falls back to the whole page when there is no article body", () => {
    expect(articleText("<html><body><p>Solo testo senza articolo</p></body></html>")).toBe("Solo testo senza articolo");
  });

  let db: SqlClient & { close(): Promise<void> };
  beforeAll(async () => {
    db = await freshDb();
    await importLegacy(db, ORG_A, { categories: {}, products: [], others: [{ kind: "source", key: "g1", title: "Giornale finto", content: { link: "https://giornale-finto.example/articolo" } }] });
    await seedSourceWatch(db, ORG_A);
  });
  afterAll(async () => db.close());
  const site = (html: string) => (async (url: string) => String(url).endsWith("/robots.txt") ? new Response("") : new Response(html, { headers: { "content-type": "text/html" } })) as typeof fetch;
  const changes = async () => withTenant(db, { userId: U.ownerA, organizationId: ORG_A, role: "owner" }, (d) => listRadar(d, { days: 30 }), { readOnly: true });

  it("a new day in the side column is not a change; a change in the article is", async () => {
    const quiet = { sleep: async () => {} };
    await syncSources(db, ORG_A, { ...quiet, fetch: site(page("lunedì 14 dicembre")), maxAgeHours: 0 });
    await syncSources(db, ORG_A, { ...quiet, fetch: site(page("giovedì 17 dicembre")), maxAgeHours: 0 });
    expect(await changes()).toHaveLength(0);
    await syncSources(db, ORG_A, { ...quiet, fetch: site(page("venerdì 18 dicembre", " Dal 2027 il premio minimo scende a cinquemila euro.")), maxAgeHours: 0 });
    expect(await changes()).toHaveLength(1);
  });
  it("re-reading with a new method sets a new starting point without news", async () => {
    const r = await rebaselineSources(db, ORG_A, { fetch: site(page("sabato 19 dicembre", " Testo riletto.")), sleep: async () => {} });
    expect(r).toEqual({ done: 1, errors: 0 });
    expect(await changes()).toHaveLength(1);
  });
});
