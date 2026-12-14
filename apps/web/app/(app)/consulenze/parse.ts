import { GOALS, validateAdvisoryInput, type AdvisoryInput } from "@finance-desk/engine";

export interface DraftInputs { advisory: AdvisoryInput; manual: { ongoing: number; entry: number } | null }

const num = (v: FormDataEntryValue | null) => {
  const s = String(v ?? "").trim().replace(/\./g, "").replace(",", ".");
  return s === "" ? NaN : Number(s);
};
const pctNum = (v: FormDataEntryValue | null) => {
  const s = String(v ?? "").trim().replace(",", ".");
  return s === "" ? NaN : Number(s);
};
export const SCENARIO_NAMES = ["Prudente", "Base", "Favorevole"] as const;

/** Reads and validates the form. Throws RangeError with an Italian message. Percent inputs are typed as 60 = 60%. */
export function parseDraft(f: FormData): DraftInputs {
  const goal = String(f.get("goal") ?? "") as AdvisoryInput["goal"];
  if (!(GOALS as readonly string[]).includes(goal)) throw new RangeError("Scegli un obiettivo.");
  const eq = pctNum(f.get("equity")), bo = pctNum(f.get("bonds")), gu = pctNum(f.get("guaranteed"));
  if ([eq, bo, gu].some((x) => !(x >= 0 && x <= 100)) || Math.abs(eq + bo + gu - 100) > 0.01) throw new RangeError("La ripartizione deve sommare 100%.");
  const scenarios = SCENARIO_NAMES.map((name, i) => ({ name, equity: pctNum(f.get(`s${i}e`)), bonds: pctNum(f.get(`s${i}b`)), guaranteed: pctNum(f.get(`s${i}g`)) }))
    .filter((s) => [s.equity, s.bonds, s.guaranteed].some((x) => !Number.isNaN(x)))
    .map((s) => ({ ...s, equity: s.equity || 0, bonds: s.bonds || 0, guaranteed: s.guaranteed || 0 }));
  const note = String(f.get("goalNote") ?? "").trim().slice(0, 200);
  const advisory: AdvisoryInput = {
    goal, goalNote: note || undefined, horizonYears: num(f.get("horizon")), mode: f.get("mode") === "lump" ? "lump" : "monthly",
    amount: num(f.get("amount")), mix: { equity: eq / 100, bonds: bo / 100, guaranteed: gu / 100 }, scenarios,
    wrapper: f.get("wrapper") === "pension" ? "pension" : "taxable",
  };
  validateAdvisoryInput(advisory);
  const mo = pctNum(f.get("manualOngoing")), me = pctNum(f.get("manualEntry"));
  let manual: DraftInputs["manual"] = null;
  if (!Number.isNaN(mo)) {
    if (!(mo >= 0 && mo < 20) || !(Number.isNaN(me) || (me >= 0 && me < 20))) throw new RangeError("Costi manuali tra 0 e 20%.");
    manual = { ongoing: mo, entry: Number.isNaN(me) ? 0 : me };
  }
  return { advisory, manual };
}
