/**
 * Assumption registry: every parameter that is not a user input (tax rates, stamp duty, deduction limits,
 * scenario returns) lives here with its source and review status. The engine never hard-codes them.
 */
export type AssumptionStatus = "verified" | "to_verify" | "user_defined";

export interface Assumption {
  key: string;
  label: string;
  value: number;
  unit: "percent" | "eur" | "years" | "ratio";
  source: string;
  status: AssumptionStatus;
  note?: string;
}

export interface AssumptionSet {
  id: string;
  version: string;
  effectiveFrom: string; // ISO date
  items: readonly Assumption[];
}

export class MissingAssumptionError extends Error {
  readonly key: string;
  constructor(key: string) {
    super(`Assumption "${key}" is missing from the assumption set`);
    this.name = "MissingAssumptionError";
    this.key = key;
  }
}

/** Reads assumptions and records which ones a calculation used, to show them next to the result. */
export class AssumptionReader {
  readonly used = new Map<string, Assumption>();
  private readonly set: AssumptionSet;
  constructor(set: AssumptionSet) {
    this.set = set;
  }
  get(key: string): number {
    const a = this.set.items.find((x) => x.key === key);
    if (!a) throw new MissingAssumptionError(key);
    this.used.set(key, a);
    return a.value;
  }
  /** Human-readable lines; unverified values are flagged. */
  describe(): string[] {
    return [...this.used.values()].map(
      (a) =>
        `${a.label}: ${a.value}${a.unit === "percent" ? "%" : a.unit === "eur" ? " €" : ""} · fonte: ${a.source}` +
        (a.status === "to_verify" ? " · DA VERIFICARE" : a.status === "user_defined" ? " · impostato dall'utente" : ""),
    );
  }
  get hasUnverified(): boolean {
    return [...this.used.values()].some((a) => a.status === "to_verify");
  }
}

/**
 * Italian tax parameters used by the projections. Values come from the previous app and from the norms cited;
 * they stay "to_verify" until a qualified person confirms them in the registry (CLAUDE.md: never invent data).
 */
export const IT_TAX_2026: AssumptionSet = {
  id: "it-tax",
  version: "2026.1-draft",
  effectiveFrom: "2026-01-01",
  items: [
    { key: "tax.capital_gain", label: "Imposta sui redditi di natura finanziaria", value: 26, unit: "percent", source: "D.L. 66/2014, art. 3", status: "to_verify" },
    { key: "tax.gov_bonds", label: "Imposta su titoli di Stato e assimilati", value: 12.5, unit: "percent", source: "D.P.R. 601/1973; D.L. 138/2011", status: "to_verify" },
    { key: "tax.stamp_duty", label: "Imposta di bollo annua su prodotti finanziari", value: 0.2, unit: "percent", source: "D.P.R. 642/1972, tariffa art. 13 c. 2-ter", status: "to_verify" },
    { key: "pension.return_tax", label: "Imposta annua sui rendimenti dei fondi pensione", value: 20, unit: "percent", source: "D.Lgs. 252/2005, art. 17", status: "to_verify" },
    { key: "pension.benefit_tax_max", label: "Ritenuta sulla prestazione (massima)", value: 15, unit: "percent", source: "D.Lgs. 252/2005, art. 11 c. 6", status: "to_verify" },
    { key: "pension.benefit_tax_min", label: "Ritenuta sulla prestazione (minima)", value: 9, unit: "percent", source: "D.Lgs. 252/2005, art. 11 c. 6", status: "to_verify" },
    { key: "pension.benefit_tax_step", label: "Riduzione annua della ritenuta oltre il 15° anno", value: 0.3, unit: "percent", source: "D.Lgs. 252/2005, art. 11 c. 6", status: "to_verify" },
    { key: "pension.deduction_limit", label: "Limite annuo di deducibilità dei contributi", value: 5300, unit: "eur", source: "valore usato da BG PRODOTTI; il limite storico era 5.164,57 €", status: "to_verify", note: "Verificare la norma in vigore prima dell'uso con clienti." },
  ],
};

export function withOverrides(set: AssumptionSet, overrides: Record<string, number>): AssumptionSet {
  for (const k of Object.keys(overrides)) if (!set.items.some((a) => a.key === k)) throw new MissingAssumptionError(k);
  return {
    ...set,
    version: `${set.version}+override`,
    items: set.items.map((a) => (a.key in overrides ? { ...a, value: overrides[a.key]!, status: "user_defined" as const } : a)),
  };
}
