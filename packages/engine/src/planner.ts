import type { Explained } from "./index.ts";
import { roundCents } from "./money.ts";
import { AssumptionReader, type AssumptionSet } from "./assumptions.ts";

/** Weights of the asset classes in the solution (must sum to 1). */
export interface AssetMix {
  equity: number;
  bonds: number;
  guaranteed: number;
}

/** Annual return (%) of each asset class in one scenario. These are user-defined assumptions, never defaults. */
export interface ScenarioReturns {
  name: string;
  equity: number;
  bonds: number;
  guaranteed: number;
}

export interface PlannerInput {
  mode: "lump" | "monthly";
  amount: number;
  years: number;
  mix: AssetMix;
  scenarios: readonly ScenarioReturns[];
  /** One-off entry fee in euro (paid at the start). */
  entryFee?: number;
  /** Entry fee in % of each amount paid in. */
  entryPercent?: number;
  /** Ongoing annual cost in %, per year (index 0 = year 1; last value reused). */
  annualCostPercent: readonly number[];
  annualFixedFee?: number;
  wrapper: "taxable" | "pension";
  stampDuty?: boolean;
  taxClass?: "standard" | "gov_bonds";
}

export interface PlannerScenarioResult {
  name: string;
  grossReturnPercent: number;
  finalValue: number;
  totalPaid: number;
  costs: number;
  tax: number;
  netValue: number;
  yearEndValues: number[];
}

/**
 * Yearly projection (legacy `plSim`) with one correction: in monthly mode the legacy code gave each year's
 * contributions half a year of growth and then a full year again. Here contributions paid during the year
 * receive half a year of growth (mid-year approximation), once.
 */
export function projectPlan(input: PlannerInput, assumptions: AssumptionSet): Explained<PlannerScenarioResult[]> {
  const { mode, amount, years, mix } = input;
  if (!(amount > 0)) throw new RangeError("amount must be > 0");
  if (!Number.isInteger(years) || years < 1 || years > 60) throw new RangeError("years must be an integer in 1..60");
  const w = mix.equity + mix.bonds + mix.guaranteed;
  if ([mix.equity, mix.bonds, mix.guaranteed].some((x) => x < 0) || Math.abs(w - 1) > 1e-9) throw new RangeError("mix weights must be ≥ 0 and sum to 1");
  if (input.scenarios.length === 0) throw new RangeError("at least one scenario is required");
  if (input.annualCostPercent.length === 0 || input.annualCostPercent.some((c) => !(c >= 0 && c < 20))) throw new RangeError("annualCostPercent values must be in 0..20");
  const entryPercent = input.entryPercent ?? 0;
  if (!(entryPercent >= 0 && entryPercent < 20)) throw new RangeError("entryPercent must be in 0..20");

  const A = new AssumptionReader(assumptions);
  const pension = input.wrapper === "pension";
  const stamp = input.stampDuty ?? !pension;
  const bollo = stamp ? A.get("tax.stamp_duty") / 100 : 0;
  const returnTax = pension ? A.get("pension.return_tax") / 100 : 0;
  const gainTax = pension ? 0 : (input.taxClass === "gov_bonds" ? A.get("tax.gov_bonds") : A.get("tax.capital_gain")) / 100;
  const entryFee = input.entryFee ?? 0;
  const fix = input.annualFixedFee ?? 0;

  const value = input.scenarios.map((sc) => {
    const g = (mix.equity * sc.equity + mix.bonds * sc.bonds + mix.guaranteed * sc.guaranteed) / 100;
    let v = mode === "lump" ? amount - entryFee - (amount * entryPercent) / 100 : -entryFee;
    let paid = mode === "lump" ? amount : 0;
    let costs = entryFee + (mode === "lump" ? (amount * entryPercent) / 100 : 0);
    const path = [roundCents(Math.max(v, 0))];
    for (let y = 1; y <= years; y++) {
      const a = input.annualCostPercent[Math.min(y - 1, input.annualCostPercent.length - 1)]! / 100 + bollo;
      let r = g - a;
      if (pension && r > 0) r *= 1 - returnTax;
      const start = v;
      v = start * (1 + r);
      costs += Math.max(0, start) * a;
      if (mode === "monthly") {
        const c = amount * 12;
        const net = c * (1 - entryPercent / 100);
        paid += c;
        costs += c - net + net * a * 0.5;
        v += net * (1 + r / 2);
      }
      v -= fix;
      costs += fix;
      path.push(roundCents(v));
    }
    const tax = Math.max(0, v - paid) * gainTax;
    return {
      name: sc.name,
      grossReturnPercent: g * 100,
      finalValue: roundCents(v),
      totalPaid: roundCents(paid),
      costs: roundCents(costs),
      tax: roundCents(tax),
      netValue: roundCents(v - tax),
      yearEndValues: path,
    };
  });

  return {
    value,
    formula:
      "r = Σ peso × rendimento classe − costo annuo − bollo" +
      (pension ? " (se r > 0: r × (1 − imposta sui rendimenti))" : "") +
      "; ogni anno V ← V × (1 + r)" +
      (mode === "monthly" ? " + versamenti netti dell'anno × (1 + r/2)" : "") +
      " − costo fisso; imposta finale sul guadagno",
    inputs: { mode, amount, years, equity: mix.equity, bonds: mix.bonds, guaranteed: mix.guaranteed, wrapper: input.wrapper },
    assumptions: [
      ...A.describe(),
      ...input.scenarios.map((s) => `Scenario «${s.name}»: azionario ${s.equity}%, obbligazionario ${s.bonds}%, gestione separata ${s.guaranteed}% annuo (ipotesi dell'utente)`),
      mode === "monthly" ? "Versamenti mensili trattati come pagati a metà anno" : "Capitale versato tutto all'inizio",
    ],
    limits: [
      "Proiezione illustrativa con rendimenti costanti: i mercati reali oscillano",
      pension ? "Previdenza: la tassazione della prestazione finale e il risparmio IRPEF non sono inclusi qui" : "Minusvalenze, inflazione e riscatti anticipati esclusi",
    ],
  };
}
