import { describe, expect, it } from "vitest";
import { analyzePortfolio } from "@finance-desk/engine";
import { portfolioDoc, renderPdf } from "../src/index.ts";
import { pdfText } from "./pdftext.ts";

describe("M8 reports", () => {
  it("portfolio PDF: totals, allocation, documented costs with source, missing data, no recommendation", async () => {
    const a = analyzePortfolio([
      { name: "Fondo Demo Azionario Globale", isin: "XS0000000009", assetClass: "equity", currency: "EUR", marketValue: 60000, maturity: null, ongoingCost: { pct: 1.85, source: "kid-1.pdf, pag. 3" } },
      { name: "BTP demo 2027", isin: null, assetClass: "bond", currency: "EUR", marketValue: 40000, maturity: "2027-06-01", ongoingCost: null },
    ], "2026-12-01");
    const doc = portfolioDoc({ orgName: "Studio Demo", preparedBy: "Anna Demo", clientName: "Cliente Demo", name: "Dossier demo", asOf: "2026-12-01", filename: "estratto.csv",
      holdings: [{ name: "Fondo Demo Azionario Globale", isin: "XS0000000009", assetClass: "equity", marketValue: 60000, cost: "1,85%" }, { name: "BTP demo 2027", isin: null, assetClass: "bond", marketValue: 40000, cost: null }],
      analysis: a.value, formula: a.formula, assumptions: a.assumptions, limits: a.limits }, "client", "ABCD1234", "2026-12-14T10:00:00Z");
    const pdf = await renderPdf(doc);
    const text = pdfText(pdf).join(" ");
    for (const s of ["Analisi del portafoglio", "100.000,00 €", "Azionario", "60%", "kid-1.pdf, pag. 3", "Scadenze nei prossimi 12 mesi", "non verificato", "non è una raccomandazione", "DOCUMENTO PER IL CLIENTE"]) {
      expect(text).toContain(s);
    }
    expect(await renderPdf(doc)).toEqual(pdf); // deterministic
  });
});

describe("pension report", () => {
  it("states the public pension source, scenarios and that it is not a forecast; notes only internally", async () => {
    const { pensionGap } = await import("@finance-desk/engine");
    const { pensionDoc } = await import("../src/index.ts");
    const input = { currentAge: 40, retirementAge: 67, netMonthlyIncome: 2500, targetReplacementPct: 80, publicPensionMonthly: 1500,
      publicPensionSource: "simulazione INPS demo del 01/12/2026", existingCapital: 10000, monthlyContribution: 100, payoutYears: 20,
      inflationPct: 2, payoutReturnPct: 2, scenarios: [{ name: "Base", returnPct: 2 }] };
    const r = pensionGap(input);
    const data = { orgName: "Studio Demo", preparedBy: "Anna Demo", clientName: "Cliente Demo", input, result: r.value, formula: r.formula, assumptions: r.assumptions, limits: r.limits, notes: "nota riservata" };
    const client = pdfText(await renderPdf(pensionDoc(data, "client", "REF00001", "2026-12-14T10:00:00Z"))).join(" ");
    for (const s of ["divario previdenziale", "simulazione INPS demo", "120.000,00 €", "239,51 €", "non è una previsione"]) expect(client).toContain(s);
    expect(client).not.toContain("nota riservata");
    const internal = pdfText(await renderPdf(pensionDoc(data, "internal", "REF00001", "2026-12-14T10:00:00Z"))).join(" ");
    expect(internal).toContain("nota riservata");
  });
});

describe("appointment dossier", () => {
  it("is always internal and marked as containing personal data", async () => {
    const { dossierDoc } = await import("../src/index.ts");
    const doc = dossierDoc({ orgName: "Studio Demo", preparedBy: "Anna Demo",
      appointment: { title: "Revisione annuale", when: "lunedì 15 marzo 2027 alle ore 10:00", location: "Studio", owner: "Anna Demo", notes: "portare estratti" },
      client: { name: "Cliente Demo", phone: "+390000000001", email: null, birthday: "14/3", consent: "sì (servizio)" },
      sessions: [{ title: "Revisione demo", status: "finalizzata", date: "2026-12-01" }], portfolios: [{ name: "Dossier demo", asOf: "2026-12-01", total: 100000, positions: 3 }],
      tasks: [], interactions: [] }, "REF00002", "2026-12-14T10:00:00Z");
    expect(doc.audience).toBe("internal");
    const text = pdfText(await renderPdf(doc)).join(" ");
    for (const s of ["Dossier appuntamento", "DOCUMENTO INTERNO", "portare estratti", "Nessuna attività aperta", "100.000,00 €", "non consegnarlo"]) expect(text).toContain(s);
  });
});

describe("firm logo", () => {
  // 16x16 solid PNG generated with pdf-lib-compatible encoding (zlib), built at test time
  async function png16(): Promise<Uint8Array> {
    const { deflateSync } = await import("node:zlib");
    const crcTable = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
    const crc = (b: Buffer) => { let c = 0xffffffff; for (const x of b) c = crcTable[(c ^ x) & 0xff]! ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
    const chunk = (type: string, data: Buffer) => { const len = Buffer.alloc(4); len.writeUInt32BE(data.length); const td = Buffer.concat([Buffer.from(type), data]); const c = Buffer.alloc(4); c.writeUInt32BE(crc(td)); return Buffer.concat([len, td, c]); };
    const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(16, 0); ihdr.writeUInt32BE(16, 4); ihdr[8] = 8; ihdr[9] = 2;
    const raw = Buffer.concat(Array.from({ length: 16 }, () => Buffer.concat([Buffer.from([0]), Buffer.alloc(48, 0x33)])));
    return new Uint8Array(Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk("IHDR", ihdr), chunk("IDAT", deflateSync(raw)), chunk("IEND", Buffer.alloc(0))]));
  }
  it("accepts real PNGs only, and embeds them deterministically", async () => {
    const { validateLogo, productSheetDoc } = await import("../src/index.ts");
    const logo = await png16();
    expect(await validateLogo(logo)).toBe("image/png");
    expect(await validateLogo(new TextEncoder().encode("<svg></svg>"))).toBeNull();
    expect(await validateLogo(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 1, 2, 3, 4, 5]))).toBeNull(); // PNG signature, broken body
    expect(await validateLogo(new Uint8Array(400 * 1024).fill(0xff))).toBeNull();
    const doc = { ...productSheetDoc({ orgName: "Studio Demo", preparedBy: "A", product: { name: "P", issuer: null, category: "fondi" }, facts: [] }, "client", "R", "2026-12-14T10:00:00Z"), logo: { bytes: logo, mime: "image/png" as const } };
    const a = await renderPdf(doc), b = await renderPdf(doc);
    expect(a).toEqual(b);
    expect(Buffer.from(a).toString("latin1")).toContain("/Subtype /Image");
    expect(pdfText(a).join(" ")).toContain("report-tpl-1.1");
  });
});
