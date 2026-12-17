import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  compareDocuments, createProduct, getDocument, ingestProductDocument, listProducts, productSheet, withTenant,
  type ExtractionResult, type SqlClient, type TenantIdentity,
} from "../src/index.ts";
import { ORG_A, ORG_B, U, freshDb } from "./fixtures.ts";

const analyst: TenantIdentity = { userId: U.analystA, organizationId: ORG_A, role: "analyst" };
const advisor: TenantIdentity = { userId: U.advisor1A, organizationId: ORG_A, role: "advisor" };
const ownerB: TenantIdentity = { userId: U.ownerB, organizationId: ORG_B, role: "owner" };

const kid = (sha: string, sri: number, entry: number, date: string): ExtractionResult => ({
  sha256: sha.repeat(64), size: 2048, page_count: 2, method: "kid-regex-v1",
  pages: [{ page: 1, text: "Pagina 1" }, { page: 2, text: "Pagina 2" }],
  facts: [
    { key: "isin", value: "XS0000000009", unit: "codice", page: 1, snippet: "Codice ISIN: XS0000000009", method: "kid-regex-v1" },
    { key: "document_date", value: date, unit: "data", page: 1, snippet: "Data di produzione", method: "kid-regex-v1" },
    { key: "sri", value: sri, unit: "1-7", page: 2, snippet: `classe ${sri} su 7`, method: "kid-regex-v1" },
    { key: "entry_costs_pct", value: entry, unit: "%", page: 2, snippet: `Costi di ingresso: ${entry}%`, method: "kid-regex-v1" },
  ],
});

let db: SqlClient & { close(): Promise<void> };
let product = "", v1 = "", v2 = "";
beforeAll(async () => {
  db = await freshDb();
});
afterAll(async () => db.close());

describe("ingestion flow", () => {
  it("analyst creates a product and uploads the first KID", async () => {
    product = await withTenant(db, analyst, (d) => createProduct(d, "Fondo Demo Azionario Globale", "Emittente Fittizio Spa", "fondi"));
    const r = await withTenant(db, analyst, (d) => ingestProductDocument(d, { productId: product, filename: "kid-2026.pdf", storageKey: "a/1", extraction: kid("a", 4, 3, "2026-01-10") }));
    expect(r).toMatchObject({ duplicate: false, supersededId: null });
    v1 = r.documentId;
  });
  it("the same file again is not duplicated", async () => {
    const r = await withTenant(db, analyst, (d) => ingestProductDocument(d, { productId: product, filename: "copia.pdf", storageKey: "a/1", extraction: kid("a", 4, 3, "2026-01-10") }));
    expect(r).toEqual({ documentId: v1, duplicate: true, supersededId: null });
  });
  it("advisors cannot upload", async () => {
    await expect(withTenant(db, advisor, (d) => ingestProductDocument(d, { productId: product, filename: "x.pdf", storageKey: "x", extraction: kid("c", 1, 1, "2026-01-01") }))).rejects.toThrow(/row-level security/);
  });
  it("document detail: pages, facts with page and snippet, all to verify", async () => {
    const doc = (await withTenant(db, advisor, (d) => getDocument(d, v1), { readOnly: true }))!;
    expect(doc.page_count).toBe(2);
    expect(doc.document_date).toBe("2026-01-10");
    expect(doc.pages).toHaveLength(2);
    expect(doc.facts.map((f) => f.key)).toEqual(["isin", "document_date", "sri", "entry_costs_pct"]);
    expect(doc.facts.every((f) => f.status === "machine_extracted")).toBe(true);
    expect(doc.facts.find((f) => f.key === "sri")).toMatchObject({ value: 4, unit: "1-7", page: 2, label: "Indicatore di rischio (SRI)" });
  });
  it("the sheet shows no data until a person verifies it", async () => {
    const s = (await withTenant(db, advisor, (d) => productSheet(d, product), { readOnly: true }))!;
    expect(s.verifiedFacts).toEqual([]);
    expect(s.pendingCount).toBe(4);
  });
  it("after review the sheet shows only verified facts, with source page", async () => {
    await withTenant(db, analyst, async (d) => {
      const doc = (await getDocument(d, v1))!;
      await d.query("SELECT app_review_fact($1, 'verify', NULL, NULL)", [doc.facts.find((f) => f.key === "sri")!.id]);
      await d.query("SELECT app_review_fact($1, 'correct', $2::jsonb, 'Letto 2,5% nel KID')", [doc.facts.find((f) => f.key === "entry_costs_pct")!.id, JSON.stringify({ value: 2.5, unit: "%" })]);
    });
    const s = (await withTenant(db, advisor, (d) => productSheet(d, product), { readOnly: true }))!;
    expect(s.verifiedFacts.map((f) => [f.key, f.value, f.page])).toEqual([["sri", 4, 2], ["entry_costs_pct", 2.5, 2]]);
    expect(s.verifiedFacts[1]!.machineValue).toBe(3);
    expect(s.verifiedFacts[0]!.verifiedBy).toBe("Anna Analista (demo)");
    expect(s.pendingCount).toBe(2);
    expect(s.current!.id).toBe(v1);
  });
  it("a new version supersedes the old one; the sheet switches to it and shows the differences", async () => {
    const r = await withTenant(db, analyst, (d) => ingestProductDocument(d, { productId: product, filename: "kid-2027.pdf", storageKey: "a/2", extraction: kid("b", 5, 2.5, "2027-03-15") }));
    v2 = r.documentId;
    expect(r.supersededId).toBe(v1);
    const s = (await withTenant(db, advisor, (d) => productSheet(d, product), { readOnly: true }))!;
    expect(s.current!.id).toBe(v2);
    expect(s.verifiedFacts).toEqual([]); // new version must be verified again
    expect(s.documents).toHaveLength(2);
    const diff = await withTenant(db, advisor, (d) => compareDocuments(d, v1, v2), { readOnly: true });
    expect(diff.map((x) => [x.key, x.change])).toEqual([["isin", "unchanged"], ["document_date", "changed"], ["sri", "changed"], ["entry_costs_pct", "unchanged"]]);
    expect(diff.find((x) => x.key === "sri")).toMatchObject({ oldValue: 4, newValue: 5 });
  });
  it("product list counts documents and facts to review; other firms see nothing", async () => {
    const l = await withTenant(db, advisor, (d) => listProducts(d), { readOnly: true });
    expect(l.find((p) => p.id === product)).toMatchObject({ documents: 2, verified: 2, toReview: 6 });
    expect(await withTenant(db, ownerB, (d) => productSheet(d, product))).toBeNull();
    expect(await withTenant(db, ownerB, (d) => getDocument(d, v1))).toBeNull();
  });
  it("an official KID stays the current document when conditions or a DIP arrive after it", async () => {
    const realKid = { ...kid("c", 4, 0, "2027-06-01"), is_kid: true, pages: [{ page: 1, text: "Documento contenente le informazioni chiave" }, { page: 2, text: "Pagina 2" }] };
    const k = (await withTenant(db, analyst, (d) => ingestProductDocument(d, { productId: product, filename: "Documento_Informazioni_Chiave.pdf", storageKey: "a/3", extraction: realKid }))).documentId;
    const cond = { ...kid("d", 4, 0, "2027-06-01"), is_kid: false, facts: [] };
    const c = await withTenant(db, analyst, (d) => ingestProductDocument(d, { productId: product, filename: "Condizioni_Assicurazione.pdf", storageKey: "a/4", extraction: cond }));
    expect(c.supersededId).toBe(v2); // goes behind the KID
    const s = (await withTenant(db, advisor, (d) => productSheet(d, product), { readOnly: true }))!;
    expect(s.current!.id).toBe(k);
    expect(s.documents).toHaveLength(4);
  });
  it("personal notes are hidden; a document downloaded from an official page links to it", async () => {
    const notes = { ...kid("e", 4, 0, "2027-06-01"), is_kid: false, facts: [] };
    const n = (await withTenant(db, analyst, (d) => ingestProductDocument(d, { productId: product, filename: "Appunti personali prodotto.pdf", storageKey: "a/5", extraction: notes }))).documentId;
    await db.query(`INSERT INTO source_watch (organization_id, url, title, official, product_ids, last_hash) VALUES ($1, 'https://emittente.example/kid.pdf', 'KID', TRUE, $2, $3)`,
      [ORG_A, [product], "c".repeat(64)]);
    const s = (await withTenant(db, advisor, (d) => productSheet(d, product), { readOnly: true }))!;
    expect(s.documents.map((x) => x.id)).not.toContain(n);
    expect(s.documents.find((x) => x.official_url)?.official_url).toBe("https://emittente.example/kid.pdf");
    expect(await withTenant(db, advisor, (d) => getDocument(d, n), { readOnly: true })).toBeNull();
  });
});

describe("parseFactValue", async () => {
  const { parseFactValue } = await import("../src/index.ts");
  it("accepts Italian formats and rejects impossible values", () => {
    expect(parseFactValue("ongoing_costs_pct", "1,85 %")).toBe(1.85);
    expect(parseFactValue("sri", "8")).toBeNull();
    expect(parseFactValue("sri", "3,5")).toBeNull();
    expect(parseFactValue("document_date", "31/02/2026")).toBeNull();
    expect(parseFactValue("document_date", "15/03/2027")).toBe("2027-03-15");
    expect(parseFactValue("isin", "xs0000000009")).toBe("XS0000000009");
    expect(parseFactValue("entry_costs_pct", "abc")).toBeNull();
    expect(parseFactValue("product_name", "  ")).toBeNull();
  });
});
