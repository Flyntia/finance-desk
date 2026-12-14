import type { Explained } from "./index.ts";
import { roundCents } from "./money.ts";

/**
 * Pension gap in TODAY'S money (real terms). Every figure is declared by the advisor: Finance Desk does not compute
 * the public pension (it comes from the official simulation, with its source) and uses no life tables.
 */
export interface PensionInput {
  currentAge: number;
  retirementAge: number;
  /** Current net monthly income, today's euros. */
  netMonthlyIncome: number;
  /** Desired income in retirement as % of current income. */
  targetReplacementPct: number;
  /** Expected net monthly public pension, today's euros, with the source it comes from. */
  publicPensionMonthly: number;
  publicPensionSource: string;
  /** Supplementary capital already accumulated (e.g. pension fund), today's euros. */
  existingCapital: number;
  /** Monthly contribution already in place until retirement. */
  monthlyContribution: number;
  /** Years over which the capital is paid out (declared, not a life expectancy). */
  payoutYears: number;
  /** Annual inflation %, applied to convert nominal returns into real ones. */
  inflationPct: number;
  /** Annual nominal return % during the payout phase. */
  payoutReturnPct: number;
  /** Accumulation scenarios: annual nominal return % net of product costs. */
  scenarios: { name: string; returnPct: number }[];
}

export interface PensionScenarioResult {
  name: string;
  returnPct: number;
  realReturnPct: number;
  projectedCapital: number;
  shortfall: number;
  extraMonthlySaving: number;
}

export interface PensionResult {
  years: number;
  targetMonthly: number;
  gapMonthly: number;
  capitalNeeded: number;
  scenarios: PensionScenarioResult[];
}

const real = (nominalPct: number, inflPct: number) => (1 + nominalPct / 100) / (1 + inflPct / 100) - 1;
/** Present value of `months` payments of 1, monthly rate i (payments at the start of each month). */
const annuityDue = (i: number, months: number) => (i === 0 ? months : ((1 - (1 + i) ** -months) / i) * (1 + i));
/** Future value of `months` payments of 1, monthly rate i (payments at the end of each month). */
const fvAnnuity = (i: number, months: number) => (i === 0 ? months : ((1 + i) ** months - 1) / i);
const monthly = (annual: number) => (1 + annual) ** (1 / 12) - 1;

export function validatePension(x: PensionInput): string[] {
  const e: string[] = [];
  const num = (v: number, lo: number, hi: number, label: string) => { if (!(Number.isFinite(v) && v >= lo && v <= hi)) e.push(`${label}: valore tra ${lo} e ${hi}`); };
  num(x.currentAge, 18, 80, "Età attuale");
  num(x.retirementAge, 50, 80, "Età di pensionamento");
  if (x.retirementAge <= x.currentAge) e.push("L'età di pensionamento deve essere maggiore di quella attuale");
  num(x.netMonthlyIncome, 0, 1e6, "Reddito netto mensile");
  num(x.targetReplacementPct, 0, 150, "Reddito desiderato (%)");
  num(x.publicPensionMonthly, 0, 1e6, "Pensione pubblica attesa");
  num(x.existingCapital, 0, 1e9, "Capitale integrativo");
  num(x.monthlyContribution, 0, 1e6, "Versamento mensile");
  num(x.payoutYears, 1, 40, "Anni di erogazione");
  num(x.inflationPct, -2, 15, "Inflazione");
  num(x.payoutReturnPct, -5, 15, "Rendimento in erogazione");
  if (x.scenarios.length < 1 || x.scenarios.length > 3) e.push("Da 1 a 3 scenari");
  for (const s of x.scenarios) { num(s.returnPct, -10, 20, `Rendimento «${s.name}»`); if (!s.name.trim()) e.push("Ogni scenario ha un nome"); }
  if (x.publicPensionSource.trim().length < 3) e.push("Indica la fonte della pensione pubblica attesa (es. simulazione INPS del …)");
  return e;
}

export function pensionGap(x: PensionInput): Explained<PensionResult> {
  const errors = validatePension(x);
  if (errors.length) throw new RangeError(errors.join("; "));
  const years = x.retirementAge - x.currentAge;
  const n = years * 12;
  const targetMonthly = roundCents((x.netMonthlyIncome * x.targetReplacementPct) / 100);
  const gapMonthly = roundCents(Math.max(0, targetMonthly - x.publicPensionMonthly));
  const ip = monthly(real(x.payoutReturnPct, x.inflationPct));
  const capitalNeeded = roundCents(gapMonthly * annuityDue(ip, x.payoutYears * 12));
  const scenarios = x.scenarios.map((s) => {
    const rr = real(s.returnPct, x.inflationPct);
    const im = monthly(rr);
    const projectedCapital = roundCents(x.existingCapital * (1 + im) ** n + x.monthlyContribution * fvAnnuity(im, n));
    const shortfall = roundCents(Math.max(0, capitalNeeded - projectedCapital));
    return { name: s.name, returnPct: s.returnPct, realReturnPct: Math.round(rr * 10000) / 100, projectedCapital, shortfall,
      extraMonthlySaving: roundCents(shortfall / fvAnnuity(im, n)) };
  });
  return {
    value: { years, targetMonthly, gapMonthly, capitalNeeded, scenarios },
    formula: "rendimento reale = (1+r)/(1+inflazione)-1, mensilizzato; reddito obiettivo = reddito × %; divario = max(0, obiettivo - pensione pubblica); capitale necessario = divario × rendita anticipata di (anni erogazione × 12) rate al rendimento reale di erogazione; capitale stimato = capitale attuale × (1+i)^n + versamento × ((1+i)^n - 1)/i; versamento aggiuntivo = scopertura / ((1+i)^n - 1)/i",
    inputs: { ...x, scenarios: x.scenarios.map((s) => `${s.name}: ${s.returnPct}%`).join(", ") },
    assumptions: [
      "Tutti gli importi sono in euro di oggi (potere d'acquisto attuale).",
      `Pensione pubblica attesa indicata dal consulente: ${x.publicPensionSource.trim()}.`,
      `Inflazione costante ${x.inflationPct}% annuo; rendimenti costanti, al netto dei costi dei prodotti, come indicati per ciascuno scenario.`,
      `Capitale erogato in ${x.payoutYears} anni con rendimento nominale ${x.payoutReturnPct}% annuo: è un'ipotesi, non una speranza di vita.`,
      "Versamenti mensili costanti in termini reali fino al pensionamento.",
    ],
    limits: [
      "Imposte su contributi e prestazioni, deducibilità e regole dei fondi pensione non sono modellate.",
      "Non considera reversibilità, TFR, carriera futura, periodi senza contribuzione né variazioni normative.",
      "Stima ipotetica a scopo di discussione: non è una previsione né una raccomandazione, e non valuta l'adeguatezza di alcun prodotto.",
    ],
  };
}
