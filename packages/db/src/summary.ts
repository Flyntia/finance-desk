import type { SqlClient } from "./index.ts";
import { FACT_LABELS } from "./documents.ts";

/**
 * "Scheda in breve": the key fields of a product in one place, each one saying where it comes from.
 * - "verified": read from an official document and checked by a person (document + page);
 * - "to_verify": read automatically from an official document, not yet checked (document + page);
 * - "archive": internal archive of the firm, not verified (source title when known).
 * Internal screen only: client PDFs keep using verified facts (compareProducts / productSheet).
 */
export type Origin = "verified" | "to_verify" | "archive";
export interface DocFact { key: string; label: string; value: string | number; unit: string; origin: "verified" | "to_verify"; documentId: string; documentName: string; page: number | null }
export interface ArchiveLine { label: string; value: string; source: { title: string; link: string | null } | null }
export interface ProductSummary {
  id: string; name: string; category: string; issuer: string | null;
  whatItIs: string | null; purpose: string | null; forWhom: string | null; drawer: string | null;
  costs: ArchiveLine[]; risks: string[];
  facts: Partial<Record<(typeof KEY_FACTS)[number], DocFact>>;
  documents: number; missing: string[];
}

export const KEY_FACTS = ["isin", "sri", "recommended_holding_years", "entry_costs_pct", "exit_costs_pct", "ongoing_costs_pct", "transaction_costs_pct", "performance_fees_pct"] as const;
const UNIT: Partial<Record<string, string>> = { recommended_holding_years: "anni", entry_costs_pct: "%", exit_costs_pct: "%", ongoing_costs_pct: "%", transaction_costs_pct: "%", performance_fees_pct: "%" };

const str = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : null);
const strList = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string" && x.trim() !== "") : []);

export async function productSummaries(d: SqlClient, ids: string[]): Promise<ProductSummary[]> {
  if (ids.length === 0) return [];
  const products = (await d.query<{ id: string; name: string; category: string; issuer: string | null }>(
    "SELECT id, name, category, issuer FROM products WHERE id = ANY($1::uuid[]) AND organization_id = app_current_org_id()", [ids])).rows;
  const archive = (await d.query<{ product_id: string; content: Record<string, unknown> }>(
    "SELECT product_id, content FROM legacy_knowledge WHERE kind = 'product' AND product_id = ANY($1::uuid[])", [ids])).rows;
  const sources = new Map((await d.query<{ key: string; title: string; link: string | null }>(
    "SELECT key, title, content->>'link' AS link FROM legacy_knowledge WHERE kind = 'source'")).rows.map((s) => [s.key, s]));
  // Facts of official (non-client) documents not replaced by a newer one; verified first, then the newest document.
  const facts = (await d.query<{ product_id: string; fact_key: string; fact_value: { value: string | number; unit?: string }; verified_status: string;
    document_id: string; original_filename: string; source_page: number | null }>(
    `SELECT f.product_id, f.fact_key, f.fact_value, f.verified_status, doc.id AS document_id, doc.original_filename, f.source_page
       FROM product_facts f JOIN documents doc ON doc.id = f.source_document_id
      WHERE f.product_id = ANY($1::uuid[]) AND doc.client_id IS NULL AND f.verified_status IN ('human_verified', 'machine_extracted')
        AND NOT EXISTS (SELECT 1 FROM documents n WHERE n.supersedes_document_id = doc.id)
      ORDER BY (f.verified_status = 'human_verified') DESC, doc.created_at DESC`, [ids])).rows;
  const docCount = new Map((await d.query<{ product_id: string; n: number }>(
    "SELECT product_id, count(*)::int AS n FROM documents WHERE product_id = ANY($1::uuid[]) AND client_id IS NULL AND original_filename !~* '(note[_ ]?personali|appunti|note pratiche)' GROUP BY 1", [ids])).rows.map((r) => [r.product_id, r.n]));

  const out = ids.map((id) => products.find((p) => p.id === id)).filter((p): p is NonNullable<typeof p> => !!p).map((p): ProductSummary => {
    const c = archive.find((a) => a.product_id === p.id)?.content ?? {};
    const costs: ArchiveLine[] = (Array.isArray(c.costi) ? c.costi : [])
      .filter((r): r is unknown[] => Array.isArray(r) && typeof r[0] === "string" && typeof r[1] === "string")
      .map((r) => {
        const s = typeof r[2] === "string" ? sources.get(r[2]) : undefined;
        return { label: r[0] as string, value: r[1] as string, source: s && s.title.trim() ? { title: s.title, link: s.link?.startsWith("https://") ? s.link : null } : null };
      });
    const f: ProductSummary["facts"] = {};
    for (const x of facts) {
      if (x.product_id !== p.id || !(KEY_FACTS as readonly string[]).includes(x.fact_key)) continue;
      const k = x.fact_key as (typeof KEY_FACTS)[number];
      if (f[k]) continue;
      f[k] = { key: k, label: FACT_LABELS[k] ?? k, value: x.fact_value.value, unit: x.fact_value.unit ?? UNIT[k] ?? "",
        origin: x.verified_status === "human_verified" ? "verified" : "to_verify", documentId: x.document_id, documentName: x.original_filename, page: x.source_page };
    }
    const s: ProductSummary = {
      id: p.id, name: p.name, category: p.category, issuer: p.issuer,
      whatItIs: str(c.tag), purpose: str(c.serve), forWhom: str(c.chi), drawer: str(c.cas),
      costs, risks: strList(c.rischi), facts: f, documents: docCount.get(p.id) ?? 0, missing: [],
    };
    if (!s.purpose && !s.whatItIs) s.missing.push("descrizione");
    if (!s.forWhom) s.missing.push("a chi si rivolge");
    if (s.costs.length === 0 && !f.ongoing_costs_pct) s.missing.push("costi");
    if (s.risks.length === 0 && !f.sri) s.missing.push("rischi");
    if (s.documents === 0) s.missing.push("documenti ufficiali");
    return s;
  });
  return out;
}

export async function productSummary(d: SqlClient, id: string): Promise<ProductSummary | null> {
  return (await productSummaries(d, [id]))[0] ?? null;
}

/** Comparison rows for 2-4 products on the same fields. */
export const COMPARE_ROWS: { key: string; label: string }[] = [
  { key: "category", label: "Categoria" }, { key: "whatItIs", label: "Cos'è" }, { key: "forWhom", label: "A chi si rivolge" },
  { key: "drawer", label: "Cassetto" }, { key: "costs", label: "Costi (archivio)" },
  ...KEY_FACTS.map((k) => ({ key: k, label: FACT_LABELS[k] ?? k })),
  { key: "risks", label: "Rischi principali" }, { key: "documents", label: "Documenti ufficiali" },
];

export async function compareSummaries(d: SqlClient, ids: string[]): Promise<ProductSummary[] | null> {
  const unique = [...new Set(ids)];
  if (unique.length < 2 || unique.length > 4) throw new RangeError("confronta da 2 a 4 prodotti");
  const s = await productSummaries(d, unique);
  return s.length === unique.length ? s : null;
}

/** Products to pick for a comparison: same category first, then the rest, alphabetically. */
export async function compareOptions(d: SqlClient, productId: string): Promise<{ id: string; name: string; sameCategory: boolean }[]> {
  return (await d.query<{ id: string; name: string; same: boolean }>(
    `SELECT p.id, p.name, coalesce(p.category = (SELECT category FROM products WHERE id = $1), FALSE) AS same FROM products p
      WHERE p.organization_id = app_current_org_id() AND p.id <> $1 ORDER BY 3 DESC, p.name`, [productId])).rows
    .map((r) => ({ id: r.id, name: r.name, sameCategory: r.same }));
}
