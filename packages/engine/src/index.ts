/**
 * Finance Desk deterministic calculation engine.
 * Pure functions, no I/O, no AI. Every result carries its formula, inputs and assumptions.
 * M2: PAC, planner, scenarios and bucket allocation ported from BG PRODOTTI (mechanics only, no product data).
 */

export interface Explained<T> {
  value: T;
  formula: string;
  inputs: Record<string, number | string>;
  assumptions: string[];
  limits: string[];
}

export interface MonthlySavingsInput {
  /** Constant contribution paid at the end of each month, in euro. */
  monthlyAmount: number;
  /** Nominal annual rate in percent, compounded monthly (rate/12). */
  annualRatePercent: number;
  years: number;
}

import { parseDecimal, roundCents } from "./money.ts";
export { roundCents, parseDecimal };

export function futureValueMonthly(input: MonthlySavingsInput): Explained<number> {
  const { monthlyAmount, annualRatePercent, years } = input;
  if (!(monthlyAmount > 0)) throw new RangeError("monthlyAmount must be > 0");
  if (!Number.isInteger(years) || years <= 0 || years > 100) throw new RangeError("years must be an integer in 1..100");
  if (!(annualRatePercent >= -99 && annualRatePercent <= 100)) throw new RangeError("annualRatePercent must be in -99..100");

  const n = years * 12;
  const i = annualRatePercent / 100 / 12;
  const fv = i === 0 ? monthlyAmount * n : monthlyAmount * ((Math.pow(1 + i, n) - 1) / i);
  return {
    value: roundCents(fv),
    formula: i === 0 ? "FV = R × n" : "FV = R × ((1 + i)^n − 1) / i",
    inputs: { R: monthlyAmount, i, n, annualRatePercent, years },
    assumptions: [
      "Versamento costante a fine mese",
      "Capitalizzazione mensile al tasso annuo nominale / 12",
      "Tasso costante per tutta la durata",
    ],
    limits: ["Esclusi costi, imposte e inflazione", "Calcolo illustrativo: non è un rendimento atteso né garantito"],
  };
}

export * from "./assumptions.ts";
export * from "./scenarios.ts";
export * from "./pac.ts";
export * from "./planner.ts";
export * from "./buckets.ts";
export * from "./academy.ts";
export * from "./advisory.ts";
export * from "./opportunities.ts";
export * from "./portfolio.ts";
export * from "./pension.ts";
export * from "./simulators.ts";
export * from "./examples.ts";
export * from "./fundreturns.ts";
export * from "./markets.ts";
