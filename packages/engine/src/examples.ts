import type { Explained } from "./index.ts";

/**
 * What the yearly costs of a product weigh on an example amount: cost per year and over the years, on a constant
 * capital (no returns), so that a client can picture the order of magnitude. A KID range gives the two ends.
 */
export function costExample(amount: number, annualCostPct: number | [number, number], years: number): Explained<{ low: { perYear: number; total: number }; high: { perYear: number; total: number } }> {
  if (!(amount > 0) || !(years > 0)) throw new RangeError("importo e anni devono essere positivi");
  const [lo, hi] = Array.isArray(annualCostPct) ? annualCostPct : [annualCostPct, annualCostPct];
  if (lo < 0 || hi < lo || hi > 100) throw new RangeError("percentuale di costo non valida");
  const at = (pct: number) => {
    const perYear = Math.round(amount * pct) / 100;
    return { perYear, total: Math.round(perYear * years * 100) / 100 };
  };
  return {
    value: { low: at(lo), high: at(hi) },
    formula: "costo annuo = importo × costi annui %; costo totale = costo annuo × anni",
    inputs: { importo: amount, costiAnnuiMin: lo, costiAnnuiMax: hi, anni: years },
    assumptions: ["capitale costante: non si contano rendimenti né perdite", "costi annui come indicati nel KID"],
    limits: ["esempio di ordine di grandezza, non un preventivo: i costi effettivi dipendono dall'andamento e dalle opzioni scelte"],
  };
}

/** "1,88 – 7,15" or 1.04 → [low, high]; null when the KID value is not a percentage. */
export function parseCostRange(v: unknown): [number, number] | null {
  if (typeof v === "number" && Number.isFinite(v)) return [v, v];
  if (typeof v !== "string") return null;
  const m = /^\s*([\d.,]+)\s*[–-]\s*([\d.,]+)\s*$/.exec(v);
  if (!m) return null;
  const n = (s: string) => Number(s.replace(/\./g, "").replace(",", "."));
  const a = n(m[1]!), b = n(m[2]!);
  return Number.isFinite(a) && Number.isFinite(b) && a <= b ? [a, b] : null;
}
