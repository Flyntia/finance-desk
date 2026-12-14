import type { Explained } from "./index.ts";
import { roundCents } from "./money.ts";
import { AssumptionReader, type AssumptionSet } from "./assumptions.ts";

/** Payments per year: monthly, bimonthly, quarterly, four-monthly, half-yearly, yearly. */
export type PaymentsPerYear = 12 | 6 | 4 | 3 | 2 | 1;

/**
 * How the entry commission (a % of the total planned payments) is charged. Generic models ported from
 * BG PRODOTTI; which model a product uses is a product fact that must come from its documents.
 */
export type CommissionModel =
  | "linear" // each payment pays its own share
  | "none"
  | "front_third_cap_third" // 1/3 of the total with the first payment, max 1/3 of the first payment
  | "front_third_cap_first" // 1/3 of the total with the first payment, max the whole first payment
  | "front_half_cap_first" // 1/2 of the total with the first payment, max the whole first payment
  | "front_half_cap_30pct" // 1/2 of the total with the first payment, max 30% of the first payment
  | "front_30pct_cap_30pct"; // 30% of the total with the first payment, max 30% of the first payment

export type InitialPayment =
  | { kind: "none" }
  /** Some instalments paid in advance at the start: they count toward the planned number of instalments. */
  | { kind: "advance"; instalments: number }
  /** A lump sum at the start, in addition to the planned instalments (which then start one period later). */
  | { kind: "lump"; amount: number };

export interface PacPlanInput {
  instalment: number;
  paymentsPerYear: PaymentsPerYear;
  years: number;
  initial: InitialPayment;
  commission: { percentOfTotal: number; model: CommissionModel; discountPercent?: number };
  /** Percentage charged on every payment, on top of the entry commission. */
  perPaymentPercent?: number;
  /** Fixed fee charged on every payment (e.g. diritti fissi), in euro. */
  fixedFeePerPayment?: number;
  /** Extra fixed fee on the first payment only, in euro. */
  initialFixedFee?: number;
}

export interface Payment {
  month: number;
  amount: number;
  isInitial: boolean;
  commission: number;
  fixedFee: number;
  invested: number;
}

export interface PacSchedule {
  payments: Payment[];
  plannedInstalments: number;
  totalPaid: number;
  totalCommission: number;
  firstPaymentCommission: number;
  totalFixedFees: number;
  warnings: string[];
}

function assertNonNeg(name: string, v: number | undefined) {
  if (v !== undefined && !(v >= 0 && Number.isFinite(v))) throw new RangeError(`${name} must be a finite number ≥ 0`);
}

/** Builds the payment calendar with commissions and fixed fees (legacy `pacBuild`, product rules removed). */
export function buildPacSchedule(p: PacPlanInput): PacSchedule {
  if (!(p.instalment > 0)) throw new RangeError("instalment must be > 0");
  if (![12, 6, 4, 3, 2, 1].includes(p.paymentsPerYear)) throw new RangeError("paymentsPerYear must be 12, 6, 4, 3, 2 or 1");
  if (!Number.isInteger(p.years) || p.years < 1 || p.years > 60) throw new RangeError("years must be an integer in 1..60");
  if (!(p.commission.percentOfTotal >= 0 && p.commission.percentOfTotal <= 20)) throw new RangeError("commission percent must be in 0..20");
  const discount = p.commission.discountPercent ?? 0;
  if (!(discount >= 0 && discount <= 100)) throw new RangeError("discountPercent must be in 0..100");
  assertNonNeg("perPaymentPercent", p.perPaymentPercent);
  assertNonNeg("fixedFeePerPayment", p.fixedFeePerPayment);
  assertNonNeg("initialFixedFee", p.initialFixedFee);

  const R = p.instalment;
  const N = p.years * p.paymentsPerYear;
  const dt = 12 / p.paymentsPerYear;
  const raw: { month: number; amount: number; isInitial: boolean }[] = [];

  if (p.initial.kind === "advance") {
    const k = p.initial.instalments;
    if (!Number.isInteger(k) || k < 1 || k >= N) throw new RangeError("advance instalments must be an integer in 1..N-1");
    raw.push({ month: 0, amount: k * R, isInitial: true });
    for (let i = k; i < N; i++) raw.push({ month: i * dt, amount: R, isInitial: false });
  } else if (p.initial.kind === "lump") {
    if (!(p.initial.amount > 0)) throw new RangeError("lump amount must be > 0");
    raw.push({ month: 0, amount: p.initial.amount, isInitial: true });
    for (let i = 1; i <= N; i++) raw.push({ month: i * dt, amount: R, isInitial: false });
  } else {
    for (let i = 0; i < N; i++) raw.push({ month: i * dt, amount: R, isInitial: false });
  }

  const pct = p.commission.percentOfTotal * (1 - discount / 100);
  const total = raw.reduce((s, x) => s + x.amount, 0);
  const C = (total * pct) / 100;
  const first = raw[0]!.amount;
  let commissions: number[];
  let c1 = 0;
  const m = p.commission.model;
  if (m === "linear") commissions = raw.map((x) => (x.amount * pct) / 100);
  else if (m === "none") commissions = raw.map(() => 0);
  else {
    c1 = {
      front_third_cap_third: Math.min(C / 3, first / 3),
      front_third_cap_first: Math.min(C / 3, first),
      front_half_cap_first: Math.min(C / 2, first),
      front_half_cap_30pct: Math.min(C / 2, first * 0.3),
      front_30pct_cap_30pct: Math.min(C * 0.3, first * 0.3),
    }[m];
    const rest = (C - c1) / Math.max(1, raw.length - 1);
    commissions = raw.map((_, i) => (i === 0 ? c1 : rest));
  }
  if (m === "linear") c1 = commissions[0]!;
  const per = p.perPaymentPercent ?? 0;
  const fee = p.fixedFeePerPayment ?? 0;
  const fee0 = p.initialFixedFee ?? 0;

  const warnings: string[] = [];
  const payments: Payment[] = raw.map((x, i) => {
    const commission = commissions[i]! + (x.amount * per) / 100;
    const fixedFee = fee + (i === 0 ? fee0 : 0);
    return { ...x, commission, fixedFee, invested: x.amount - commission - fixedFee };
  });
  if (payments.some((x) => x.invested < 0)) warnings.push("Su almeno un versamento costi e diritti superano l'importo versato.");
  if (pct > 0 && m !== "linear" && m !== "none" && raw.length > 1)
    warnings.push(`Commissione concentrata all'inizio: con il primo versamento si pagano ${roundCents(c1)} € su ${roundCents(C)} € totali. Chi interrompe presto ha già pagato più di chi ha un addebito lineare.`);

  return {
    payments,
    plannedInstalments: N,
    totalPaid: total,
    totalCommission: payments.reduce((s, x) => s + x.commission, 0),
    firstPaymentCommission: payments[0]!.commission,
    totalFixedFees: payments.reduce((s, x) => s + x.fixedFee, 0),
    warnings,
  };
}

export interface PacSimulationInput {
  /** Gross annual returns in percent, one per year; the last value is reused if the list is shorter than the plan. */
  annualReturnsPercent: readonly number[];
  /** Ongoing annual cost of the fund (TER), in percent; 0 when the returns are already net. */
  annualCostPercent: number;
  wrapper: "taxable" | "pension";
  /** Taxable only: which rate applies to the gain. */
  taxClass?: "standard" | "gov_bonds";
  /** Stamp duty on the year-end value; default true for taxable plans, false for pension plans. */
  stampDuty?: boolean;
  /** Fixed yearly fee charged at each year end, in euro. */
  annualFixedFee?: number;
  /** Pension only: marginal income tax rate in percent, for the deduction saving. */
  marginalIncomeTaxPercent?: number;
}

export interface PacResult {
  finalValue: number;
  totalPaid: number;
  gain: number;
  commissions: number;
  fixedFees: number;
  managementCosts: number;
  stampDuty: number;
  annualFees: number;
  tax: number;
  netValue: number;
  deductionSaving: number;
  netValuePlusSaving: number;
  /** Value at each year end (index 0 = start). */
  yearEndValues: number[];
  warnings: string[];
}

/** Month-by-month valuation of a schedule (legacy `pacRun`), with tax parameters from the assumption registry. */
export function simulatePac(plan: PacPlanInput, sim: PacSimulationInput, assumptions: AssumptionSet): Explained<PacResult> {
  const s = buildPacSchedule(plan);
  if (sim.annualReturnsPercent.length === 0) throw new RangeError("at least one annual return is required");
  if (sim.annualReturnsPercent.some((r) => !(r > -100 && r < 1000))) throw new RangeError("annual returns must be in (-100, 1000)");
  if (!(sim.annualCostPercent >= 0 && sim.annualCostPercent < 20)) throw new RangeError("annualCostPercent must be in 0..20");
  assertNonNeg("annualFixedFee", sim.annualFixedFee);
  const A = new AssumptionReader(assumptions);
  const pension = sim.wrapper === "pension";
  const stamp = sim.stampDuty ?? !pension;
  const stampRate = stamp ? A.get("tax.stamp_duty") / 100 : 0;

  const months = plan.years * 12;
  const byMonth = new Map<number, number>();
  for (const p of s.payments) byMonth.set(p.month, (byMonth.get(p.month) ?? 0) + p.invested);

  let v = 0, mgmt = 0, bollo = 0, fixed = 0;
  const path = [0];
  const t = sim.annualCostPercent / 100;
  const cm = 1 - Math.pow(1 - t, 1 / 12);
  for (let m = 0; m < months; m++) {
    v += byMonth.get(m) ?? 0;
    const y = Math.floor(m / 12);
    const R = sim.annualReturnsPercent[Math.min(y, sim.annualReturnsPercent.length - 1)]! / 100;
    const rm = Math.pow(1 + R, 1 / 12) - 1;
    const cost = v * cm;
    mgmt += cost;
    v = v + v * rm - cost;
    if (m % 12 === 11) {
      const b = v * stampRate;
      v -= b;
      bollo += b;
      const f = sim.annualFixedFee ?? 0;
      v -= f;
      fixed += f;
      path.push(v);
    }
  }
  v += byMonth.get(months) ?? 0; // final instalment of a "lump" plan falls exactly at the end
  path[path.length - 1] = v;

  const paid = s.totalPaid;
  const warnings = [...s.warnings];
  let tax = 0, saving = 0;
  const formula: string[] = [
    "ogni mese: V ← V + versamento netto; V ← V × (1 + r)^(1/12) − V × (1 − (1 − TER)^(1/12))",
    stamp ? "a fine anno: V ← V × (1 − bollo) − costo fisso annuo" : "a fine anno: V ← V − costo fisso annuo",
  ];
  if (pension) {
    const yearly = plan.instalment * plan.paymentsPerYear;
    const ded = Math.min(yearly, A.get("pension.deduction_limit"));
    const rate = Math.max(A.get("pension.benefit_tax_min"), A.get("pension.benefit_tax_max") - A.get("pension.benefit_tax_step") * Math.max(0, plan.years - 15));
    tax = (ded * plan.years * rate) / 100;
    const gainBefore = v - paid;
    if (gainBefore > 0) {
      const rt = A.get("pension.return_tax") / 100;
      v -= gainBefore * rt;
      warnings.push("Previdenza: l'imposta sui rendimenti, nella realtà annuale, qui è applicata una volta sola a fine piano.");
    }
    if (sim.marginalIncomeTaxPercent !== undefined) {
      if (!(sim.marginalIncomeTaxPercent >= 0 && sim.marginalIncomeTaxPercent <= 60)) throw new RangeError("marginalIncomeTaxPercent must be in 0..60");
      saving = (ded * sim.marginalIncomeTaxPercent * plan.years) / 100;
    }
    formula.push(`ritenuta sulla prestazione = contributi dedotti × ${rate}%`, "risparmio IRPEF = min(contributi annui, limite) × aliquota marginale × anni");
  } else {
    const gain = v - paid;
    if (gain > 0) {
      const rate = sim.taxClass === "gov_bonds" ? A.get("tax.gov_bonds") : A.get("tax.capital_gain");
      tax = (gain * rate) / 100;
      formula.push(`imposta = guadagno × ${rate}%`);
    }
  }
  if (A.hasUnverified) warnings.push("Alcune ipotesi fiscali sono ancora da verificare: il risultato non va mostrato al cliente come definitivo.");

  const r2 = roundCents;
  return {
    value: {
      finalValue: r2(v),
      totalPaid: r2(paid),
      gain: r2(v - paid),
      commissions: r2(s.totalCommission),
      fixedFees: r2(s.totalFixedFees),
      managementCosts: r2(mgmt),
      stampDuty: r2(bollo),
      annualFees: r2(fixed),
      tax: r2(tax),
      netValue: r2(v - tax),
      deductionSaving: r2(saving),
      netValuePlusSaving: r2(v - tax + saving),
      yearEndValues: path.map(r2),
      warnings,
    },
    formula: formula.join("; "),
    inputs: {
      instalment: plan.instalment,
      paymentsPerYear: plan.paymentsPerYear,
      years: plan.years,
      initial: plan.initial.kind,
      commissionPercent: plan.commission.percentOfTotal,
      commissionModel: plan.commission.model,
      annualCostPercent: sim.annualCostPercent,
      wrapper: sim.wrapper,
      returns: sim.annualReturnsPercent.join(" | "),
    },
    assumptions: [
      ...A.describe(),
      "Rendimento annuo distribuito in modo uniforme sui 12 mesi (capitalizzazione composta mensile)",
      "Costo annuo del fondo prelevato ogni mese in proporzione",
    ],
    limits: [
      "Simulazione illustrativa: non è una previsione né una promessa di rendimento",
      "Non considera inflazione, eventuali switch, sospensioni o riscatti anticipati",
      "Tassazione semplificata: compensazione di minusvalenze e regimi particolari esclusi",
    ],
  };
}
