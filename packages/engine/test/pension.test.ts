import { describe, expect, it } from "vitest";
import { pensionGap, validatePension, type PensionInput } from "../src/index.ts";

const base: PensionInput = {
  currentAge: 40, retirementAge: 67, netMonthlyIncome: 2500, targetReplacementPct: 80, publicPensionMonthly: 1500,
  publicPensionSource: "simulazione INPS demo del 01/12/2026", existingCapital: 10000, monthlyContribution: 100, payoutYears: 20,
  inflationPct: 2, payoutReturnPct: 2, scenarios: [{ name: "Base", returnPct: 2 }],
};

describe("pension gap", () => {
  it("zero real returns: every figure is plain arithmetic", () => {
    // nominal 2% with 2% inflation = 0% real. target 2000, gap 500, need 500*240 = 120000.
    // projected = 10000 + 100*12*27 = 42400; shortfall 77600; extra = 77600 / 324 = 239.51
    const r = pensionGap(base).value;
    expect(r).toMatchObject({ years: 27, targetMonthly: 2000, gapMonthly: 500, capitalNeeded: 120000 });
    expect(r.scenarios[0]).toMatchObject({ realReturnPct: 0, projectedCapital: 42400, shortfall: 77600, extraMonthlySaving: 239.51 });
  });
  it("positive real return (golden values computed independently)", () => {
    // real = 1.0506/1.02 - 1 = 3%; monthly i = 1.03^(1/12)-1 = 0.00246627; n = 324
    // (1+i)^324 = 1.03^27 = 2.2213; FV annuity = (2.2213-1)/0.00246627 = 495.21
    // projected = 10000*2.2213 + 100*495.21 = 71734 (approx)
    const r = pensionGap({ ...base, scenarios: [{ name: "Favorevole", returnPct: 5.06 }] }).value.scenarios[0]!;
    expect(r.realReturnPct).toBe(3);
    expect(r.projectedCapital).toBeCloseTo(71734, -1);
    expect(r.shortfall).toBeCloseTo(120000 - r.projectedCapital, 2);
  });
  it("no gap when the public pension covers the target", () => {
    const r = pensionGap({ ...base, publicPensionMonthly: 2100 }).value;
    expect([r.gapMonthly, r.capitalNeeded, r.scenarios[0]!.shortfall, r.scenarios[0]!.extraMonthlySaving]).toEqual([0, 0, 0, 0]);
  });
  it("payout rate above inflation lowers the capital needed", () => {
    expect(pensionGap({ ...base, payoutReturnPct: 4 }).value.capitalNeeded).toBeLessThan(120000);
  });
  it("validates inputs and requires the source of the public pension", () => {
    expect(validatePension({ ...base, retirementAge: 40 })).toContain("L'età di pensionamento deve essere maggiore di quella attuale");
    expect(validatePension({ ...base, publicPensionSource: "" }).join()).toMatch(/fonte/);
    expect(() => pensionGap({ ...base, scenarios: [] })).toThrow(RangeError);
  });
  it("declares assumptions and limits", () => {
    const r = pensionGap(base);
    expect(r.assumptions.join(" ")).toContain("simulazione INPS demo");
    expect(r.limits.join(" ")).toMatch(/non è una previsione/);
  });
});

describe("parseDecimal", () => {
  it("reads Italian and international notation, rejects garbage", async () => {
    const { parseDecimal } = await import("../src/index.ts");
    expect(["2.500,50", "2500,5", "2500.50", "2.500", "-1,5", "80 %", "€ 1.000", "", "abc", "1.2.3,4,5"].map(parseDecimal))
      .toEqual([2500.5, 2500.5, 2500.5, 2500, -1.5, 80, 1000, NaN, NaN, NaN]);
  });
});
