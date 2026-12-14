/**
 * Academy: deterministic questions and flashcards generated from VERIFIED product facts, plus spaced repetition.
 * No AI and no invented content: the correct answer is always a verified fact, and every card shows its source.
 * Spaced-repetition intervals ported from BG PRODOTTI (0-1-3-7-14-30 days); the old questions are not reused.
 */

export interface SourcedFact {
  factId: string;
  productId: string;
  productName: string;
  key: string;
  value: number | string;
  unit: string;
  documentName: string;
  page: number | null;
}

export interface Question {
  factId: string;
  prompt: string;
  options: string[];
  correctIndex: number;
  answer: string;
  source: string;
  flashcard: { front: string; back: string };
}

const PROMPTS: Record<string, (p: string) => string> = {
  sri: (p) => `Qual è l'indicatore sintetico di rischio (SRI) di «${p}»?`,
  ongoing_costs_pct: (p) => `Quanto costano ogni anno gestione e altri costi amministrativi di «${p}»?`,
  entry_costs_pct: (p) => `Quali sono i costi di ingresso massimi di «${p}»?`,
  exit_costs_pct: (p) => `Quali sono i costi di uscita di «${p}»?`,
  transaction_costs_pct: (p) => `Quanto pesano ogni anno i costi di transazione di «${p}»?`,
  recommended_holding_years: (p) => `Qual è il periodo di detenzione raccomandato di «${p}»?`,
  manufacturer: (p) => `Chi è l'ideatore di «${p}»?`,
  isin: (p) => `Qual è il codice ISIN di «${p}»?`,
};
export const ACADEMY_KEYS = Object.keys(PROMPTS);

export function formatFactValue(value: number | string, unit: string): string {
  if (typeof value !== "number") return value;
  const n = value.toLocaleString("it-IT", { maximumFractionDigits: 3 });
  return unit === "%" ? `${n}%` : unit === "1-7" ? `${n} su 7` : unit === "anni" ? `${n} ${value === 1 ? "anno" : "anni"}` : n;
}

/** Small deterministic PRNG (mulberry32) seeded from a string, so the same card always looks the same in a session. */
function rng(seed: string): () => number {
  let h = 1779033703 ^ seed.length;
  for (let i = 0; i < seed.length; i++) {
    h = Math.imul(h ^ seed.charCodeAt(i), 3432918353);
    h = (h << 13) | (h >>> 19);
  }
  let a = h >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Plausible wrong answers for numbers: nearby values, never equal to the correct one, never negative. */
function numericDistractors(key: string, v: number): number[] {
  if (key === "sri") return [1, 2, 3, 4, 5, 6, 7].filter((x) => x !== v).sort((a, b) => Math.abs(a - v) - Math.abs(b - v));
  if (key === "recommended_holding_years") return [v + 2, v - 1, v + 5, v + 1, v - 2, 10, 3].filter((x) => x > 0 && x !== v);
  const steps = v < 1 ? [0.25, 0.5, 0.75, 1] : [0.5, 1, 1.5, 2];
  return steps.flatMap((s) => [Math.round((v + s) * 100) / 100, Math.round((v - s) * 100) / 100]).filter((x) => x >= 0 && x !== v);
}

/**
 * Builds a multiple-choice question for a verified fact. Wrong options come first from other products'
 * verified values for the same key, then from plausible variations. Returns null if fewer than 3 options exist.
 */
export function buildQuestion(fact: SourcedFact, peers: readonly SourcedFact[], seed: string): Question | null {
  const prompt = PROMPTS[fact.key];
  if (!prompt) return null;
  if (!fact.documentName || fact.page === null) throw new RangeError("a question needs a sourced fact (document and page)");
  const correct = formatFactValue(fact.value, fact.unit);
  const pool: string[] = [];
  const add = (s: string) => {
    if (s !== correct && !pool.includes(s)) pool.push(s);
  };
  for (const p of peers) if (p.key === fact.key && p.factId !== fact.factId) add(formatFactValue(p.value, p.unit));
  if (typeof fact.value === "number") for (const x of numericDistractors(fact.key, fact.value)) add(formatFactValue(x, fact.unit));
  const r = rng(seed + fact.factId);
  const wrong = pool.slice(0, 3);
  if (wrong.length < 2) return null;
  const options = [correct, ...wrong];
  for (let i = options.length - 1; i > 0; i--) {
    const j = Math.floor(r() * (i + 1));
    [options[i], options[j]] = [options[j]!, options[i]!];
  }
  const source = `${fact.documentName}, pag. ${fact.page}`;
  return {
    factId: fact.factId,
    prompt: prompt(fact.productName),
    options,
    correctIndex: options.indexOf(correct),
    answer: correct,
    source,
    flashcard: { front: prompt(fact.productName), back: `${correct} · fonte: ${source}` },
  };
}

export const REVIEW_INTERVAL_DAYS = [0, 1, 3, 7, 14, 30] as const;

/** Leitner-style step: correct → next box, wrong → back to the first box (review again today). */
export function nextReview(box: number, correct: boolean, now: Date): { box: number; dueAt: Date } {
  if (!Number.isInteger(box) || box < 0 || box >= REVIEW_INTERVAL_DAYS.length) throw new RangeError("invalid box");
  const nb = correct ? Math.min(box + 1, REVIEW_INTERVAL_DAYS.length - 1) : 0;
  return { box: nb, dueAt: new Date(now.getTime() + REVIEW_INTERVAL_DAYS[nb]! * 86_400_000) };
}
