/**
 * Advisory projection: the same client inputs and the same (user-defined) scenarios applied to the documented
 * costs of each product discussed. It shows the effect of costs, side by side. It does NOT rank products,
 * recommend one, or assess suitability: the choice stays with the advisor and the client.
 */
import type { Explained } from "./index.ts";
import type { AssumptionSet } from "./assumptions.ts";
import { projectPlan, type AssetMix, type PlannerScenarioResult, type ScenarioReturns } from "./planner.ts";

export const GOALS = ["pensione", "casa", "studi", "riserva", "capitale", "altro"] as const;
export type Goal = (typeof GOALS)[number];

export interface AdvisoryInput {
  goal: Goal;
  goalNote?: string;
  horizonYears: number;
  mode: "lump" | "monthly";
  amount: number;
  mix: AssetMix;
  scenarios: readonly ScenarioReturns[];
  wrapper: "taxable" | "pension";
}

/** Costs of one alternative: from a product's verified KID facts (with source) or entered by hand. */
export interface CostSource {
  label: string;
  productId: string | null;
  ongoingPercent: number;
  entryPercent: number;
  source: string;
}

export interface AlternativeResult {
  label: string;
  productId: string | null;
  ongoingPercent: number;
  entryPercent: number;
  source: string;
  scenarios: PlannerScenarioResult[];
}

export function validateAdvisoryInput(i: AdvisoryInput): void {
  if (!(GOALS as readonly string[]).includes(i.goal)) throw new RangeError("obiettivo non valido");
  if (!Number.isInteger(i.horizonYears) || i.horizonYears < 1 || i.horizonYears > 50) throw new RangeError("orizzonte tra 1 e 50 anni");
  if (!(i.amount > 0) || i.amount > (i.mode === "lump" ? 50_000_000 : 1_000_000)) throw new RangeError("importo non valido");
  if (i.scenarios.length < 1 || i.scenarios.length > 3) throw new RangeError("da 1 a 3 scenari");
  for (const s of i.scenarios) for (const r of [s.equity, s.bonds, s.guaranteed]) if (!(r >= -30 && r <= 30)) throw new RangeError("rendimenti ipotizzati tra -30% e 30%");
}

export function advisoryProjection(input: AdvisoryInput, alternatives: readonly CostSource[], assumptions: AssumptionSet): Explained<AlternativeResult[]> {
  validateAdvisoryInput(input);
  if (alternatives.length < 1 || alternatives.length > 4) throw new RangeError("da 1 a 4 alternative");
  let formula = "", used: string[] = [], limits: string[] = [];
  const value = alternatives.map((a) => {
    if (!(a.ongoingPercent >= 0 && a.ongoingPercent < 20) || !(a.entryPercent >= 0 && a.entryPercent < 20)) throw new RangeError("costi tra 0 e 20%");
    const r = projectPlan({
      mode: input.mode, amount: input.amount, years: input.horizonYears, mix: input.mix, scenarios: input.scenarios,
      entryPercent: a.entryPercent, annualCostPercent: [a.ongoingPercent], wrapper: input.wrapper,
    }, assumptions);
    formula = r.formula; used = r.assumptions; limits = r.limits;
    return { label: a.label, productId: a.productId, ongoingPercent: a.ongoingPercent, entryPercent: a.entryPercent, source: a.source, scenarios: r.value };
  });
  return {
    value,
    formula,
    inputs: { goal: input.goal, horizonYears: input.horizonYears, mode: input.mode, amount: input.amount, wrapper: input.wrapper, alternatives: alternatives.length },
    assumptions: [...used, ...alternatives.map((a) => `Costi «${a.label}»: correnti ${a.ongoingPercent}% annuo, ingresso ${a.entryPercent}% · fonte: ${a.source}`)],
    limits: [
      ...limits,
      "Le alternative differiscono solo per i costi indicati: stesso mix e stessi scenari per tutte",
      "Non è una raccomandazione né una valutazione di adeguatezza: la scelta resta del consulente con il cliente",
    ],
  };
}
