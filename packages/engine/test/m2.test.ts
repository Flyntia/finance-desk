import { describe, expect, it } from "vitest";
import {
  IT_TAX_2026, MissingAssumptionError, allocateBuckets, buildPacSchedule, geometricMeanPercent, projectPlan,
  scenariosFromHistory, simulatePac, withOverrides, type PacPlanInput,
} from "../src/index.ts";

// Expected values come from an independent Perl Math::BigFloat (40 digits) implementation
// (docs/TEST_REPORT.md, M2), not from this code.

describe("scenarios from history", () => {
  it("geometric means match the independent reference", () => {
    expect(geometricMeanPercent([10, -10, 5, 20, -5])).toBeCloseTo(3.4536621887, 9);
    expect(geometricMeanPercent([10, -10])).toBeCloseTo((Math.sqrt(0.99) - 1) * 100, 12);
  });
  it("picks worst, average and best 3-year windows (under 10 years of data)", () => {
    const s = scenariosFromHistory([10, -10, 5, 20, -5], 2018, "Serie di prova sintetica").value;
    expect(s.map((x) => x.name)).toEqual(["peggiore", "medio", "migliore"]);
    expect(s[0]!.annualReturnPercent).toBeCloseTo(1.2997012504, 9);
    expect(s[0]!.label).toBe("Peggiori 3 anni (2018-2020)");
    expect(s[1]!.annualReturnPercent).toBeCloseTo(3.4536621887, 9);
    expect(s[2]!.annualReturnPercent).toBeCloseTo(6.1772281391, 9);
    expect(s[2]!.label).toBe("Migliori 3 anni (2020-2022)");
  });
  it("uses 5-year windows from 10 years of data", () => {
    expect(scenariosFromHistory(Array(10).fill(4), 2010, "x").value[0]!.label).toMatch(/^Peggiori 5 anni/);
  });
  it("requires a source and enough data", () => {
    expect(() => scenariosFromHistory([1, 2, 3], 2020, " ")).toThrow(/source/);
    expect(() => scenariosFromHistory([1, 2], 2020, "x")).toThrow(/3 years/);
    expect(() => geometricMeanPercent([-100])).toThrow();
  });
});

const base: PacPlanInput = {
  instalment: 100, paymentsPerYear: 12, years: 2, initial: { kind: "none" },
  commission: { percentOfTotal: 3, model: "linear" },
};

describe("PAC schedule", () => {
  it("no initial payment: N instalments from month 0", () => {
    const s = buildPacSchedule(base);
    expect(s.payments).toHaveLength(24);
    expect(s.payments[0]!.month).toBe(0);
    expect(s.payments[23]!.month).toBe(23);
    expect(s.totalPaid).toBe(2400);
    expect(s.totalCommission).toBeCloseTo(72, 10);
  });
  it("advance instalments count toward the plan", () => {
    const s = buildPacSchedule({ ...base, years: 5, initial: { kind: "advance", instalments: 12 }, commission: { percentOfTotal: 4, model: "front_third_cap_third" } });
    expect(s.payments).toHaveLength(49);
    expect(s.totalPaid).toBe(6000);
    expect(s.firstPaymentCommission).toBe(80);
    expect(s.payments[1]!.commission).toBeCloseTo(160 / 48, 12);
    expect(s.warnings.join()).toMatch(/concentrata all'inizio/);
  });
  it("lump initial payment is extra and the instalments start one period later", () => {
    const s = buildPacSchedule({ ...base, paymentsPerYear: 4, years: 1, initial: { kind: "lump", amount: 1000 } });
    expect(s.payments.map((p) => p.month)).toEqual([0, 3, 6, 9, 12]);
    expect(s.totalPaid).toBe(1400);
  });
  it("front-loaded caps work as documented", () => {
    const mk = (model: PacPlanInput["commission"]["model"]) =>
      buildPacSchedule({ ...base, years: 10, commission: { percentOfTotal: 5, model } }).firstPaymentCommission;
    // total 12000, C = 600, first payment 100
    expect(mk("front_third_cap_third")).toBeCloseTo(100 / 3, 12);
    expect(mk("front_third_cap_first")).toBe(100);
    expect(mk("front_half_cap_first")).toBe(100);
    expect(mk("front_half_cap_30pct")).toBe(30);
    expect(mk("front_30pct_cap_30pct")).toBe(30);
    expect(mk("none")).toBe(0);
  });
  it("discount, per-payment % and fixed fees", () => {
    const s = buildPacSchedule({ ...base, commission: { percentOfTotal: 3, model: "linear", discountPercent: 50 }, perPaymentPercent: 1, fixedFeePerPayment: 1, initialFixedFee: 10 });
    expect(s.payments[0]!.commission).toBeCloseTo(2.5, 12);
    expect(s.payments[0]!.fixedFee).toBe(11);
    expect(s.payments[1]!.invested).toBeCloseTo(96.5, 12);
    expect(s.totalFixedFees).toBe(34);
  });
  it("rejects invalid inputs", () => {
    expect(() => buildPacSchedule({ ...base, instalment: 0 })).toThrow();
    expect(() => buildPacSchedule({ ...base, years: 0 })).toThrow();
    expect(() => buildPacSchedule({ ...base, paymentsPerYear: 5 as never })).toThrow();
    expect(() => buildPacSchedule({ ...base, initial: { kind: "advance", instalments: 24 } })).toThrow();
    expect(() => buildPacSchedule({ ...base, fixedFeePerPayment: -1 })).toThrow();
  });
});

describe("PAC simulation (golden)", () => {
  it("P2: linear 3%, TER 1.5%, returns 6% then -2%, loss → no tax", () => {
    const r = simulatePac(base, { annualReturnsPercent: [6, -2], annualCostPercent: 1.5, wrapper: "taxable" }, IT_TAX_2026).value;
    expect(r.finalValue).toBe(2285.4);
    expect(r.managementCosts).toBe(36.75);
    expect(r.stampDuty).toBe(6.96);
    expect(r.gain).toBe(-114.6);
    expect(r.tax).toBe(0);
    expect(r.yearEndValues).toHaveLength(3);
  });
  it("P3: 12 instalments in advance, front-loaded 4%, TER 2%, 5%", () => {
    const plan: PacPlanInput = { ...base, years: 5, initial: { kind: "advance", instalments: 12 }, commission: { percentOfTotal: 4, model: "front_third_cap_third" } };
    const r = simulatePac(plan, { annualReturnsPercent: [5], annualCostPercent: 2, wrapper: "taxable" }, IT_TAX_2026).value;
    expect(r.finalValue).toBe(6177.23);
    expect(r.managementCosts).toBe(319);
    expect(r.stampDuty).toBe(36.38);
    expect(r.tax).toBe(46.08);
    expect(r.netValue).toBe(6131.15);
  });
  it("P4: pension 200/month for 20 years, 4%, TER 1%, IRPEF 35%", () => {
    const plan: PacPlanInput = { instalment: 200, paymentsPerYear: 12, years: 20, initial: { kind: "none" }, commission: { percentOfTotal: 0, model: "none" } };
    const r = simulatePac(plan, { annualReturnsPercent: [4], annualCostPercent: 1, wrapper: "pension", marginalIncomeTaxPercent: 35 }, IT_TAX_2026);
    expect(r.value.finalValue).toBe(61820.73);
    expect(r.value.stampDuty).toBe(0);
    expect(r.value.tax).toBe(6480);
    expect(r.value.netValue).toBe(55340.73);
    expect(r.value.deductionSaving).toBe(16800);
    expect(r.assumptions.join()).toMatch(/DA VERIFICARE/);
    expect(r.value.warnings.join()).toMatch(/da verificare/);
  });
  it("zero return, zero costs: value equals what was paid", () => {
    const plan: PacPlanInput = { ...base, commission: { percentOfTotal: 0, model: "none" } };
    const r = simulatePac(plan, { annualReturnsPercent: [0], annualCostPercent: 0, wrapper: "taxable", stampDuty: false }, IT_TAX_2026).value;
    expect(r.finalValue).toBe(2400);
    expect(r.tax).toBe(0);
  });
  it("government-bond rate and overrides are traced", () => {
    const set = withOverrides(IT_TAX_2026, { "tax.gov_bonds": 12.5 });
    const plan: PacPlanInput = { ...base, commission: { percentOfTotal: 0, model: "none" } };
    const r = simulatePac(plan, { annualReturnsPercent: [10], annualCostPercent: 0, wrapper: "taxable", taxClass: "gov_bonds", stampDuty: false }, set);
    expect(r.value.tax).toBeCloseTo(r.value.gain * 0.125, 1);
    expect(r.assumptions.join()).toMatch(/impostato dall'utente/);
    expect(() => withOverrides(IT_TAX_2026, { "tax.unknown": 1 })).toThrow(MissingAssumptionError);
  });
  it("fails when a required assumption is missing", () => {
    const empty = { ...IT_TAX_2026, items: [] };
    expect(() => simulatePac(base, { annualReturnsPercent: [5], annualCostPercent: 1, wrapper: "taxable" }, empty)).toThrow(MissingAssumptionError);
  });
});

describe("planner (golden)", () => {
  const scen = [{ name: "medio", equity: 7, bonds: 3, guaranteed: 0 }];
  it("L5: lump 10.000 €, 60/40, 3 years, cost 1.5% + stamp duty", () => {
    const r = projectPlan({ mode: "lump", amount: 10000, years: 3, mix: { equity: 0.6, bonds: 0.4, guaranteed: 0 }, scenarios: scen, annualCostPercent: [1.5], wrapper: "taxable" }, IT_TAX_2026).value[0]!;
    expect(r.grossReturnPercent).toBeCloseTo(5.4, 12);
    expect(r.finalValue).toBe(11151.58);
    expect(r.tax).toBe(299.41);
    expect(r.netValue).toBe(10852.17);
    expect(r.costs).toBe(529.1);
  });
  it("monthly contributions get half a year of growth once (legacy bug fixed: 1.291,50 → 1.230,00)", () => {
    const r = projectPlan({ mode: "monthly", amount: 100, years: 1, mix: { equity: 0, bonds: 1, guaranteed: 0 }, scenarios: [{ name: "x", equity: 0, bonds: 5, guaranteed: 0 }], annualCostPercent: [0], wrapper: "taxable", stampDuty: false }, IT_TAX_2026).value[0]!;
    expect(r.finalValue).toBe(1230);
    expect(r.totalPaid).toBe(1200);
  });
  it("pension: positive returns reduced by the return tax", () => {
    const r = projectPlan({ mode: "lump", amount: 1000, years: 1, mix: { equity: 1, bonds: 0, guaranteed: 0 }, scenarios: [{ name: "x", equity: 10, bonds: 0, guaranteed: 0 }], annualCostPercent: [0], wrapper: "pension" }, IT_TAX_2026).value[0]!;
    expect(r.finalValue).toBe(1080);
    expect(r.tax).toBe(0);
  });
  it("rejects a mix that does not sum to 1", () => {
    expect(() => projectPlan({ mode: "lump", amount: 1, years: 1, mix: { equity: 0.5, bonds: 0.4, guaranteed: 0 }, scenarios: scen, annualCostPercent: [1], wrapper: "taxable" }, IT_TAX_2026)).toThrow(/sum to 1/);
  });
});

describe("bucket allocation", () => {
  it("moves a bucket under its minimum and keeps the total", () => {
    const r = allocateBuckets(1000, { Riserva: 1, Crescita: 2, Pensione: 1 }, [{ bucket: "Pensione", minimum: 300, moveTo: "Crescita", reason: "Quota previdenza sotto la soglia" }]).value;
    expect(r.allocations).toEqual([{ bucket: "Riserva", amount: 250 }, { bucket: "Crescita", amount: 750 }]);
    expect(r.notes).toEqual(["Quota previdenza sotto la soglia"]);
  });
  it("rounds to multiples and preserves the rounded total", () => {
    const r = allocateBuckets(100, { A: 1, B: 1, C: 1 }, [], 5).value;
    expect(r.allocations.reduce((s, a) => s + a.amount, 0)).toBe(100);
    expect(r.allocations.every((a) => a.amount % 5 === 0)).toBe(true);
  });
  it("never names a product", () => {
    const r = allocateBuckets(500, { Crescita: 1 }, []);
    expect(r.limits.join()).toMatch(/non è una raccomandazione/);
  });
});
