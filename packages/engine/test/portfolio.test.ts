import { describe, expect, it } from "vitest";
import { analyzePortfolio, isValidIsin, type Holding } from "../src/index.ts";

const h = (name: string, v: number, over: Partial<Holding> = {}): Holding => ({ name, isin: null, assetClass: "equity", currency: "EUR", marketValue: v, maturity: null, ongoingCost: null, ...over });

describe("portfolio analysis", () => {
  it("allocation, concentration and alerts (golden values computed by hand)", () => {
    // weights 0.5, 0.3, 0.2 -> HHI = (0.25+0.09+0.04)*10000 = 3800; effective = 1/0.38 = 2.6
    const r = analyzePortfolio([h("A", 50000), h("B", 30000, { assetClass: "bond" }), h("C", 20000, { currency: "USD", assetClass: null })], "2026-12-14");
    expect(r.value.total).toBe(100000);
    expect(r.value.hhi).toBe(3800);
    expect(r.value.effectivePositions).toBe(2.6);
    expect(r.value.byAssetClass.map((s) => [s.label, s.pct])).toEqual([["Azionario", 50], ["Obbligazionario", 30], ["Non indicata", 20]]);
    expect(r.value.byCurrency.map((s) => [s.key, s.pct])).toEqual([["EUR", 80], ["USD", 20]]);
    expect(r.value.alerts).toHaveLength(2); // A 50% and B 30% exceed 20%; C at exactly 20% does not
    expect(r.value.missing.join(" ")).toMatch(/1 posizioni senza classe/);
  });
  it("weighted documented cost only on covered value, with sources; maturities within the window", () => {
    // covered: 60000 @1.5% + 20000 @0.5% -> 1000 / 80000 = 1.25%; annual = 900 + 100 = 1000
    const r = analyzePortfolio([
      h("F1", 60000, { ongoingCost: { pct: 1.5, source: "kid-1.pdf, pag. 2" } }),
      h("F2", 20000, { ongoingCost: { pct: 0.5, source: "kid-2.pdf, pag. 2" } }),
      h("BTP", 20000, { assetClass: "bond", maturity: "2027-06-01" }),
      h("Old", 0, { maturity: "2030-01-01" }),
    ], "2026-12-14");
    expect(r.value.cost).toMatchObject({ weightedPct: 1.25, coveredPct: 80, annualEstimate: 1000 });
    expect(r.value.cost.sources[0]).toContain("kid-1.pdf, pag. 2");
    expect(r.value.maturities).toEqual([{ name: "BTP", date: "2027-06-01", value: 20000 }]);
    expect(r.value.missing.join(" ")).toMatch(/80% del controvalore/);
  });
  it("same ISIN in two rows counts as one position", () => {
    const r = analyzePortfolio([h("X", 10, { isin: "IE00B4L5Y983" }), h("X bis", 10, { isin: "IE00B4L5Y983" }), h("Y", 20)], "2026-12-14");
    expect(r.value.positions).toBe(2);
    expect(r.value.hhi).toBe(5000);
  });
  it("rejects empty, negative or zero portfolios", () => {
    expect(() => analyzePortfolio([], "2026-12-14")).toThrow(RangeError);
    expect(() => analyzePortfolio([h("A", -1)], "2026-12-14")).toThrow(/Controvalore/);
    expect(() => analyzePortfolio([h("A", 0)], "2026-12-14")).toThrow(/zero/);
  });
  it("validates ISIN check digits", () => {
    expect(isValidIsin("IE00B4L5Y983")).toBe(true); // iShares Core MSCI World (public identifier)
    expect(isValidIsin("US0378331005")).toBe(true); // Apple Inc.
    expect(isValidIsin("US0378331006")).toBe(false);
    expect(isValidIsin("IT0005")).toBe(false);
  });
});
