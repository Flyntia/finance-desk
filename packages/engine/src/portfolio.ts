import type { Explained } from "./index.ts";
import { roundCents } from "./money.ts";

/**
 * Portfolio analysis: allocation, concentration, documented costs and maturities of ONE portfolio snapshot.
 * Descriptive only: no risk metrics without data and method, no recommendation, no suitability.
 */
export const ASSET_CLASSES = ["equity", "bond", "balanced", "money_market", "real_estate", "commodity", "insurance", "cash", "other"] as const;
export type AssetClass = (typeof ASSET_CLASSES)[number];
export const ASSET_CLASS_LABEL: Record<AssetClass, string> = {
  equity: "Azionario", bond: "Obbligazionario", balanced: "Bilanciato", money_market: "Monetario", real_estate: "Immobiliare",
  commodity: "Materie prime", insurance: "Assicurativo", cash: "Liquidità", other: "Altro",
};

/** Columns of a portfolio import file. */
export const PORTFOLIO_FIELDS = ["name", "isin", "marketValue", "assetClass", "currency", "maturity"] as const;
export type PortfolioField = (typeof PORTFOLIO_FIELDS)[number];
export const PORTFOLIO_FIELD_LABEL: Record<PortfolioField, string> = {
  name: "Strumento", isin: "ISIN", marketValue: "Controvalore", assetClass: "Classe di attività", currency: "Valuta", maturity: "Scadenza",
};
export interface Holding {
  name: string;
  isin: string | null;
  assetClass: AssetClass | null;
  currency: string | null;
  marketValue: number;
  maturity: string | null; // ISO date
  /** Ongoing cost % from a VERIFIED fact of the matching product, with its source. */
  ongoingCost: { pct: number; source: string } | null;
}

export interface PortfolioOptions {
  /** Weight above which a single position is flagged for attention. A firm choice, declared in the output. */
  singlePositionAlertPct: number;
  /** Days ahead in which a maturity is listed. */
  maturityWindowDays: number;
}
export const DEFAULT_PORTFOLIO_OPTIONS: PortfolioOptions = { singlePositionAlertPct: 20, maturityWindowDays: 365 };

export interface Slice { key: string; label: string; value: number; pct: number }
export interface PortfolioAnalysis {
  total: number;
  positions: number;
  byAssetClass: Slice[];
  byCurrency: Slice[];
  largest: Slice[];
  top5Pct: number;
  /** Herfindahl-Hirschman index on position weights, 0-10000. */
  hhi: number;
  /** 1 / sum(w^2): the number of equal positions that would give the same concentration. */
  effectivePositions: number;
  alerts: string[];
  cost: { weightedPct: number | null; coveredPct: number; annualEstimate: number | null; sources: string[] };
  maturities: { name: string; date: string; value: number }[];
  missing: string[];
}

const pct = (v: number, t: number) => (t > 0 ? Math.round((v / t) * 10000) / 100 : 0);

function group(h: readonly Holding[], total: number, key: (x: Holding) => string, label: (k: string) => string): Slice[] {
  const m = new Map<string, number>();
  for (const x of h) m.set(key(x), (m.get(key(x)) ?? 0) + x.marketValue);
  return [...m].map(([k, v]) => ({ key: k, label: label(k), value: roundCents(v), pct: pct(v, total) }))
    .sort((a, b) => b.value - a.value || a.label.localeCompare(b.label, "it"));
}

export function analyzePortfolio(holdings: readonly Holding[], asOf: string, opt: PortfolioOptions = DEFAULT_PORTFOLIO_OPTIONS): Explained<PortfolioAnalysis> {
  if (!holdings.length) throw new RangeError("Il portafoglio non ha posizioni.");
  for (const h of holdings) if (!(Number.isFinite(h.marketValue) && h.marketValue >= 0)) throw new RangeError(`Controvalore non valido per «${h.name}».`);
  const total = holdings.reduce((s, h) => s + h.marketValue, 0);
  if (total <= 0) throw new RangeError("Il controvalore totale è zero.");

  const byAssetClass = group(holdings, total, (h) => h.assetClass ?? "unknown", (k) => (k === "unknown" ? "Non indicata" : ASSET_CLASS_LABEL[k as AssetClass]));
  const byCurrency = group(holdings, total, (h) => h.currency ?? "unknown", (k) => (k === "unknown" ? "Non indicata" : k));
  const positions = group(holdings, total, (h) => h.isin ?? `name:${h.name}`, (k) => holdings.find((h) => (h.isin ?? `name:${h.name}`) === k)!.name);
  const weights = positions.map((p) => p.value / total);
  const hhi = Math.round(weights.reduce((s, w) => s + w * w, 0) * 10000);
  const effectivePositions = Math.round((1 / weights.reduce((s, w) => s + w * w, 0)) * 10) / 10;
  const largest = positions.slice(0, 5);
  const top5Pct = Math.round(largest.reduce((s, p) => s + p.pct, 0) * 100) / 100;

  const alerts = positions.filter((p) => p.pct > opt.singlePositionAlertPct)
    .map((p) => `«${p.label}» pesa il ${p.pct.toLocaleString("it-IT")}% del portafoglio (soglia di attenzione dello studio: ${opt.singlePositionAlertPct}%).`);

  const withCost = holdings.filter((h) => h.ongoingCost);
  const coveredValue = withCost.reduce((s, h) => s + h.marketValue, 0);
  const weightedPct = coveredValue > 0 ? Math.round((withCost.reduce((s, h) => s + h.marketValue * h.ongoingCost!.pct, 0) / coveredValue) * 100) / 100 : null;
  const cost = {
    weightedPct, coveredPct: pct(coveredValue, total),
    annualEstimate: weightedPct === null ? null : roundCents(withCost.reduce((s, h) => s + h.marketValue * h.ongoingCost!.pct / 100, 0)),
    sources: [...new Set(withCost.map((h) => `${h.name}: ${h.ongoingCost!.pct.toLocaleString("it-IT")}% (${h.ongoingCost!.source})`))],
  };

  const start = Date.parse(asOf);
  const end = start + opt.maturityWindowDays * 86400000;
  const maturities = holdings.filter((h) => h.maturity && Date.parse(h.maturity) >= start && Date.parse(h.maturity) <= end)
    .map((h) => ({ name: h.name, date: h.maturity!, value: roundCents(h.marketValue) })).sort((a, b) => a.date.localeCompare(b.date));

  const missing: string[] = [];
  const noClass = holdings.filter((h) => !h.assetClass).length;
  if (noClass) missing.push(`${noClass} posizioni senza classe di attività: allocazione parziale.`);
  const noIsin = holdings.filter((h) => !h.isin).length;
  if (noIsin) missing.push(`${noIsin} posizioni senza ISIN: non collegabili ai documenti di prodotto.`);
  if (cost.coveredPct < 100) missing.push(`Costi correnti verificati disponibili per il ${cost.coveredPct.toLocaleString("it-IT")}% del controvalore: la parte restante non è stimata.`);
  missing.push("Composizione interna di fondi ed ETF non disponibile: le sovrapposizioni tra strumenti non sono calcolate.");
  missing.push("Nessun indicatore di rischio storico: servono serie di prezzi con periodo e metodo dichiarati.");

  return {
    value: { total: roundCents(total), positions: positions.length, byAssetClass, byCurrency, largest, top5Pct, hhi, effectivePositions, alerts, cost, maturities, missing },
    formula: "peso = controvalore posizione / controvalore totale; HHI = Σ peso² × 10.000; posizioni equivalenti = 1 / Σ peso²; costo medio = Σ(controvalore × costo) / controvalore coperto",
    inputs: { positions: holdings.length, asOf, ...opt },
    assumptions: [
      `Controvalori come forniti nel file importato alla data ${asOf}; nessun prezzo aggiornato dall'app.`,
      `Soglia di attenzione per singola posizione: ${opt.singlePositionAlertPct}% (scelta dello studio, modificabile).`,
      "Costi correnti solo da dati verificati dei documenti di prodotto collegati per ISIN.",
    ],
    limits: [
      "Descrizione del portafoglio, non una valutazione: nessuna raccomandazione e nessuna verifica di adeguatezza.",
      "La concentrazione è misurata per strumento, non per emittente o titolo sottostante.",
    ],
  };
}

/** ISIN check (ISO 6166): 2 letters, 9 alphanumerics, 1 check digit (Luhn on the letter-expanded string). */
export function isValidIsin(s: string): boolean {
  const v = s.trim().toUpperCase();
  if (!/^[A-Z]{2}[A-Z0-9]{9}\d$/.test(v)) return false;
  const digits = v.slice(0, 11).split("").map((c) => (/\d/.test(c) ? c : String(c.charCodeAt(0) - 55))).join("");
  let sum = 0;
  for (let i = 0; i < digits.length; i++) {
    let d = Number(digits[digits.length - 1 - i]);
    if (i % 2 === 0) { d *= 2; if (d > 9) d -= 9; }
    sum += d;
  }
  return (10 - (sum % 10)) % 10 === Number(v[11]);
}
