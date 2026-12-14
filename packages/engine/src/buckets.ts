import type { Explained } from "./index.ts";

/** A minimum threshold for a bucket: below it, the amount moves to another bucket for the stated reason. */
export interface BucketRule {
  bucket: string;
  minimum: number;
  moveTo: string;
  reason: string;
}

export interface BucketAllocation {
  bucket: string;
  amount: number;
}

/**
 * Splits an amount across "cassetti" by weight and applies minimum thresholds in order
 * (legacy `etaProposta` arithmetic, WITHOUT product selection: choosing products is the advisor's job).
 * Thresholds are inputs: they come from product documents, never from this code.
 */
export function allocateBuckets(
  amount: number,
  weights: Readonly<Record<string, number>>,
  rules: readonly BucketRule[],
  roundTo = 1,
): Explained<{ allocations: BucketAllocation[]; notes: string[] }> {
  if (!(amount > 0)) throw new RangeError("amount must be > 0");
  if (!(roundTo > 0)) throw new RangeError("roundTo must be > 0");
  const keys = Object.keys(weights).filter((k) => weights[k]! > 0);
  if (keys.length === 0) throw new RangeError("at least one positive weight is required");
  if (Object.values(weights).some((w) => w < 0)) throw new RangeError("weights must be ≥ 0");
  const sum = keys.reduce((s, k) => s + weights[k]!, 0);
  const q = new Map(keys.map((k) => [k, (amount * weights[k]!) / sum]));
  const notes: string[] = [];
  for (const r of rules) {
    const cur = q.get(r.bucket);
    if (cur && cur > 0 && cur < r.minimum) {
      q.set(r.moveTo, (q.get(r.moveTo) ?? 0) + cur);
      q.set(r.bucket, 0);
      notes.push(r.reason);
    }
  }
  // round each bucket, then give the rounding difference to the largest bucket so the total is preserved
  const target = Math.round(amount / roundTo) * roundTo;
  const allocations = [...q.entries()].filter(([, v]) => v > 0).map(([bucket, v]) => ({ bucket, amount: Math.round(v / roundTo) * roundTo }));
  const diff = target - allocations.reduce((s, a) => s + a.amount, 0);
  if (diff !== 0 && allocations.length) {
    const largest = allocations.reduce((m, a) => (a.amount > m.amount ? a : m));
    largest.amount += diff;
  }
  return {
    value: { allocations, notes },
    formula: "quota = importo × peso / Σ pesi; sotto la soglia minima la quota passa al cassetto indicato",
    inputs: { amount, roundTo, ...Object.fromEntries(keys.map((k) => [`peso ${k}`, weights[k]!])) },
    assumptions: ["Pesi e soglie forniti dall'utente o dai documenti di prodotto"],
    limits: ["Ripartizione aritmetica: non è una raccomandazione né una valutazione di adeguatezza"],
  };
}
