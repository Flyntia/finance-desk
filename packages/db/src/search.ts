import type { SqlClient } from "./index.ts";

/** Unified, deterministic search (no AI): products, BG PRODOTTI archive, document pages, watched public sources. */
export interface SearchHit { type: "prodotto" | "scheda" | "documento" | "banca" | "pac" | "fonte"; title: string; snippet: string; href: string; score: number }

const STOP = new Set("il lo la i gli le di da del della dei degli delle che per un una uno cosa come quali quale quanto quanta e ed a al alla in con su mi ci si è sono ho ha non o se tra fra nel nella mio mia tutto tutti".split(" "));
const fold = (s: string) => s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");
/** Light Italian stemming: "costa", "costi", "costo" → "cost". */
const stem = (t: string) => (t.length > 4 ? t.replace(/[aeiou]$/, "") : t);
export function tokens(q: string): string[] {
  return [...new Set(fold(q).split(/[^a-z0-9%€]+/).filter((t) => t.length > 1 && !STOP.has(t)).map(stem))].slice(0, 8);
}
const FIELD: Record<string, string> = {
  tag: "In breve", serve: "A cosa serve", chi: "Per chi", come: "Come funziona", costi: "Costi", rischi: "Rischi", es: "Esempio",
  fatti: "Fatti chiave", dom: "Domande frequenti", cards: "Schede", n: "Nome", f: "Note", qs: "Domande", nt: "Note",
};
/** Best-matching field of a structured card, so the excerpt answers the question (e.g. the costs table for "quanto costa"). */
function bestField(content: unknown, toks: string[]): { score: number; snippet: string } {
  let best = { score: 0, snippet: "" };
  if (content && typeof content === "object" && !Array.isArray(content)) {
    for (const [k, v] of Object.entries(content as Record<string, unknown>)) {
      if (k === "categoria" || k === "id") continue;
      const r = scoreText(flatten(v), toks);
      const label = FIELD[k];
      const boosted = r.score + (label && toks.some((t) => fold(label).includes(t)) ? 1.5 : 0);
      if (boosted > best.score) best = { score: boosted, snippet: label ? `${label}: ${r.snippet}` : r.snippet };
    }
  }
  return best;
}
/** All the words of a product name are in the question → that product is what is being asked about. */
const nameBoost = (title: string, toks: string[]) => {
  const nt = tokens(title);
  return nt.length && nt.every((t) => toks.includes(t)) ? 10 : 0;
};
/** Internal source codes of the old app ("bgpiuDS", "priv"): meaningless to the reader. */
export const isSourceCode = (s: string) => /^[a-z][A-Za-z0-9]{1,13}$/.test(s);
function flatten(v: unknown): string {
  if (v == null) return "";
  if (typeof v === "string") return isSourceCode(v) ? "" : v;
  if (typeof v === "number") return String(v);
  if (Array.isArray(v)) return v.map(flatten).filter(Boolean).join(" · ");
  if (typeof v === "object") return Object.values(v as Record<string, unknown>).map(flatten).join(" · ");
  return "";
}
function scoreText(text: string, toks: string[], titleText = ""): { score: number; snippet: string } {
  const f = fold(text), ft = fold(titleText);
  let score = 0, first = -1;
  for (const t of toks) {
    const i = f.indexOf(t);
    if (i >= 0) { score += 1; if (first < 0 || i < first) first = i; }
    if (ft.includes(t)) score += 2;
  }
  const start = Math.max(0, first - 90);
  const snippet = first < 0 ? text.slice(0, 200) : (start > 0 ? "…" : "") + text.slice(start, start + 240).replace(/\s+/g, " ").trim() + "…";
  return { score, snippet };
}

export async function searchAll(d: SqlClient, q: string, limit = 30): Promise<SearchHit[]> {
  const toks = tokens(q);
  if (!toks.length) return [];
  const pats = toks.map((t) => `%${t.replace(/[%_\\]/g, "")}%`);
  const need = Math.max(1, Math.ceil(toks.length * 0.6));
  const hits: SearchHit[] = [];
  const prods = await d.query<{ id: string; name: string; category: string; issuer: string | null }>(
    "SELECT id, name, category, issuer FROM products WHERE organization_id = app_current_org_id()");
  const leg = await d.query<{ kind: string; key: string; title: string; product_id: string | null; content: unknown }>(
    "SELECT kind, key, title, product_id, content FROM legacy_knowledge WHERE lower(title || ' ' || content::text) ILIKE ANY($1)", [pats]);
  const legByProduct = new Set(leg.rows.filter((r) => r.product_id).map((r) => r.product_id));
  for (const p of prods.rows) {
    if (legByProduct.has(p.id)) continue; // the archive card covers it, with more text
    const s = scoreText(`${p.name} ${p.category} ${p.issuer ?? ""}`, toks, p.name);
    if (s.score >= need) hits.push({ type: "prodotto", title: p.name, snippet: `${p.category}${p.issuer ? " · " + p.issuer : ""}`, href: `/prodotti/${p.id}`, score: s.score + 3 + nameBoost(p.name, toks) });
  }
  const KIND: Record<string, SearchHit["type"]> = { product: "scheda", bank_area: "banca", pac_house: "pac", pac_asset: "pac", source: "fonte" };
  for (const r of leg.rows) {
    const s = scoreText(flatten(r.content), toks, r.title);
    if (s.score < need) continue;
    const bf = bestField(r.content, toks);
    if (bf.score > 0) s.snippet = bf.snippet;
    s.score += nameBoost(r.title, toks) + bf.score / 2;
    const href = r.product_id ? `/prodotti/${r.product_id}` : `/conoscenze?k=${r.kind}&q=${encodeURIComponent(q)}#${encodeURIComponent(r.key)}`;
    hits.push({ type: KIND[r.kind] ?? "scheda", title: r.title, snippet: s.snippet, href, score: s.score + (r.product_id ? 2 : 0) });
  }
  const pages = await d.query<{ document_id: string; page_number: number; extracted_content: string; filename: string; product: string | null }>(
    `SELECT e.document_id, e.page_number, e.extracted_content, doc.original_filename AS filename, p.name AS product
       FROM document_extractions e JOIN documents doc ON doc.id = e.document_id LEFT JOIN products p ON p.id = doc.product_id
      WHERE doc.client_id IS NULL AND doc.original_filename !~* '(note[_ ]?personali|appunti|note pratiche)' AND lower(e.extracted_content) ILIKE ANY($1) LIMIT 400`, [pats]);
  const bestPerDoc = new Map<string, SearchHit>();
  for (const r of pages.rows) {
    const s = scoreText(r.extracted_content, toks);
    if (s.score < need) continue;
    const h: SearchHit = { type: "documento", title: `${r.product ?? r.filename} — ${r.filename}, pag. ${r.page_number}`, snippet: s.snippet, href: `/documenti/${r.document_id}#p${r.page_number}`, score: s.score + (r.product ? nameBoost(r.product, toks) * 0.6 : 0) };
    const prev = bestPerDoc.get(r.document_id);
    if (!prev || prev.score < h.score) bestPerDoc.set(r.document_id, h);
  }
  hits.push(...bestPerDoc.values());
  const src = await d.query<{ id: string; title: string; url: string; last_text: string | null }>(
    "SELECT id, title, url, last_text FROM source_watch WHERE organization_id = app_current_org_id() AND lower(title || ' ' || coalesce(last_text, '')) ILIKE ANY($1)", [pats]);
  for (const r of src.rows) {
    const s = scoreText(r.last_text ?? "", toks, r.title);
    if (s.score >= need) hits.push({ type: "fonte", title: r.title, snippet: s.snippet, href: r.url, score: s.score });
  }
  return hits.sort((a, b) => b.score - a.score || a.title.localeCompare(b.title)).slice(0, limit);
}

export interface ProductCard { id: string; name: string; category: string; issuer: string | null; tag: string | null; serve: string | null; documents: number }

/** Catalogue cards: each product with its short description from the BG PRODOTTI archive, if any. */
export async function productCards(d: SqlClient): Promise<ProductCard[]> {
  const r = await d.query<{ id: string; name: string; category: string; issuer: string | null; tag: string | null; serve: string | null; documents: number }>(
    `SELECT p.id, p.name, p.category, p.issuer, l.content->>'tag' AS tag, l.content->>'serve' AS serve,
            (SELECT count(*) FROM documents doc WHERE doc.product_id = p.id AND doc.client_id IS NULL AND doc.original_filename !~* '(note[_ ]?personali|appunti|note pratiche)')::int AS documents
       FROM products p LEFT JOIN legacy_knowledge l ON l.product_id = p.id AND l.kind = 'product'
      WHERE p.organization_id = app_current_org_id() ORDER BY p.category, p.name`);
  return r.rows;
}
