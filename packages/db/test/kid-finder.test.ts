import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { KID_PREFIX, findOfficialKids, importLegacy, kidLinks, matchProduct, officialLinks, pageTitle, registerOfficialKids, syncSources, type KidSite, type SqlClient } from "../src/index.ts";
import { ORG_A, ORG_B, freshDb } from "./fixtures.ts";

// A fictitious issuer site: synthetic pages only.
const SITE: KidSite = { name: "Compagnia Finta", origin: "https://www.compagnia-finta.example", lines: ["/prodotti/linea-a"],
  productPath: /\/prodotti\/linea-[a-z-]+\/[a-z0-9-]+/g, kidLink: /Informazioni_Chiave[^"']*\.pdf$/i };
const PAGES: Record<string, string> = {
  "/robots.txt": "User-agent: *\nDisallow: /riservato\n",
  "/prodotti/linea-a": `<a href="/prodotti/linea-a/polizza-finta">x</a> <a href="/prodotti/linea-a/altra-polizza">y</a> <a href="/prodotti/linea-a/polizza-finta">x</a>`,
  "/prodotti/linea-a/polizza-finta": `<title>Compagnia - Polizza Finta</title><h1>Polizza <b>Finta</b></h1>
     <a href="/assets/documents/Documento_Informazioni_Chiave_PolizzaFinta_01012027.pdf">G-KID</a>
     <a href="/assets/documents/Documento_Informazioni_Specifiche_PolizzaFinta.pdf">SID</a>
     <a href="/assets/documents/PolizzaFinta_Condizioni_Assicurazione_01012027.pdf">Condizioni</a>
     <a href="/assets/documents/PolizzaFinta_Modulo_Proposta_FacSimile_Condizioni.pdf">Modulo</a>
     <script>{"translations":[{"URL":"/assets/documents/Documento_Informazioni_Chiave_PolizzaFinta_Special.pdf"}]}</script>
     <a href="https://altro-sito.example/Documento_Informazioni_Chiave_X.pdf">esterno</a>`,
  "/prodotti/linea-a/altra-polizza": `<title>Compagnia - Polizza Sconosciuta</title><a href="/assets/documents/Documento_Informazioni_Chiave_Altra.pdf">KID</a>`,
};
const KID_PDF = new Uint8Array([37, 80, 68, 70, 45, 49]);
const fake = (async (url: string) => {
  const u = new URL(String(url));
  if (u.pathname.endsWith(".pdf")) return new Response(KID_PDF, { status: 200, headers: { "content-type": "application/pdf" } });
  const body = PAGES[u.pathname];
  return body === undefined ? new Response("no", { status: 404 }) : new Response(body, { status: 200, headers: { "content-type": "text/html" } });
}) as typeof fetch;

let db: SqlClient & { close(): Promise<void> };
beforeAll(async () => {
  db = await freshDb();
  await importLegacy(db, ORG_A, { categories: { Z: "Assicurativo" }, products: [{ key: "p1", name: "Polizza Finta", category: "Z", content: {} }], others: [] });
});
afterAll(async () => db.close());

describe("official KIDs", () => {
  it("reads titles and only the issuer's own generic KID links", () => {
    expect(pageTitle(PAGES["/prodotti/linea-a/polizza-finta"]!)).toBe("Polizza Finta");
    expect(pageTitle("<title>Compagnia - Polizza Sconosciuta</title>")).toBe("Polizza Sconosciuta");
    expect(kidLinks(PAGES["/prodotti/linea-a/polizza-finta"]!, SITE)).toEqual([
      "https://www.compagnia-finta.example/assets/documents/Documento_Informazioni_Chiave_PolizzaFinta_01012027.pdf",
      "https://www.compagnia-finta.example/assets/documents/Documento_Informazioni_Chiave_PolizzaFinta_Special.pdf",
    ]);
    expect(officialLinks(PAGES["/prodotti/linea-a/polizza-finta"]!, { ...SITE, docLink: /Condizioni[^"']*\.pdf$/i }).filter((l) => l.kind === "doc").map((l) => l.url))
      .toEqual(["https://www.compagnia-finta.example/assets/documents/PolizzaFinta_Condizioni_Assicurazione_01012027.pdf"]); // forms excluded
    const ps = [{ id: "1", name: "BG Previdenza Attiva Premium" }, { id: "2", name: "BG Stile Esclusivo" }];
    expect(matchProduct(ps, "BG Stile Esclusivo")).toBe("2");
    expect(matchProduct(ps, "BG Previdenza Attiva (chiuso a nuove adesioni)")).toBeNull(); // similar is not the same
  });

  it("finds the KIDs, links them to the right product, and the sync attaches them", async () => {
    const { found, errors } = await findOfficialKids({ fetch: fake, sleep: async () => {}, sites: [SITE] });
    expect(errors).toEqual([]);
    expect(found.map((f) => f.title)).toEqual(["Polizza Sconosciuta", "Polizza Finta", "Polizza Finta"]);
    const r = await registerOfficialKids(db, ORG_A, found);
    expect(r).toEqual({ watched: 2, added: 2, unmatched: ["Polizza Sconosciuta"] });
    expect((await registerOfficialKids(db, ORG_A, found)).added).toBe(0); // idempotent
    expect((await registerOfficialKids(db, ORG_B, found)).watched).toBe(0); // other firm: no such product
    const w = (await db.query<{ title: string; official: boolean }>("SELECT title, official FROM source_watch WHERE organization_id = $1", [ORG_A])).rows;
    expect(w).toEqual([{ title: `${KID_PREFIX}Polizza Finta (Compagnia Finta)`, official: true }, { title: `${KID_PREFIX}Polizza Finta (Compagnia Finta)`, official: true }]);
    const ingested: string[] = [];
    await syncSources(db, ORG_A, { fetch: fake, sleep: async () => {}, ingestPdf: async (pid, filename) => { ingested.push(`${pid}:${filename}`); } });
    const pid = (await db.query<{ id: string }>("SELECT id FROM products WHERE name = 'Polizza Finta'")).rows[0]!.id;
    expect(ingested.sort()).toEqual([`${pid}:Documento_Informazioni_Chiave_PolizzaFinta_01012027.pdf`, `${pid}:Documento_Informazioni_Chiave_PolizzaFinta_Special.pdf`]);
  });

  it("respects robots.txt", async () => {
    const closed = (async (url: string) => String(url).endsWith("/robots.txt") ? new Response("User-agent: *\nDisallow: /\n") : fake(url)) as typeof fetch;
    const r = await findOfficialKids({ fetch: closed, sleep: async () => {}, sites: [SITE] });
    expect(r.found).toEqual([]);
    expect(r.errors[0]).toMatch(/robots/);
  });
});
