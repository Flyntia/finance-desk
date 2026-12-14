import type { Explained } from "./index.ts";

/** Compound average annual return (%) of a sequence of annual returns (%). */
export function geometricMeanPercent(returns: readonly number[]): number {
  if (returns.length === 0) throw new RangeError("returns must not be empty");
  const growth = returns.reduce((p, r) => {
    if (!(r > -100)) throw new RangeError("an annual return must be greater than -100%");
    return p * (1 + r / 100);
  }, 1);
  return (Math.pow(growth, 1 / returns.length) - 1) * 100;
}

export interface Scenario {
  name: "peggiore" | "medio" | "migliore";
  label: string;
  annualReturnPercent: number;
  fromYear: number;
  toYear: number;
}

/**
 * Three scenarios from a historical series (ported from BG PRODOTTI `pacScen`):
 * worst and best rolling window (5 years if at least 10 years of data, else 3) and the full-period average.
 * The returns must come from a cited source (e.g. a KID/fund factsheet); they are not forecasts.
 */
export function scenariosFromHistory(annualReturns: readonly number[], firstYear: number, source: string): Explained<Scenario[]> {
  if (annualReturns.length < 3) throw new RangeError("at least 3 years of history are required");
  if (!source.trim()) throw new RangeError("a source for the historical returns is required");
  const w = annualReturns.length >= 10 ? 5 : 3;
  const windows: { y: number; r: number }[] = [];
  for (let i = 0; i + w <= annualReturns.length; i++) windows.push({ y: firstYear + i, r: geometricMeanPercent(annualReturns.slice(i, i + w)) });
  // first occurrence wins on ties (same as the legacy reduce)
  const lo = windows.reduce((m, x) => (x.r < m.r ? x : m));
  const hi = windows.reduce((m, x) => (x.r > m.r ? x : m));
  const lastYear = firstYear + annualReturns.length - 1;
  return {
    value: [
      { name: "peggiore", label: `Peggiori ${w} anni (${lo.y}-${lo.y + w - 1})`, annualReturnPercent: lo.r, fromYear: lo.y, toYear: lo.y + w - 1 },
      { name: "medio", label: `Media ${firstYear}-${lastYear}`, annualReturnPercent: geometricMeanPercent(annualReturns), fromYear: firstYear, toYear: lastYear },
      { name: "migliore", label: `Migliori ${w} anni (${hi.y}-${hi.y + w - 1})`, annualReturnPercent: hi.r, fromYear: hi.y, toYear: hi.y + w - 1 },
    ],
    formula: "media composta = (∏(1 + rₖ))^(1/n) − 1, su finestre mobili di " + w + " anni",
    inputs: { years: annualReturns.length, firstYear, window: w, source },
    assumptions: ["I rendimenti passati sono usati solo per costruire scenari illustrativi"],
    limits: ["I rendimenti passati non sono indicativi di quelli futuri", "Scenari non probabilistici: non indicano la probabilità di accadere"],
  };
}
