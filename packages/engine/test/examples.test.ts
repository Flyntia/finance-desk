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
