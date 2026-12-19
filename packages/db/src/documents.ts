import { docKind } from "./doctype.ts";
const KID_KIND = docKind("kid.pdf").kind;
import type { SqlClient } from "./index.ts";

/** Everything below runs inside withTenant(): RLS scopes it to the caller's organization and role. */

export type FactStatus = "unverified" | "machine_extracted" | "human_verified" | "disputed" | "superseded";

export interface ExtractedFact {
  key: string;
  value: number | string;
  unit: string;
  page: number;
  snippet: string;
  method: string;
}

export interface ExtractionResult {
  /** Whether the worker recognised a KID (absent in older workers: the file name and first page decide). */
  is_kid?: boolean;
  sha256: string;
  size: number;
  page_count: number;
  pages: { page: number; text: string }[];
  facts: ExtractedFact[];
  method: string;
}

export const FACT_LABELS: Record<string, string> = {
  product_name: "Nome del prodotto",
  isin: "Codice ISIN",
  manufacturer: "Ideatore",
  document_date: "Data del documento",
  sri: "Indicatore di rischio (SRI)",
  recommended_holding_years: "Periodo di detenzione raccomandato",
  entry_costs_pct: "Costi di ingresso",
  exit_costs_pct: "Costi di uscita",
  ongoing_costs_pct: "Costi di gestione e altri costi annui",
  transaction_costs_pct: "Costi di transazione annui",
  performance_fees_pct: "Commissioni di performance",
};

const SHA_RE = /^[0-9a-f]{64}$/;

export async function createProduct(d: SqlClient, name: string, issuer: string | null, category: string): Promise<string> {
  const n = name.trim();
  if (n.length < 2 || n.length > 200) throw new RangeError("nome prodotto non valido");
  const r = await d.query<{ id: string }>(
    `INSERT INTO products (organization_id, name, issuer, category, status) VALUES (app_current_org_id(), $1, $2, $3, 'unverified') RETURNING id`,
    [n, issuer?.trim() || null, category],
  );
  const id = r.rows[0]!.id;
  await d.query(
    `INSERT INTO audit_events (organization_id, actor_user_id, action, object_type, object_id, details)
     VALUES (app_current_org_id(), app_current_user_id(), 'product.created', 'product', $1, jsonb_build_object('name', $2::text))`,
    [id, n],
  );
  return id;
}

/**
 * Saves a product document with its page text and machine-extracted facts. The new document automatically
 * supersedes the product's current one. Same file already stored → returns it without duplicating.
 */
export async function ingestProductDocument(
  d: SqlClient,
  input: { productId: string; filename: string; storageKey: string; extraction: ExtractionResult },
): Promise<{ documentId: string; duplicate: boolean; supersededId: string | null }> {
  const x = input.extraction;
  if (!SHA_RE.test(x.sha256)) throw new RangeError("sha256 non valido");
  const existing = await d.query<{ id: string }>("SELECT id FROM documents WHERE sha256 = $1 AND client_id IS NULL", [x.sha256]);
  if (existing.rows[0]) return { documentId: existing.rows[0].id, duplicate: true, supersededId: null };

  let current = await currentDocumentId(d, input.productId);
  // The KID stays the product's reference document: another kind of document (conditions, DIP, …) added later goes
  // just behind it in the chain instead of hiding its facts.
  let keepHead: string | null = null;
  const isKid = x.is_kid ?? docKind(input.filename, x.pages[0]?.text).kind === KID_KIND;
  if (current && !isKid) {
    const head = (await d.query<{ original_filename: string; supersedes_document_id: string | null; first: string | null }>(
      `SELECT original_filename, supersedes_document_id,
              (SELECT extracted_content FROM document_extractions e WHERE e.document_id = doc.id ORDER BY page_number LIMIT 1) AS first
         FROM documents doc WHERE id = $1`, [current])).rows[0];
    if (head && docKind(head.original_filename, head.first).kind === KID_KIND) { keepHead = current; current = head.supersedes_document_id; }
  }
  const dateFact = x.facts.find((f) => f.key === "document_date");
  const doc = await d.query<{ id: string }>(
    `INSERT INTO documents (organization_id, product_id, document_type, original_filename, storage_key, sha256, mime_type,
                            file_size_bytes, page_count, document_date, supersedes_document_id, uploaded_by,
                            ingestion_status, extracted_text_status)
     VALUES (app_current_org_id(), $1, 'kid', $2, $3, $4, 'application/pdf', $5, $6, $7, $8, app_current_user_id(), 'completed', 'completed')
     RETURNING id`,
    [input.productId, input.filename.slice(0, 200), input.storageKey, x.sha256, x.size, x.page_count,
     typeof dateFact?.value === "string" ? dateFact.value : null, current],
  );
  const documentId = doc.rows[0]!.id;
  if (keepHead) await d.query("UPDATE documents SET supersedes_document_id = $2 WHERE id = $1", [keepHead, documentId]);
  for (const p of x.pages) {
    await d.query(
      `INSERT INTO document_extractions (organization_id, document_id, page_number, extracted_content, extraction_method)
       VALUES (app_current_org_id(), $1, $2, $3, 'pypdf-text')`,
      [documentId, p.page, p.text],
    );
  }
  for (const f of x.facts) {
    await d.query(
      `INSERT INTO product_facts (organization_id, product_id, fact_key, fact_value, source_document_id, source_page,
                                  verified_status, source_snippet, extraction_method, valid_from)
       VALUES (app_current_org_id(), $1, $2, $3::jsonb, $4, $5, 'machine_extracted', $6, $7, $8)`,
      [input.productId, f.key, JSON.stringify({ value: f.value, unit: f.unit }), documentId, f.page, f.snippet.slice(0, 300), f.method,
       typeof dateFact?.value === "string" ? dateFact.value : null],
    );
  }
  await d.query(
    `INSERT INTO audit_events (organization_id, actor_user_id, action, object_type, object_id, details)
     VALUES (app_current_org_id(), app_current_user_id(), 'document.uploaded', 'document', $1,
             jsonb_build_object('sha256', $2::text, 'pages', $3::int, 'facts', $4::int, 'supersedes', $5::uuid))`,
    [documentId, x.sha256, x.page_count, x.facts.length, current],
  );
  return { documentId, duplicate: false, supersededId: current };
}

/** The product's current document: the newest one that no other document supersedes. */
export async function currentDocumentId(d: SqlClient, productId: string): Promise<string | null> {
  const r = await d.query<{ id: string }>(
    `SELECT doc.id FROM documents doc
      WHERE doc.product_id = $1 AND doc.client_id IS NULL
        AND NOT EXISTS (SELECT 1 FROM documents n WHERE n.supersedes_document_id = doc.id)
      ORDER BY doc.created_at DESC, doc.id DESC LIMIT 1`,
    [productId],
  );
  return r.rows[0]?.id ?? null;
}

export interface FactRow {
  id: string;
  key: string;
  label: string;
  value: unknown;
  unit: string;
  machineValue: unknown;
  status: FactStatus;
  page: number | null;
  snippet: string | null;
  verifiedBy: string | null;
  verifiedAt: string | null;
  note: string | null;
}

interface RawFact {
  id: string; fact_key: string; fact_value: { value?: unknown; unit?: string } | number | string;
  machine_value: { value?: unknown } | null; verified_status: FactStatus; source_page: number | null;
  source_snippet: string | null; verifier: string | null; verified_at: string | null; review_note: string | null;
}
const unwrap = (v: unknown) => (v && typeof v === "object" && "value" in v ? (v as { value: unknown }).value : v);
const mapFact = (f: RawFact): FactRow => ({
  id: f.id,
  key: f.fact_key,
  label: FACT_LABELS[f.fact_key] ?? f.fact_key,
  value: unwrap(f.fact_value),
  unit: typeof f.fact_value === "object" && f.fact_value && "unit" in f.fact_value ? String(f.fact_value.unit) : "",
  machineValue: f.machine_value === null ? null : unwrap(f.machine_value),
  status: f.verified_status,
  page: f.source_page,
  snippet: f.source_snippet,
  verifiedBy: f.verifier,
  verifiedAt: f.verified_at,
  note: f.review_note,
});
const FACT_SELECT = `SELECT f.id, f.fact_key, f.fact_value, f.machine_value, f.verified_status, f.source_page, f.source_snippet,
       u.display_name AS verifier, f.verified_at::text, f.review_note
  FROM product_facts f LEFT JOIN users u ON u.id = f.verified_by`;
const ORDER = Object.keys(FACT_LABELS);
const byKey = (a: FactRow, b: FactRow) => (ORDER.indexOf(a.key) + 1 || 99) - (ORDER.indexOf(b.key) + 1 || 99);

export async function getDocument(d: SqlClient, documentId: string) {
  const doc = await d.query<{
    id: string; product_id: string; product_name: string; original_filename: string; sha256: string; file_size_bytes: number;
    page_count: number | null; document_date: string | null; created_at: string; supersedes_document_id: string | null; uploader: string | null;
    superseded_by: string | null; official_url: string | null;
  }>(
    `SELECT doc.id, doc.product_id, p.name AS product_name, doc.original_filename, doc.sha256, doc.file_size_bytes, doc.page_count,
            doc.document_date::text, doc.created_at::text, doc.supersedes_document_id, u.display_name AS uploader,
            (SELECT n.id FROM documents n WHERE n.supersedes_document_id = doc.id LIMIT 1) AS superseded_by
       , (SELECT w.url FROM source_watch w WHERE w.organization_id = doc.organization_id AND (w.last_hash = doc.sha256 OR EXISTS (SELECT 1 FROM source_versions v WHERE v.watch_id = w.id AND v.hash = doc.sha256)) ORDER BY w.url LIMIT 1) AS official_url
       FROM documents doc JOIN products p ON p.id = doc.product_id LEFT JOIN users u ON u.id = doc.uploaded_by
      WHERE doc.id = $1 AND doc.client_id IS NULL AND doc.original_filename !~* '(note[_ ]?personali|appunti|note pratiche)'`,
    [documentId],
  );
  const meta = doc.rows[0];
  if (!meta) return null;
  const facts = (await d.query<RawFact>(`${FACT_SELECT} WHERE f.source_document_id = $1`, [documentId])).rows.map(mapFact).sort(byKey);
  const pages = (await d.query<{ page_number: number; extracted_content: string }>(
    "SELECT page_number, extracted_content FROM document_extractions WHERE document_id = $1 ORDER BY page_number", [documentId],
  )).rows.map((p) => ({ page: p.page_number, text: p.extracted_content }));
  return { ...meta, facts, pages };
}

export async function compareDocuments(d: SqlClient, oldId: string, newId: string) {
  const r = await d.query<{ fact_key: string; old_value: unknown; new_value: unknown; change: "added" | "removed" | "changed" | "unchanged" }>(
    "SELECT fact_key, old_value, new_value, change FROM app_compare_document_facts($1, $2)", [oldId, newId],
  );
  return r.rows
    .map((x) => ({ key: x.fact_key, label: FACT_LABELS[x.fact_key] ?? x.fact_key, oldValue: unwrap(x.old_value), newValue: unwrap(x.new_value), change: x.change }))
    .sort((a, b) => (ORDER.indexOf(a.key) + 1 || 99) - (ORDER.indexOf(b.key) + 1 || 99));
}

export interface ProductListItem { id: string; name: string; issuer: string | null; documents: number; toReview: number; verified: number }
export async function listProducts(d: SqlClient): Promise<ProductListItem[]> {
  return (await d.query<ProductListItem>(
    `SELECT p.id, p.name, p.issuer,
            (SELECT count(*)::int FROM documents doc WHERE doc.product_id = p.id AND doc.client_id IS NULL AND doc.original_filename !~* '(note[_ ]?personali|appunti|note pratiche)') AS documents,
            (SELECT count(*)::int FROM product_facts f WHERE f.product_id = p.id AND f.verified_status IN ('machine_extracted','unverified')) AS "toReview",
            (SELECT count(*)::int FROM product_facts f WHERE f.product_id = p.id AND f.verified_status = 'human_verified') AS verified
       FROM products p WHERE p.organization_id = app_current_org_id() ORDER BY p.name`,
  )).rows;
}

/**
 * Product sheet: only human-verified facts of the CURRENT document are shown as facts; every fact carries
 * document, version date and page. Pending facts are counted, never shown as data.
 */
export async function productSheet(d: SqlClient, productId: string) {
  const p = (await d.query<{ id: string; name: string; issuer: string | null; category: string; source_url: string | null }>(
    "SELECT id, name, issuer, category, source_url FROM products WHERE id = $1", [productId])).rows[0];
  if (!p) return null;
  // Official public page for the product: the one set on the product, else a watched official web page (not a PDF),
  // else an official document link. Shown instead of the uploaded files.
  const watched = (await d.query<{ url: string; title: string }>(
    `SELECT url, title FROM source_watch WHERE official AND $1 = ANY(product_ids) ORDER BY (url ~* '\\.pdf($|\\?)'), (title ILIKE 'Pagina ufficiale%') DESC, url`, [productId])).rows;
  const officialPage = p.source_url ?? watched.find((w) => !/\.pdf($|\?)/i.test(w.url))?.url ?? null;
  const officialDocs = watched.filter((w) => /\.pdf($|\?)/i.test(w.url));
  const docs = (await d.query<{ id: string; original_filename: string; document_date: string | null; created_at: string; supersedes_document_id: string | null; first_page: string | null; official_url: string | null }>(
    `SELECT id, original_filename, document_date::text, created_at::text, supersedes_document_id, (SELECT w.url FROM source_watch w WHERE w.organization_id = documents.organization_id AND (w.last_hash = documents.sha256 OR EXISTS (SELECT 1 FROM source_versions v WHERE v.watch_id = w.id AND v.hash = documents.sha256)) ORDER BY w.url LIMIT 1) AS official_url,
            (SELECT left(e.extracted_content, 1500) FROM document_extractions e WHERE e.document_id = documents.id ORDER BY e.page_number LIMIT 1) AS first_page
       FROM documents
      WHERE product_id = $1 AND client_id IS NULL AND original_filename !~* '(note[_ ]?personali|appunti|note pratiche)' ORDER BY created_at DESC, id DESC`, [productId])).rows;
  const currentId = await currentDocumentId(d, productId);
  const all = currentId ? (await d.query<RawFact>(`${FACT_SELECT} WHERE f.source_document_id = $1`, [currentId])).rows.map(mapFact).sort(byKey) : [];
  const current = docs.find((x) => x.id === currentId) ?? null;
  return {
    product: p,
    officialPage,
    officialDocs,
    current,
    documents: docs,
    verifiedFacts: all.filter((f) => f.status === "human_verified"),
    pendingCount: all.filter((f) => f.status === "machine_extracted" || f.status === "unverified").length,
    disputedCount: all.filter((f) => f.status === "disputed").length,
  };
}

const NUMERIC: Record<string, { min: number; max: number; int?: boolean }> = {
  sri: { min: 1, max: 7, int: true },
  recommended_holding_years: { min: 0, max: 50 },
  entry_costs_pct: { min: 0, max: 100 },
  exit_costs_pct: { min: 0, max: 100 },
  ongoing_costs_pct: { min: 0, max: 100 },
  transaction_costs_pct: { min: 0, max: 100 },
  performance_fees_pct: { min: 0, max: 100 },
};

/** Parses a value typed by a reviewer (Italian formats accepted). Returns null when not valid for the key. */
export function parseFactValue(key: string, raw: string): number | string | null {
  const s = raw.trim();
  if (!s || s.length > 200) return null;
  const n = NUMERIC[key];
  if (n) {
    const t = s.replace(/\s|%/g, "").replace(",", ".");
    if (!/^\d+(\.\d+)?$/.test(t)) return null;
    const v = Number(t);
    if (v < n.min || v > n.max || (n.int && !Number.isInteger(v))) return null;
    return v;
  }
  if (key === "document_date") {
    const m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(s) ?? /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
    if (!m) return null;
    const [y, mo, d] = s.includes("/") ? [+m[3]!, +m[2]!, +m[1]!] : [+m[1]!, +m[2]!, +m[3]!];
    const dt = new Date(Date.UTC(y, mo - 1, d));
    if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== mo - 1 || dt.getUTCDate() !== d) return null;
    return dt.toISOString().slice(0, 10);
  }
  if (key === "isin") return /^[A-Z]{2}[A-Z0-9]{9}\d$/.test(s.toUpperCase()) ? s.toUpperCase() : null;
  return s;
}

/**
 * Replaces the machine-extracted facts of one document with a new reading (e.g. after the KID reader improves).
 * Facts already reviewed by a person (verified, corrected or disputed) are never touched. Runs as the database owner
 * (maintenance script, app stopped); org and actor are explicit. Returns how many facts were removed and added.
 */
export async function refreshMachineFacts(
  db: SqlClient, orgId: string, actorId: string, documentId: string, facts: ExtractedFact[],
): Promise<{ removed: number; added: number }> {
  const doc = (await db.query<{ product_id: string; document_date: string | null }>(
    "SELECT product_id, document_date::text FROM documents WHERE id = $1 AND organization_id = $2 AND client_id IS NULL", [documentId, orgId])).rows[0];
  if (!doc) throw new RangeError("documento non trovato in questo studio");
  const reviewed = new Set((await db.query<{ fact_key: string }>(
    "SELECT fact_key FROM product_facts WHERE source_document_id = $1 AND verified_status NOT IN ('machine_extracted', 'unverified')", [documentId])).rows.map((r) => r.fact_key));
  const removed = (await db.query(
    "DELETE FROM product_facts WHERE source_document_id = $1 AND verified_status = 'machine_extracted' RETURNING id", [documentId])).rows.length;
  const date = facts.find((f) => f.key === "document_date")?.value;
  let added = 0;
  for (const f of facts) {
    if (reviewed.has(f.key)) continue; // a person already decided on this field
    await db.query(
      `INSERT INTO product_facts (organization_id, product_id, fact_key, fact_value, source_document_id, source_page,
                                  verified_status, source_snippet, extraction_method, valid_from)
       VALUES ($1, $2, $3, $4::jsonb, $5, $6, 'machine_extracted', $7, $8, $9)`,
      [orgId, doc.product_id, f.key, JSON.stringify({ value: f.value, unit: f.unit }), documentId, f.page, f.snippet.slice(0, 300), f.method,
       typeof date === "string" ? date : null]);
    added++;
  }
  if (!doc.document_date && typeof date === "string") await db.query("UPDATE documents SET document_date = $2 WHERE id = $1", [documentId, date]);
  await db.query(
    `INSERT INTO audit_events (organization_id, actor_user_id, action, object_type, object_id, details)
     VALUES ($1, $2, 'document.reextracted', 'document', $3, jsonb_build_object('removed', $4::int, 'added', $5::int))`,
    [orgId, actorId, documentId, removed, added]);
  return { removed, added };
}
