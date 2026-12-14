import type { SourceDoc } from "./types.ts";

const STOP = new Set("il lo la i gli le un una uno di da in con su per tra fra del dello della dei degli delle al allo alla ai agli alle dal nel nei nella sul sulla che chi cosa come quale quali quanto quanti qual e ed o non è sono ha hanno mi si ci questo questa quello quella prodotto prodotti fondo fondi".split(" "));

export function terms(text: string): string[] {
  return [...new Set(text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().split(/[^\p{L}\p{N}]+/u)
    .filter((w) => w.length >= 3 && !STOP.has(w)))];
}

/**
 * Picks the product documents most related to the question by plain word matching (product name counts triple),
 * keeping only those scoring at least half of the best one.
 * Deterministic and inspectable; returns [] when nothing matches, so no request is sent.
 */
export function selectSources(question: string, sources: readonly SourceDoc[], max = 4): SourceDoc[] {
  const q = terms(question);
  if (!q.length) return [];
  const scored = sources.map((s) => {
    const name = terms(`${s.productName} ${s.filename}`);
    const body = new Set(terms(s.pages.map((p) => p.text).join(" ") + " " + s.verified.map((v) => `${v.label} ${v.value}`).join(" ")));
    let score = 0;
    for (const t of q) score += (name.includes(t) ? 3 : 0) + (body.has(t) ? 1 : 0);
    return { s, score };
  }).filter((x) => x.score > 0);
  scored.sort((a, b) => b.score - a.score || a.s.productName.localeCompare(b.s.productName, "it"));
  const top = scored[0]?.score ?? 0;
  return scored.filter((x) => x.score * 2 >= top).slice(0, max).map((x) => x.s);
}
