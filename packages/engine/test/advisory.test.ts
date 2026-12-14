import { describe, expect, it } from "vitest";
import { IT_TAX_2026, advisoryProjection, projectPlan, type AdvisoryInput } from "../src/index.ts";

const input: AdvisoryInput = {
  goal: "capitale", horizonYears: 10, mode: "lump", amount: 10000, wrapper: "taxable",
  mix: { equity: 0.6, bonds: 0.4, guaranteed: 0 },
  scenarios: [{ name: "Prudente", equity: 2, bonds: 1, guaranteed: 0 }, { name: "Base", equity: 5, bonds: 2, guaranteed: 0 }],
};
const alt = (label: string, ongoing: number, entry: number) => ({ label, productId: null, ongoingPercent: ongoing, entryPercent: entry, source: "kid.pdf, pag. 3" });

describe("advisory projection", () => {
  it("applies the same scenarios to each alternative's costs, matching the planner", () => {
    const r = advisoryProjection(input, [alt("A", 1.85, 3), alt("B", 0.9, 0)], IT_TAX_2026);
    expect(r.value).toHaveLength(2);
    const direct = projectPlan({ mode: "lump", amount: 10000, years: 10, mix: input.mix, scenarios: input.scenarios, entryPercent: 3, annualCostPercent: [1.85], wrapper: "taxable" }, IT_TAX_2026);
    expect(r.value[0]!.scenarios).toEqual(direct.value);
    // lower costs → higher value, same scenario (a property of the maths, not a recommendation)
    expect(r.value[1]!.scenarios[1]!.netValue).toBeGreaterThan(r.value[0]!.scenarios[1]!.netValue);
    expect(r.assumptions.some((a) => a.includes("fonte: kid.pdf, pag. 3"))).toBe(true);
    expect(r.limits.some((l) => /adeguatezza/.test(l))).toBe(true);
  });
  it("rejects out-of-range inputs", () => {
    expect(() => advisoryProjection({ ...input, horizonYears: 0 }, [alt("A", 1, 0)], IT_TAX_2026)).toThrow(/orizzonte/);
    expect(() => advisoryProjection({ ...input, scenarios: [{ name: "x", equity: 80, bonds: 0, guaranteed: 0 }] }, [alt("A", 1, 0)], IT_TAX_2026)).toThrow(/rendimenti/);
    expect(() => advisoryProjection(input, [], IT_TAX_2026)).toThrow(/alternative/);
    expect(() => advisoryProjection(input, [alt("A", 25, 0)], IT_TAX_2026)).toThrow(/costi/);
    expect(() => advisoryProjection({ ...input, goal: "x" as never }, [alt("A", 1, 0)], IT_TAX_2026)).toThrow(/obiettivo/);
  });
});
