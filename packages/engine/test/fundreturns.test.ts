import { describe, expect, it } from "vitest";
import { fundReturns } from "../src/index.ts";

// Hand-worked: 100 → 110 = +10%; 110 → 99 = −10%; mean 0%; (99/100)^(1/2) − 1 = −0,50%; 99 → 103,95 = +5%.
describe("fundReturns", () => {
  const navs = [{ date: "2023-12-31", nav: 100 }, { date: "2024-12-31", nav: 110 }, { date: "2025-12-31", nav: 99 }, { date: "2026-06-30", nav: 103.95 }];
  it("calendar years, year to date and averages", () => {
    const v = fundReturns(navs).value;
    expect(v.years).toEqual([{ year: 2024, pct: 10 }, { year: 2025, pct: -10 }]);
    expect(v.ytd).toEqual({ from: "2025-12-31", to: "2026-06-30", pct: 5 });
    expect(v.averagePct).toBe(0);
    expect(v.annualizedPct).toBe(-0.5);
  });
  it("a missing year end breaks the year and the compound rate", () => {
    const v = fundReturns([{ date: "2022-12-31", nav: 100 }, { date: "2023-12-31", nav: 120 }, { date: "2025-12-31", nav: 90 }]).value;
    expect(v.years).toEqual([{ year: 2023, pct: 20 }]);
    expect(v.annualizedPct).toBe(20);
  });
  it("nothing to compute", () => {
    expect(fundReturns([{ date: "2025-12-31", nav: 10 }]).value).toEqual({ years: [], ytd: null, averagePct: null, annualizedPct: null });
  });
});

// Hand-worked: year ends 100, 120, 90, 99 (2022→2025): years +20%, −25%, +10%; 3-year rate = 0,99^(1/3) − 1 = −0,3345% → −0,33%;
// last 2026-12-16 at 103,95 → YTD 103,95/99 − 1 = +5,00%.
import { fundSnapshot } from "../src/index.ts";
describe("fundSnapshot", () => {
  const navs = [{ date: "2022-12-31", nav: 100 }, { date: "2023-12-31", nav: 120 }, { date: "2024-12-31", nav: 90 }, { date: "2025-12-31", nav: 99 }, { date: "2026-12-16", nav: 103.95 }];
  it("latest value, year to date, three years, best and worst year", () => {
    const v = fundSnapshot(navs).value;
    expect(v.last).toEqual({ date: "2026-12-16", nav: 103.95 });
    expect(v.ytdPct).toBe(5);
    expect(v.last3yPct).toBe(-0.33);
    expect(v.bestYear).toEqual({ year: 2023, pct: 20 });
    expect(v.worstYear).toEqual({ year: 2024, pct: -25 });
  });
  it("no three-year figure without three full years", () => {
    expect(fundSnapshot(navs.slice(2)).value.last3yPct).toBeNull();
  });
});
