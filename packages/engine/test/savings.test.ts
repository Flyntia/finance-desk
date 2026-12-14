import { describe, expect, it } from "vitest";
import { futureValueMonthly, roundCents } from "../src/index.ts";

// Golden values computed independently with 40-digit arbitrary precision (Perl Math::BigFloat).
describe("futureValueMonthly (golden cases)", () => {
  it.each([
    // R, annual %, years, expected FV
    [100, 0, 10, 12000.0],
    [100, 12, 1, 1268.25], // i = 1%, n = 12: 100 × (1.01^12 − 1) / 0.01 = 1268.2503
    [200, 6, 10, 32775.87], // i = 0.5%, n = 120: 200 × (1.005^120 − 1)/0.005 = 32775.8694
    [50, 3, 30, 29136.84], // i = 0.25%, n = 360: 50 × (1.0025^360 − 1)/0.0025 = 29136.8442
  ])("R=%d, %d%%, %d anni → %d", (R, rate, years, expected) => {
    expect(futureValueMonthly({ monthlyAmount: R, annualRatePercent: rate, years }).value).toBe(expected);
  });

  it("negative rates reduce the total below contributions", () => {
    const r = futureValueMonthly({ monthlyAmount: 100, annualRatePercent: -2, years: 5 });
    expect(r.value).toBeLessThan(6000);
  });

  it("explains formula, inputs, assumptions and limits", () => {
    const r = futureValueMonthly({ monthlyAmount: 100, annualRatePercent: 12, years: 1 });
    expect(r.formula).toContain("(1 + i)^n");
    expect(r.inputs).toMatchObject({ R: 100, n: 12, i: 0.01 });
    expect(r.limits.join(" ")).toMatch(/costi, imposte e inflazione/);
  });

  it.each([
    [{ monthlyAmount: 0, annualRatePercent: 5, years: 10 }],
    [{ monthlyAmount: 100, annualRatePercent: 5, years: 0 }],
    [{ monthlyAmount: 100, annualRatePercent: 5, years: 2.5 }],
    [{ monthlyAmount: 100, annualRatePercent: 150, years: 10 }],
    [{ monthlyAmount: Number.NaN, annualRatePercent: 5, years: 10 }],
  ])("rejects invalid input %o", (input) => {
    expect(() => futureValueMonthly(input)).toThrow(RangeError);
  });
});

describe("roundCents", () => {
  it.each([
    [1.005, 1.01],
    [2.675, 2.68],
    [-1.005, -1.01],
    [0.1 + 0.2, 0.3],
  ])("%d → %d", (x, y) => expect(roundCents(x)).toBe(y));
});
