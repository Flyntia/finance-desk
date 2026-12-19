import { describe, expect, it } from "vitest";
import { costExample, parseCostRange } from "../src/index.ts";

// Golden values worked out by hand: 10.000 € × 1,04% = 104 € a year, × 5 = 520 €.
// 10.000 € × 1,88% = 188 €, × 6 = 1.128 €; 10.000 € × 7,15% = 715 €, × 6 = 4.290 €.
describe("costExample", () => {
  it("single value", () => {
    expect(costExample(10000, 1.04, 5).value).toEqual({ low: { perYear: 104, total: 520 }, high: { perYear: 104, total: 520 } });
  });
  it("KID range", () => {
    expect(costExample(10000, [1.88, 7.15], 6).value).toEqual({ low: { perYear: 188, total: 1128 }, high: { perYear: 715, total: 4290 } });
  });
  it("refuses impossible inputs", () => {
    expect(() => costExample(0, 1, 5)).toThrow(RangeError);
    expect(() => costExample(1000, [3, 2], 5)).toThrow(RangeError);
  });
  it("reads KID values", () => {
    expect(parseCostRange("1,88 – 7,15")).toEqual([1.88, 7.15]);
    expect(parseCostRange(1.04)).toEqual([1.04, 1.04]);
    expect(parseCostRange("nessuno al periodo consigliato")).toBeNull();
  });
});

// Hand-worked: mean 6,5, swing 15, 16 years. Lump sum: 1,28 × 15 / √16 = 4,8 → 1,70 / 6,50 / 11,30.
// Monthly plan: N = 8 → 1,28 × 15 / √8 = 19,2 / 2,8284 = 6,788 → −0,29 / 6,50 / 13,29.
import { scenarioBand } from "../src/index.ts";
describe("scenarioBand", () => {
  it("lump sum and monthly plan", () => {
    expect(scenarioBand({ meanPct: 6.5, sdPct: 15, years: 16, gradual: false }).value).toEqual({ prudentPct: 1.7, meanPct: 6.5, favourablePct: 11.3 });
    expect(scenarioBand({ meanPct: 6.5, sdPct: 15, years: 16, gradual: true }).value).toEqual({ prudentPct: -0.29, meanPct: 6.5, favourablePct: 13.29 });
  });
  it("rejects impossible inputs", () => { expect(() => scenarioBand({ meanPct: 6, sdPct: -1, years: 10, gradual: false })).toThrow(); });
});
