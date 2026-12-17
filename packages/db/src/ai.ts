import type { SqlClient } from "./index.ts";
import { FACT_LABELS } from "./documents.ts";

export interface AiSettings { enabled: boolean; monthlyBudgetUsd: number; spentThisMonthUsd: number }

export async function getAiSettings(d: SqlClient): Promise<AiSettings> {
  const r = await d.query<{ enabled: boolean | null; budget: string | null; spent: string }>(
    `SELECT s.enabled, s.monthly_budget_usd::text AS budget, app_ai_month_spend()::text AS spent
       FROM (SELECT 1) x LEFT JOIN ai_settings s ON s.organization_id = app_current_org_id()`);
  const x = r.rows[0]!;
  return { enabled: x.enabled ?? false, monthlyBudgetUsd: x.budget === null ? 10 : Number(x.budget), spentThisMonthUsd: Number(x.spent) };
}

export async function saveAiSettings(d: SqlClient, enabled: boolean, monthlyBudgetUsd: number): Promise<void> {
  if (!(monthlyBudgetUsd >= 0 && monthlyBudgetUsd <= 10000)) throw new RangeError("Budget tra 0 e 10.000 dollari al mese.");
  await d.query(
    `INSERT INTO ai_settings (organization_id, enabled, monthly_budget_usd) VALUES (app_current_org_id(), $1, $2)
     ON CONFLICT (organization_id) DO UPDATE SET enabled = EXCLUDED.enabled, monthly_budget_usd = EXCLUDED.monthly_budget_usd`,
    [enabled, monthlyBudgetUsd]);
}

export interface AiLogInput {
  provider: string; model: string; purpose: string; status: "answered" | "refused" | "blocked_budget" | "blocked_personal_data" | "blocked_disabled" | "error";
  question: string; answer: string | null; sourceDocumentIds: string[]; citations: unknown[]; inputTokens: number; outputTokens: number; costUsd: number;
  personalDataIncluded: boolean;
}

export async function logAiActivity(d: SqlClient, x: AiLogInput): Promise<string> {
  const r = await d.query<{ id: string }>(
    `INSERT INTO ai_activity (organization_id, provider, model, purpose, status, question, answer, source_document_ids, citations,
                              input_tokens, output_tokens, cost_usd, personal_data_included)
     VALUES (app_current_org_id(), $1, $2, $3, $4, $5, $6, $7::uuid[], $8, $9, $10, $11, $12) RETURNING id`,
    [x.provider, x.model, x.purpose, x.status, x.question.slice(0, 2000), x.answer, x.sourceDocumentIds, JSON.stringify(x.citations),
     x.inputTokens, x.outputTokens, x.costUsd, x.personalDataIncluded]);
  return r.rows[0]!.id;
}

export async function recentAiActivity(d: SqlClient, mineOnly: boolean, limit = 20) {
  const r = await d.query<{ id: string; created_at: string; status: string; question: string | null; answer: string | null; citations: unknown[]; cost_usd: string; model: string; who: string | null }>(
    `SELECT a.id, a.created_at::text, a.status, a.question, a.answer, a.citations, a.cost_usd::text, a.model, u.display_name AS who
       FROM ai_activity a LEFT JOIN users u ON u.id = a.actor_user_id
      WHERE a.organization_id = app_current_org_id() AND (NOT $1 OR a.actor_user_id = app_current_user_id())
      ORDER BY a.created_at DESC LIMIT $2`, [mineOnly, limit]);
  return r.rows.map((x) => ({ id: x.id, createdAt: x.created_at, status: x.status, question: x.question, answer: x.answer, citations: x.citations, costUsd: Number(x.cost_usd), model: x.model, who: x.who }));
}

export interface SourceDoc {
  documentId: string; productId: string; productName: string; filename: string; documentDate: string | null;
  pages: { page: number; text: string }[];
  verified: { label: string; value: string; page: number | null }[];
}

/** Current product documents of the organization (never client documents), with page text and verified facts. */
export async function assistantSources(d: SqlClient): Promise<SourceDoc[]> {
  const docs = await d.query<{ id: string; product_id: string; name: string; original_filename: string; document_date: string | null }>(
    `SELECT doc.id, p.id AS product_id, p.name, doc.original_filename, doc.document_date::text
       FROM documents doc JOIN products p ON p.id = doc.product_id
      WHERE doc.organization_id = app_current_org_id() AND doc.client_id IS NULL AND doc.original_filename !~* '(note[_ ]?personali|appunti|note pratiche)'
        AND NOT EXISTS (SELECT 1 FROM documents n WHERE n.supersedes_document_id = doc.id)
      ORDER BY p.name`);
  const out: SourceDoc[] = [];
  for (const doc of docs.rows) {
    const pages = await d.query<{ page_number: number; extracted_content: string }>(
      "SELECT page_number, extracted_content FROM document_extractions WHERE document_id = $1 AND page_number IS NOT NULL ORDER BY page_number", [doc.id]);
    const facts = await d.query<{ fact_key: string; fact_value: { value: unknown; unit?: string }; source_page: number | null }>(
      "SELECT fact_key, fact_value, source_page FROM product_facts WHERE source_document_id = $1 AND verified_status = 'human_verified' ORDER BY fact_key", [doc.id]);
    out.push({
      documentId: doc.id, productId: doc.product_id, productName: doc.name, filename: doc.original_filename, documentDate: doc.document_date,
      pages: pages.rows.map((p) => ({ page: p.page_number, text: p.extracted_content })),
      verified: facts.rows.map((f) => ({ label: FACT_LABELS[f.fact_key] ?? f.fact_key, value: `${String(f.fact_value.value)}${f.fact_value.unit === "%" ? "%" : f.fact_value.unit && f.fact_value.unit !== "codice" && f.fact_value.unit !== "text" ? ` (${f.fact_value.unit})` : ""}`, page: f.source_page })),
    });
  }
  return out;
}

/** Display names of the clients the caller can see: used to keep client names out of questions sent to the AI. */
export async function visibleClientNames(d: SqlClient): Promise<string[]> {
  const r = await d.query<{ n: string }>("SELECT display_name AS n FROM clients WHERE organization_id = app_current_org_id()");
  return r.rows.map((x) => x.n);
}

/** True when the text contains the full name of any client of the firm (also clients the caller cannot see). */
export async function mentionsAnyClient(d: SqlClient, text: string): Promise<boolean> {
  const r = await d.query<{ m: boolean }>("SELECT app_text_mentions_client($1) AS m", [text]);
  return r.rows[0]?.m === true;
}
