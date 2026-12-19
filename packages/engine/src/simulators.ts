import type { Explained } from "./index.ts";
import { roundCents } from "./money.ts";

/** Quick simulators for advisors (PAC, lump sum, withdrawals, pension deduction). Deterministic, illustrative. */
const LIMITS = ["Calcolo illustrativo con rendimento costante: non è un rendimento atteso né garantito", "I rendimenti reali oscillano e possono essere negativi"];
const TAX_GAIN = 26;

function check(name: string, v: number, min: number, max: number) {
  if (!Number.isFinite(v) || v < min || v > max) throw new RangeError(`${name} fuori intervallo (${min}..${max})`);
}

export interface GrowthRow { year: number; paid: number; value: number }
export interface GrowthResult { paid: number; gross: number; gain: number; tax: number; net: number; rows: GrowthRow[] }

export interface PacInput { monthly: number; years: number; ratePct: number; initial?: number; entryFeePct?: number; annualCostPct?: number }

/** PAC: initial amount + monthly instalments; entry fee taken from each payment; yearly costs reduce the rate. */
export function simulatePacPlan(x: PacInput): Explained<GrowthResult> {
  const initial = x.initial ?? 0, fee = x.entryFeePct ?? 0, cost = x.annualCostPct ?? 0;
  check("rata", x.monthly, 1, 1_000_000); check("anni", x.years, 1, 60); check("rendimento", x.ratePct, -20, 30);
  check("versamento iniziale", initial, 0, 100_000_000); check("commissione d'ingresso", fee, 0, 10); check("costi annui", cost, 0, 10);
  const i = (x.ratePct - cost) / 100 / 12;
  let value = initial * (1 - fee / 100), paid = initial;
  const rows: GrowthRow[] = [];
  for (let m = 1; m <= Math.round(x.years) * 12; m++) {
    value = value * (1 + i) + x.monthly * (1 - fee / 100);
    paid += x.monthly;
    if (m % 12 === 0) rows.push({ year: m / 12, paid: roundCents(paid), value: roundCents(value) });
  }
  return explain(paid, value, rows, {
    formula: "V(m) = V(m−1) × (1 + i) + R × (1 − c); i = (rendimento − costi annui) / 12",
    inputs: { rata: x.monthly, anni: x.years, rendimento: x.ratePct, iniziale: initial, ingresso: fee, costi: cost },
    assumptions: ["Rata versata a fine mese", "Capitalizzazione mensile", "Commissione d'ingresso detratta da ogni versamento", "Costi annui sottratti al rendimento"],
  });
}

export interface LumpInput { capital: number; years: number; ratePct: number; entryFeePct?: number; annualCostPct?: number }

export function simulateLumpSum(x: LumpInput): Explained<GrowthResult> {
  const fee = x.entryFeePct ?? 0, cost = x.annualCostPct ?? 0;
  check("capitale", x.capital, 1, 1_000_000_000); check("anni", x.years, 1, 60); check("rendimento", x.ratePct, -20, 30);
  check("commissione d'ingresso", fee, 0, 10); check("costi annui", cost, 0, 10);
  let value = x.capital * (1 - fee / 100);
  const rows: GrowthRow[] = [];
  for (let y = 1; y <= Math.round(x.years); y++) { value *= 1 + (x.ratePct - cost) / 100; rows.push({ year: y, paid: x.capital, value: roundCents(value) }); }
  return explain(x.capital, value, rows, {
    formula: "V = C × (1 − c) × (1 + r − costi)^anni",
    inputs: { capitale: x.capital, anni: x.years, rendimento: x.ratePct, ingresso: fee, costi: cost },
    assumptions: ["Capitalizzazione annua", "Commissione d'ingresso detratta all'inizio", "Costi annui sottratti al rendimento"],
  });
}

function explain(paid: number, value: number, rows: GrowthRow[], e: { formula: string; inputs: Record<string, number>; assumptions: string[] }): Explained<GrowthResult> {
  const gain = Math.max(0, value - paid);
  const tax = gain * TAX_GAIN / 100;
  return {
    value: { paid: roundCents(paid), gross: roundCents(value), gain: roundCents(value - paid), tax: roundCents(tax), net: roundCents(value - tax), rows },
    formula: e.formula, inputs: e.inputs,
    assumptions: [...e.assumptions, `Imposta del ${TAX_GAIN}% sul guadagno al disinvestimento (aliquota ridotta dei titoli di Stato non considerata)`],
    limits: [...LIMITS, "Esclusa l'inflazione e l'imposta di bollo"],
  };
}

export interface WithdrawalInput { capital: number; yearlyWithdrawal: number; ratePct: number }
export interface WithdrawalResult { years: number | null; rows: { year: number; withdrawn: number; left: number }[] }

/** How long a capital lasts paying a fixed yearly amount (withdrawal at the start of each year). */
export function simulateWithdrawals(x: WithdrawalInput): Explained<WithdrawalResult> {
  check("capitale", x.capital, 1, 1_000_000_000); check("prelievo annuo", x.yearlyWithdrawal, 1, 1_000_000_000); check("rendimento", x.ratePct, -20, 30);
  let left = x.capital, total = 0;
  const rows: WithdrawalResult["rows"] = [];
  for (let y = 1; y <= 60; y++) {
    const w = Math.min(left, x.yearlyWithdrawal);
    left = (left - w) * (1 + x.ratePct / 100); total += w;
    rows.push({ year: y, withdrawn: roundCents(total), left: roundCents(left) });
    if (left <= 0.005) return done(y);
  }
  return done(null);
  function done(years: number | null): Explained<WithdrawalResult> {
    return {
      value: { years, rows },
      formula: "K(a) = (K(a−1) − P) × (1 + r)",
      inputs: { capitale: x.capital, prelievo: x.yearlyWithdrawal, rendimento: x.ratePct },
      assumptions: ["Prelievo all'inizio di ogni anno", "Rendimento costante sul capitale residuo", "Orizzonte massimo 60 anni"],
      limits: [...LIMITS, "Imposte sui guadagni e inflazione escluse"],
    };
  }
}

export const PENSION_DEDUCTION_LIMIT_2026 = 5300;

/** Tax saved by deducting pension contributions (limit 5.300 € from 2026), at the client's marginal IRPEF rate. */
export function pensionDeduction(x: { yearlyContribution: number; marginalRatePct: number }): Explained<{ deductible: number; saving: number; netCost: number }> {
  check("versamento annuo", x.yearlyContribution, 0, 1_000_000); check("aliquota marginale", x.marginalRatePct, 0, 50);
  const deductible = Math.min(x.yearlyContribution, PENSION_DEDUCTION_LIMIT_2026);
  const saving = deductible * x.marginalRatePct / 100;
  return {
    value: { deductible: roundCents(deductible), saving: roundCents(saving), netCost: roundCents(x.yearlyContribution - saving) },
    formula: "Risparmio = min(versamento, 5.300 €) × aliquota marginale IRPEF",
    inputs: { versamento: x.yearlyContribution, aliquota: x.marginalRatePct },
    assumptions: ["Limite di deducibilità 2026: 5.300 € l'anno (comprende i contributi del datore di lavoro, escluso il TFR)", "Il cliente ha IRPEF sufficiente da cui dedurre"],
    limits: ["Non vale per chi non paga IRPEF (es. molti forfettari)", "In pensione la prestazione è tassata dal 15% fino al 9%"],
  };
}

/**
 * Three illustrative yearly rates around a mean, from the yearly swing (standard deviation) of the asset class:
 * over N years the average yearly return swings by about sd/√N; prudent and favourable sit 1,28 of those swings away,
 * so about 1 case in 10 does worse than the prudent one and 1 in 10 better than the favourable one. A monthly plan stays
 * invested on average half the time, so it uses N/2. Method of BG PRODOTTI's simulator.
 */
export function scenarioBand(x: { meanPct: number; sdPct: number; years: number; gradual: boolean }): Explained<{ prudentPct: number; meanPct: number; favourablePct: number }> {
  check("rendimento medio", x.meanPct, -20, 30); check("oscillazione", x.sdPct, 0, 60); check("anni", x.years, 1, 60);
  const n = Math.max(1, x.gradual ? x.years / 2 : x.years), d = 1.28 * x.sdPct / Math.sqrt(n);
  const r2 = (v: number) => Math.round(v * 100) / 100;
  return {
    value: { prudentPct: r2(x.meanPct - d), meanPct: r2(x.meanPct), favourablePct: r2(x.meanPct + d) },
    formula: "prudente / favorevole = media ∓ 1,28 × oscillazione ÷ √N (N = anni; metà degli anni per un PAC)",
    inputs: { media: x.meanPct, oscillazione: x.sdPct, anni: x.years, graduale: x.gradual ? 1 : 0 },
    assumptions: ["Rendimenti annui indipendenti con media e oscillazione costanti", "1 caso su 10 va peggio del prudente, 1 su 10 meglio del favorevole"],
    limits: [...LIMITS, "Le oscillazioni passate non garantiscono quelle future"],
  };
}
