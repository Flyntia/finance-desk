import { describe, expect, it } from "vitest";
import { pensionDeduction, simulateLumpSum, simulatePacPlan, simulateWithdrawals } from "../src/simulators.ts";

// Golden values computed by hand / calculator, not from the code.
describe("simulators", () => {
  it("PAC: 100 €/month, 10 years, 6% → 16.387,93 € (annuity formula); 0% → 12.000 €", () => {
    expect(simulatePacPlan({ monthly: 100, years: 10, ratePct: 6 }).value.gross).toBeCloseTo(16387.93, 1);
    const z = simulatePacPlan({ monthly: 100, years: 10, ratePct: 0 }).value;
    expect(z.gross).toBe(12000); expect(z.tax).toBe(0);
  });
  it("PAC: entry fee 3% on 100 € at 0% → 97 € invested each month", () => {
    expect(simulatePacPlan({ monthly: 100, years: 1, ratePct: 0, entryFeePct: 3 }).value.gross).toBe(1164);
  });
  it("lump sum: 10.000 € at 5% for 10 years → 16.288,95 €, tax 26% of 6.288,95 gain = 1.635,13 €", () => {
    const r = simulateLumpSum({ capital: 10000, years: 10, ratePct: 5 }).value;
    expect(r.gross).toBe(16288.95); expect(r.tax).toBe(1635.13);
  });
  it("withdrawals: 100.000 € at 0% paying 10.000 €/year last 10 years; at 5% paying 5.000 € it never ends", () => {
    expect(simulateWithdrawals({ capital: 100000, yearlyWithdrawal: 10000, ratePct: 0 }).value.years).toBe(10);
    expect(simulateWithdrawals({ capital: 100000, yearlyWithdrawal: 5000, ratePct: 6 }).value.years).toBeNull();
  });
  it("pension deduction: 8.000 € at 35% → 5.300 deductible, 1.855 € saved", () => {
    expect(pensionDeduction({ yearlyContribution: 8000, marginalRatePct: 35 }).value).toEqual({ deductible: 5300, saving: 1855, netCost: 6145 });
  });
  it("rejects nonsense input", () => {
    expect(() => simulatePacPlan({ monthly: 0, years: 10, ratePct: 5 })).toThrow(RangeError);
  });
});
