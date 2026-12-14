import type { SqlClient } from "./index.ts";
import { catalog } from "./catalog.ts";
import { FACT_LABELS } from "./documents.ts";

export interface SessionRow {
  id: string; clientId: string; clientName: string; advisorName: string; title: string; status: "draft" | "finalized";
  inputs: Record<string, unknown>; productIds: string[]; notes: string | null; snapshot: Record<string, unknown> | null;
  createdAt: string; finalizedAt: string | null; canWrite: boolean;
}

type Raw = { id: string; client_id: string; display_name: string; advisor: string; title: string; status: "draft" | "finalized"; inputs: Record<string, unknown>; product_ids: string[]; notes: string | null; snapshot: Record<string, unknown> | null; created_at: string; finalized_at: string | null; can_write: boolean };
const SELECT = `SELECT s.id, s.client_id, c.display_name, u.display_name AS advisor, s.title, s.status, s.inputs, s.product_ids, s.notes, s.snapshot,
                       s.created_at::text, s.finalized_at::text, app_can_write_client(s.client_id) AS can_write
                  FROM advisory_sessions s JOIN clients c ON c.id = s.client_id JOIN users u ON u.id = s.advisor_user_id`;
const map = (r: Raw): SessionRow => ({
  id: r.id, clientId: r.client_id, clientName: r.display_name, advisorName: r.advisor, title: r.title, status: r.status, inputs: r.inputs,
  productIds: r.product_ids, notes: r.notes, snapshot: r.snapshot, createdAt: r.created_at, finalizedAt: r.finalized_at, canWrite: r.can_write,
});

export async function createSession(d: SqlClient, clientId: string, title: string): Promise<string> {
  const t = title.trim();
  if (t.length < 2 || t.length > 200) throw new RangeError("Titolo non valido.");
  const r = await d.query<{ id: string }>(
    `INSERT INTO advisory_sessions (organization_id, client_id, advisor_user_id, title) VALUES (app_current_org_id(), $1, app_current_user_id(), $2) RETURNING id`,
    [clientId, t]);
  return r.rows[0]!.id;
}

export async function getSession(d: SqlClient, id: string): Promise<SessionRow | null> {
  const r = await d.query<Raw>(`${SELECT} WHERE s.id = $1 AND s.organization_id = app_current_org_id()`, [id]);
  return r.rows[0] ? map(r.rows[0]) : null;
}

export async function listSessions(d: SqlClient, clientId: string): Promise<SessionRow[]> {
  const r = await d.query<Raw>(`${SELECT} WHERE s.client_id = $1 AND s.organization_id = app_current_org_id() ORDER BY s.created_at DESC LIMIT 50`, [clientId]);
  return r.rows.map(map);
}

export async function saveSessionDraft(d: SqlClient, id: string, input: { inputs: Record<string, unknown>; productIds: string[]; notes: string | null }): Promise<boolean> {
  const ids = [...new Set(input.productIds)];
  if (ids.length > 4) throw new RangeError("Al massimo 4 prodotti.");
  const notes = input.notes?.trim() || null;
  if (notes && notes.length > 5000) throw new RangeError("Note troppo lunghe.");
  const r = await d.query(
    `UPDATE advisory_sessions SET inputs = $2, product_ids = $3::uuid[], notes = $4 WHERE id = $1 AND organization_id = app_current_org_id() AND status = 'draft' RETURNING id`,
    [id, JSON.stringify(input.inputs), ids, notes]);
  return r.rows.length > 0;
}

export async function deleteDraftSession(d: SqlClient, id: string): Promise<boolean> {
  const r = await d.query("DELETE FROM advisory_sessions WHERE id = $1 AND status = 'draft' RETURNING id", [id]);
  return r.rows.length > 0;
}

/** Freezes the session with its snapshot (built by the caller inside the same transaction). */
export async function finalizeSession(d: SqlClient, id: string, snapshot: Record<string, unknown>): Promise<boolean> {
  const r = await d.query(
    `UPDATE advisory_sessions SET status = 'finalized', snapshot = $2, finalized_at = now() WHERE id = $1 AND organization_id = app_current_org_id() AND status = 'draft' RETURNING id`,
    [id, JSON.stringify(snapshot)]);
  return r.rows.length > 0;
}

export interface ProductCosts {
  productId: string; name: string; issuer: string | null;
  ongoing: { value: number; source: string } | null;
  entry: { value: number; source: string } | null;
  facts: { key: string; label: string; value: number | string; unit: string; source: string }[];
}

/** Verified costs and facts (current document only, with source) of the products discussed. */
export async function productsForSession(d: SqlClient, ids: readonly string[]): Promise<ProductCosts[]> {
  if (!ids.length) return [];
  const all = await catalog(d);
  return ids.map((id) => all.find((p) => p.id === id)).filter((p): p is NonNullable<typeof p> => !!p).map((p) => {
    const src = (k: string) => { const f = p.facts[k]; return f ? `${f.documentName}${f.documentDate ? ` del ${f.documentDate}` : ""}, pag. ${f.page ?? "—"}` : ""; };
    const num = (k: string) => { const f = p.facts[k]; return f && typeof f.value === "number" ? { value: f.value, source: src(k) } : null; };
    return {
      productId: p.id, name: p.name, issuer: p.issuer, ongoing: num("ongoing_costs_pct"), entry: num("entry_costs_pct"),
      facts: Object.entries(p.facts).map(([key, f]) => ({ key, label: FACT_LABELS[key] ?? key, value: f.value, unit: f.unit, source: src(key) })),
    };
  });
}

/* ------------------------------------------------------------------ reports */

export interface ReportInput {
  /** Optional id chosen before rendering, so the reference printed in the PDF matches the record. */
  id?: string;
  clientId: string | null; sessionId: string | null; kind: "proposal" | "comparison" | "product_sheet" | "portfolio" | "pension" | "appointment_dossier"; audience: "client" | "internal";
  templateVersion: string; title: string; content: unknown; sha256: string; storageKey: string; byteSize: number;
}

export async function recordReport(d: SqlClient, r: ReportInput): Promise<string> {
  const x = await d.query<{ id: string }>(
    `INSERT INTO generated_reports (id, organization_id, client_id, session_id, kind, audience, template_version, title, content, sha256, storage_key, byte_size, created_by)
     VALUES (coalesce($11::uuid, gen_random_uuid()), app_current_org_id(), $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, app_current_user_id()) RETURNING id`,
    [r.clientId, r.sessionId, r.kind, r.audience, r.templateVersion, r.title, JSON.stringify(r.content), r.sha256, r.storageKey, r.byteSize, r.id ?? null]);
  return x.rows[0]!.id;
}

export interface ReportRow { id: string; kind: string; audience: string; title: string; templateVersion: string; sha256: string; storageKey: string; createdAt: string; createdBy: string; clientId: string | null }

export async function listReports(d: SqlClient, filter: { clientId?: string; sessionId?: string; id?: string } = {}): Promise<ReportRow[]> {
  const r = await d.query<{ id: string; kind: string; audience: string; title: string; template_version: string; sha256: string; storage_key: string; created_at: string; author: string; client_id: string | null }>(
    `SELECT g.id, g.kind, g.audience, g.title, g.template_version, g.sha256, g.storage_key, g.created_at::text, u.display_name AS author, g.client_id
       FROM generated_reports g JOIN users u ON u.id = g.created_by
      WHERE g.organization_id = app_current_org_id() AND ($1::uuid IS NULL OR g.client_id = $1) AND ($2::uuid IS NULL OR g.session_id = $2) AND ($3::uuid IS NULL OR g.id = $3)
      ORDER BY g.created_at DESC LIMIT 100`, [filter.clientId ?? null, filter.sessionId ?? null, filter.id ?? null]);
  return r.rows.map((x) => ({ id: x.id, kind: x.kind, audience: x.audience, title: x.title, templateVersion: x.template_version, sha256: x.sha256, storageKey: x.storage_key, createdAt: x.created_at, createdBy: x.author, clientId: x.client_id }));
}

export async function getReport(d: SqlClient, id: string): Promise<ReportRow | null> {
  return (await listReports(d, { id }))[0] ?? null;
}
