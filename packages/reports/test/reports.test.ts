import { createHash } from "node:crypto";
import { PDFDocument } from "pdf-lib";
import { describe, expect, it } from "vitest";
import { IT_TAX_2026, advisoryProjection, type AdvisoryInput } from "@finance-desk/engine";
import { TEMPLATE_VERSION, comparisonDoc, productSheetDoc, proposalDoc, renderPdf, type ProposalSnapshot } from "../src/index.ts";
import { pdfText } from "./pdftext.ts";

const input: AdvisoryInput = {
  goal: "capitale", horizonYears: 10, mode: "monthly", amount: 200, wrapper: "taxable", mix: { equity: 0.6, bonds: 0.4, guaranteed: 0 },
  scenarios: [{ name: "Prudente", equity: 2, bonds: 1, guaranteed: 0 }, { name: "Base", equity: 5, bonds: 2, guaranteed: 0 }],
};
const proj = advisoryProjection(input, [
  { label: "Fondo Demo Azionario Globale", productId: "p1", ongoingPercent: 1.85, entryPercent: 3, source: "kid-1.pdf del 2026-01-10, pag. 3" },
  { label: "Costi inseriti a mano", productId: null, ongoingPercent: 0.5, entryPercent: 0, source: "indicati dal consulente" },
], IT_TAX_2026);
const snap: ProposalSnapshot = {
  version: 1, createdAt: "2026-12-14T10:00:00Z", orgName: "Studio Demo", advisorName: "Paolo Consulente (demo)", clientName: "Cliente Demo Rossi",
  sessionTitle: "Piano di accumulo 2027", input, alternatives: proj.value,
  products: [{ name: "Fondo Demo Azionario Globale", issuer: "Emittente Fittizio Spa", facts: [{ label: "Rischio (SRI)", value: 4, unit: "1-7", source: "kid-1.pdf del 2026-01-10, pag. 2" }] }],
  formula: proj.formula, assumptions: proj.assumptions, limits: proj.limits, assumptionSet: { id: IT_TAX_2026.id, version: IT_TAX_2026.version },
  hasUnverifiedAssumptions: true, excluded: ["Polizza Demo (costi correnti non verificati)"], notes: "Cliente preferisce liquidità (nota interna demo)",
};
const sha = (b: Uint8Array) => createHash("sha256").update(b).digest("hex");
const joined = async (b: Uint8Array) => pdfText(b).join(" ");

describe("PDF rendering", () => {
  it("is a real PDF, deterministic for the same content", async () => {
    const d = proposalDoc(snap, "client", "R-0001", "2026-12-14T10:05:00Z");
    const a = await renderPdf(d), b = await renderPdf(d);
    expect(Buffer.from(a.subarray(0, 5)).toString()).toBe("%PDF-");
    expect(sha(a)).toBe(sha(b));
    const pdf = await PDFDocument.load(a);
    expect(pdf.getTitle()).toBe("Piano di accumulo 2027");
    expect(pdf.getCreator()).toContain(TEMPLATE_VERSION);
  });
  it("shows the signed-in advisor's card on the first page and in every footer", async () => {
    const d = { ...proposalDoc(snap, "client", "R-0002", "2026-12-14T10:05:00Z"),
      advisor: { name: "Paolo Consulente (demo)", title: "Consulente finanziario", phone: "+39 000 0000000", email: "demo@example.invalid", office: "Ufficio Demo, Milano" } };
    const t = await joined(await renderPdf(d));
    for (const s of ["Consulente finanziario", "+39 000 0000000", "demo@example.invalid", "Ufficio Demo, Milano"]) expect(t).toContain(s);
    expect(t).toContain("Paolo Consulente (demo) · +39 000 0000000 · demo@example.invalid · Studio Demo");
  });

  it("the client version shows sources, assumptions and notices, but not internal notes", async () => {
    const t = await joined(await renderPdf(proposalDoc(snap, "client", "R-0001", "2026-12-14T10:05:00Z")));
    expect(t).toContain("DOCUMENTO PER IL CLIENTE");
    expect(t).toContain("kid-1.pdf del 2026-01-10, pag. 3");
    expect(t).toContain("DA VERIFICARE");
    expect(t).toMatch(/non costituisce raccomandazione/);
    expect(t).toMatch(/non revisionato dalla compliance/);
    expect(t).toContain(TEMPLATE_VERSION);
    expect(t).not.toContain("nota interna demo");
    expect(t).toContain("Non inclusi nel calcolo: Polizza Demo (costi correnti non verificati)");
  });
  it("the internal version is marked and includes the advisor's notes", async () => {
    const t = await joined(await renderPdf(proposalDoc(snap, "internal", "R-0002", "2026-12-14T10:05:00Z")));
    expect(t).toContain("DOCUMENTO INTERNO - NON CONSEGNARE AL CLIENTE");
    expect(t).toContain("nota interna demo");
  });
  it("values in the PDF are the engine's values", async () => {
    const t = await joined(await renderPdf(proposalDoc(snap, "client", "R-0003", "2026-12-14T10:05:00Z")));
    const net = proj.value[0]!.scenarios[1]!.netValue.toLocaleString("it-IT", { style: "currency", currency: "EUR", maximumFractionDigits: 0 }).replace(/\s/g, " ");
    expect(t).toContain(net);
  });
  it("long content flows over pages; unsupported characters do not break rendering", async () => {
    const rows = Array.from({ length: 120 }, (_, i) => [`Riga ${i} ≥ → Σ ✓ 漢`, "x".repeat(200)]);
    const b = await renderPdf({ ...comparisonDoc({ orgName: "Studio Demo", preparedBy: "x", clientName: null, products: [], rows: [] }, "internal", "R", "2026-12-14T10:00:00Z"),
      blocks: [{ kind: "table", head: ["a", "b"], rows }] });
    const pdf = await PDFDocument.load(b);
    expect(pdf.getPageCount()).toBeGreaterThan(3);
    const t = await joined(b);
    expect(t).toContain(">=");
    expect(t).toMatch(/Pagina 1 di \d/);
  });
  it("comparison marks unverified data instead of guessing; product sheet lists sources", async () => {
    const c = await joined(await renderPdf(comparisonDoc({
      orgName: "Studio Demo", preparedBy: "Anna", clientName: "Cliente Demo Rossi",
      products: [{ name: "A demo", issuer: null }, { name: "B demo", issuer: "Emittente" }],
      rows: [{ label: "Rischio (SRI)", cells: [{ value: 4, unit: "1-7", source: "a.pdf, pag. 2" }, null] }],
    }, "client", "R-9", "2026-12-14T10:00:00Z")));
    expect(c).toContain("4 su 7");
    expect(c).toContain("non verificato");
    expect(c).toContain("A demo - Rischio (SRI): a.pdf, pag. 2");
    const s = await joined(await renderPdf(productSheetDoc({ orgName: "Studio Demo", preparedBy: "Anna", product: { name: "A demo", issuer: null, category: "fondi" }, facts: [] }, "client", "R-10", "2026-12-14T10:00:00Z")));
    expect(s).toContain("Nessun dato verificato");
  });
});
