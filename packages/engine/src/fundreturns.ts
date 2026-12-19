import type { Explained } from "./index.ts";

export interface NavPoint { date: string; nav: number }
export interface FundReturns {
  years: { year: number; pct: number }[];
  ytd: { from: string; to: string; pct: number } | null;
  averagePct: number | null;
  annualizedPct: number | null;
}

const r4 = (x: number) => Math.round(x * 10000) / 100; // ratio → % with 2 decimals

/**
 * Calendar-year returns of an accumulating share class from its year-end NAVs per share (net of the class's costs, as
 * the NAV is). A year counts only if both 31 December values exist. The year to date runs from the last year end to a
 * later NAV. Averages: arithmetic mean of the yearly returns and the compound annual rate over the same years.
 */
export function fundReturns(points: NavPoint[]): Explained<FundReturns> {
  const navs = [...points].filter((p) => p.nav > 0).sort((a, b) => a.date.localeCompare(b.date));
  const yearEnd = new Map(navs.filter((p) => p.date.endsWith("-12-31")).map((p) => [Number(p.date.slice(0, 4)), p.nav]));
  const years: { year: number; pct: number }[] = [];
  for (const [y, nav] of [...yearEnd].sort((a, b) => a[0] - b[0])) {
    const prev = yearEnd.get(y - 1);
    if (prev) years.push({ year: y, pct: r4(nav / prev - 1) });
  }
  const lastYe = [...yearEnd.keys()].sort((a, b) => b - a)[0];
  const last = navs[navs.length - 1];
  const ytd = lastYe !== undefined && last && last.date > `${lastYe}-12-31`
    ? { from: `${lastYe}-12-31`, to: last.date, pct: r4(last.nav / yearEnd.get(lastYe)! - 1) } : null;
  const averagePct = years.length ? Math.round((years.reduce((s, y) => s + y.pct, 0) / years.length) * 100) / 100 : null;
  let annualizedPct: number | null = null;
  if (years.length) {
    const first = years[0]!.year - 1, end = years[years.length - 1]!.year;
    // compound only over an unbroken run of years
    if (end - first === years.length) annualizedPct = r4((yearEnd.get(end)! / yearEnd.get(first)!) ** (1 / years.length) - 1);
  }
  return {
    value: { years, ytd, averagePct, annualizedPct },
    formula: "rendimento anno = quota 31/12 ÷ quota 31/12 anno prima − 1; media = somma ÷ anni; annualizzato = (quota finale ÷ quota iniziale)^(1/anni) − 1",
    inputs: { quote: navs.length },
    assumptions: ["valori della quota al netto dei costi della classe, come pubblicati nella relazione ufficiale", "classe ad accumulazione: nessun provento distribuito"],
    limits: ["i rendimenti passati non sono indicativi di quelli futuri", "non comprende commissioni di sottoscrizione né tasse"],
  };
}

export interface FundSnapshot {
  last: { date: string; nav: number } | null;
  ytdPct: number | null;
  last3yPct: number | null; // compound annual rate over the last three full calendar years
  bestYear: { year: number; pct: number } | null;
  worstYear: { year: number; pct: number } | null;
  points: { date: string; nav: number }[]; // for the small chart, oldest first
}

/** The numbers shown on each fund card: latest NAV, year to date, last three years, best and worst year. */
export function fundSnapshot(points: NavPoint[]): Explained<FundSnapshot> {
  const r = fundReturns(points).value;
  const navs = [...points].filter((p) => p.nav > 0).sort((a, b) => a.date.localeCompare(b.date));
  const last = navs[navs.length - 1] ?? null;
  const yearEnd = new Map(navs.filter((p) => p.date.endsWith("-12-31")).map((p) => [Number(p.date.slice(0, 4)), p.nav]));
  const lastYe = [...yearEnd.keys()].sort((a, b) => b - a)[0];
  let last3yPct: number | null = null;
  if (lastYe !== undefined && yearEnd.has(lastYe - 3)) last3yPct = r4((yearEnd.get(lastYe)! / yearEnd.get(lastYe - 3)!) ** (1 / 3) - 1);
  const sorted = [...r.years].sort((a, b) => a.pct - b.pct);
  return {
    value: { last, ytdPct: r.ytd?.pct ?? null, last3yPct, bestYear: sorted[sorted.length - 1] ?? null, worstYear: sorted[0] ?? null, points: navs },
    formula: "ultimi 3 anni = (quota 31/12 ultimo anno ÷ quota 31/12 di tre anni prima)^(1/3) − 1; da inizio anno = ultima quota ÷ quota 31/12 − 1",
    inputs: { quote: navs.length },
    assumptions: ["valori della quota pubblicati dalla società di gestione, al netto dei costi della classe"],
    limits: ["i rendimenti passati non sono indicativi di quelli futuri", "non comprende commissioni di sottoscrizione né tasse"],
  };
}
