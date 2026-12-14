import type { SqlClient } from "./index.ts";
import { FACT_LABELS } from "./documents.ts";

/** A verified fact with its source, as shown in the catalogue. Unverified facts never appear here. */
export interface SourcedValue {
  value: number | string;
  unit: string;
  documentId: string;
  documentName: string;
  documentDate: string | null;
  page: number | null;
}

export interface CatalogEntry {
  id: string;
  name: string;
  issuer: string | null;
  category: string;
  facts: Record<string, SourcedValue>;
}

export interface CatalogFilters {
  issuer?: string;
  category?: string;
  /** Keep products whose VERIFIED SRI is at most this value (products without verified SRI are excluded). */
  sriMax?: number;
  /** Keep products whose VERIFIED ongoing costs are at most this percentage. */
  ongoingMax?: number;
  text?: string;
}

/** Verified facts of each product's current document (the newest not superseded by another). */
async function verifiedFacts(d: SqlClient, productIds?: string[]) {
  const r = await d.query<{
    product_id: string; fact_key: string; fact_value: { value: number | string; unit?: string };
    document_id: string; original_filename: string; document_date: string | null; source_page: number | null;
  }>(
    `SELECT f.product_id, f.fact_key, f.fact_value, doc.id AS document_id, doc.original_filename, doc.document_date::text, f.source_page
       FROM product_facts f JOIN documents doc ON doc.id = f.source_document_id
      WHERE f.verified_status = 'human_verified' AND doc.client_id IS NULL
        AND NOT EXISTS (SELECT 1 FROM documents n WHERE n.supersedes_document_id = doc.id)
        ${productIds ? "AND f.product_id = ANY($1::uuid[])" : ""}`,
    productIds ? [productIds] : [],
  );
  const by = new Map<string, Record<string, SourcedValue>>();
  for (const x of r.rows) {
    const m = by.get(x.product_id) ?? {};
    m[x.fact_key] = {
      value: x.fact_value.value, unit: x.fact_value.unit ?? "", documentId: x.document_id,
      documentName: x.original_filename, documentDate: x.document_date, page: x.source_page,
    };
    by.set(x.product_id, m);
  }
  return by;
}

export async function catalog(d: SqlClient, f: CatalogFilters = {}): Promise<CatalogEntry[]> {
  const products = (await d.query<{ id: string; name: string; issuer: string | null; category: string }>(
    "SELECT id, name, issuer, category FROM products WHERE organization_id = app_current_org_id() ORDER BY name",
  )).rows;
  const facts = await verifiedFacts(d);
  const text = f.text?.trim().toLowerCase();
  return products
    .map((p) => ({ ...p, facts: facts.get(p.id) ?? {} }))
    .filter((p) => !f.issuer || p.issuer === f.issuer)
    .filter((p) => !f.category || p.category === f.category)
    .filter((p) => !text || p.name.toLowerCase().includes(text) || String(p.facts.isin?.value ?? "").toLowerCase() === text)
    .filter((p) => f.sriMax === undefined || (typeof p.facts.sri?.value === "number" && p.facts.sri.value <= f.sriMax))
    .filter((p) => f.ongoingMax === undefined || (typeof p.facts.ongoing_costs_pct?.value === "number" && p.facts.ongoing_costs_pct.value <= f.ongoingMax));
}

export async function catalogIssuers(d: SqlClient): Promise<string[]> {
  return (await d.query<{ issuer: string }>(
    "SELECT DISTINCT issuer FROM products WHERE organization_id = app_current_org_id() AND issuer IS NOT NULL ORDER BY issuer",
  )).rows.map((r) => r.issuer);
}

export const COMPARE_KEYS = [
  "isin", "manufacturer", "sri", "recommended_holding_years", "entry_costs_pct", "exit_costs_pct",
  "ongoing_costs_pct", "transaction_costs_pct", "performance_fees_pct", "document_date",
] as const;

/** Side-by-side comparison of 2-4 products: one row per fact, each cell verified and sourced, or empty. */
export async function compareProducts(d: SqlClient, ids: string[]) {
  const unique = [...new Set(ids)];
  if (unique.length < 2 || unique.length > 4) throw new RangeError("confronta da 2 a 4 prodotti");
  const products = (await d.query<{ id: string; name: string; issuer: string | null }>(
    "SELECT id, name, issuer FROM products WHERE id = ANY($1::uuid[]) AND organization_id = app_current_org_id()", [unique],
  )).rows;
  if (products.length !== unique.length) return null;
  const ordered = unique.map((id) => products.find((p) => p.id === id)!);
  const facts = await verifiedFacts(d, unique);
  return {
    products: ordered,
    rows: COMPARE_KEYS.map((key) => ({
      key,
      label: FACT_LABELS[key] ?? key,
      cells: ordered.map((p) => facts.get(p.id)?.[key] ?? null),
    })),
  };
}
