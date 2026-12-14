import { parseDecimal as num, type PensionInput } from "@finance-desk/engine";

const n = (form: FormData, k: string) => num(String(form.get(k) ?? ""));
export const SCENARIO_DEFAULT_NAMES = ["Prudente", "Base", "Favorevole"];

/** Reads the form. Empty scenario rows are skipped; no default return is ever invented. */
export function parsePension(form: FormData): { input: PensionInput; notes: string | null } {
  const scenarios = SCENARIO_DEFAULT_NAMES.map((d, i) => ({ name: String(form.get(`sn${i}`) ?? d).trim().slice(0, 40) || d, raw: String(form.get(`sr${i}`) ?? "").trim() }))
    .filter((s) => s.raw !== "").map((s) => ({ name: s.name, returnPct: num(s.raw) }));
  return {
    input: {
      currentAge: n(form, "currentAge"), retirementAge: n(form, "retirementAge"), netMonthlyIncome: n(form, "income"),
      targetReplacementPct: n(form, "targetPct"), publicPensionMonthly: n(form, "publicPension"),
      publicPensionSource: String(form.get("publicSource") ?? "").trim().slice(0, 200),
      existingCapital: String(form.get("existing") ?? "").trim() ? n(form, "existing") : 0,
      monthlyContribution: String(form.get("contribution") ?? "").trim() ? n(form, "contribution") : 0,
      payoutYears: n(form, "payoutYears"), inflationPct: n(form, "inflation"), payoutReturnPct: n(form, "payoutReturn"), scenarios,
    },
    notes: String(form.get("notes") ?? "").trim().slice(0, 2000) || null,
  };
}
