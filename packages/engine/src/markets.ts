import type { Explained } from "./index.ts";

/** Spread between two yields in basis points (1 point = 0,01%). */
export function spreadBps(yieldPct: number, benchmarkPct: number): Explained<number> {
  return {
    value: Math.round((yieldPct - benchmarkPct) * 100),
    formula: "spread = (rendimento − rendimento di riferimento) × 100",
    inputs: { rendimento: yieldPct, riferimento: benchmarkPct },
    assumptions: ["rendimenti della stessa scadenza e dello stesso periodo"],
    limits: ["media mensile pubblicata dalla BCE, non il valore di oggi"],
  };
}

/** Gross yearly interest on an amount at a yearly rate, in euro rounded to the cent. */
export function yearlyInterest(amount: number, ratePct: number): Explained<number> {
  if (!(amount > 0)) throw new RangeError("importo non valido");
  return {
    value: Math.round(amount * ratePct) / 100,
    formula: "interesse annuo lordo = importo × tasso ÷ 100",
    inputs: { importo: amount, tasso: ratePct },
    assumptions: ["tasso costante per un anno", "prima delle tasse e dei costi"],
    limits: ["esempio di ordine di grandezza"],
  };
}
