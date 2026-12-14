import { matchClients, type OppClient, type OppProduct } from "@finance-desk/engine";
import type { SqlClient } from "./index.ts";
import { catalog } from "./catalog.ts";
import { addTask } from "./crm.ts";

const src = (f: { documentName: string; documentDate: string | null; page: number | null }) =>
  `${f.documentName}${f.documentDate ? ` del ${f.documentDate}` : ""}, pag. ${f.page ?? "—"}`;

/**
 * Recomputes the matches of one product among the clients the caller can write to.
 * Existing matches keep their workflow status; "suggested" matches that no longer apply are removed.
 */
export async function refreshOpportunities(d: SqlClient, productId: string): Promise<{ matched: number } | null> {
  const p = (await catalog(d)).find((x) => x.id === productId);
  if (!p) return null;
  const num = (k: string) => { const f = p.facts[k]; return f && typeof f.value === "number" ? { value: f.value, source: src(f) } : null; };
  const product: OppProduct = { id: p.id, name: p.name, category: p.category, holdingYears: num("recommended_holding_years"), sri: num("sri") };
  const rows = await d.query<{ id: string; display_name: string; inputs: { advisory?: { horizonYears: number; goal: string; wrapper: "taxable" | "pension" } } | null; finalized_at: string | null; title: string | null }>(
    `SELECT c.id, c.display_name, s.inputs, s.finalized_at::text, s.title
       FROM clients c
       LEFT JOIN LATERAL (SELECT inputs, finalized_at, title FROM advisory_sessions x
                           WHERE x.client_id = c.id AND x.status = 'finalized' ORDER BY x.finalized_at DESC LIMIT 1) s ON TRUE
      WHERE c.organization_id = app_current_org_id() AND c.status = 'active' AND app_can_write_client(c.id)`);
  const clients: OppClient[] = rows.rows.map((r) => ({
    id: r.id, name: r.display_name,
    declared: r.inputs?.advisory && r.finalized_at ? { ...r.inputs.advisory, finalizedAt: r.finalized_at, sessionTitle: r.title ?? "" } : null,
  }));
  const matches = matchClients(product, clients);
  const opp = await d.query<{ id: string }>(
    `INSERT INTO product_opportunities (organization_id, product_id, title, rationale, evidence)
     VALUES (app_current_org_id(), $1, $2, $3, $4)
     ON CONFLICT (organization_id, product_id) DO UPDATE SET title = EXCLUDED.title, rationale = EXCLUDED.rationale, evidence = EXCLUDED.evidence
     RETURNING id`,
    [p.id, `Clienti da approfondire per «${p.name}»`, "Regole deterministiche su dati verificati e su quanto dichiarato nelle consulenze finalizzate",
     JSON.stringify({ holdingYears: product.holdingYears, sri: product.sri, computedAt: new Date().toISOString() })]);
  const oppId = opp.rows[0]!.id;
  for (const m of matches) {
    await d.query(
      `INSERT INTO opportunity_client_matches (organization_id, opportunity_id, client_id, match_reasons, missing_information, suitability_assessment_status)
       VALUES (app_current_org_id(), $1, $2, $3, $4, 'not_assessed')
       ON CONFLICT (opportunity_id, client_id) DO UPDATE SET match_reasons = EXCLUDED.match_reasons, missing_information = EXCLUDED.missing_information`,
      [oppId, m.clientId, JSON.stringify({ reasons: m.reasons, dataUsed: m.dataUsed, limits: m.limits }), JSON.stringify(m.missing)]);
  }
  const keep = matches.map((m) => m.clientId);
  await d.query(
    `DELETE FROM opportunity_client_matches WHERE opportunity_id = $1 AND workflow_status = 'suggested' AND NOT (client_id = ANY($2::uuid[]))`,
    [oppId, keep]);
  return { matched: matches.length };
}

export interface OpportunityRow {
  id: string; productId: string; productName: string; clientId: string; clientName: string; status: string;
  reasons: string[]; dataUsed: string[]; limits: string[]; missing: string[]; reviewedAt: string | null; reviewer: string | null;
}

export async function listOpportunities(d: SqlClient, filter: { status?: string } = {}): Promise<OpportunityRow[]> {
  const r = await d.query<{ id: string; product_id: string; product_name: string; client_id: string; client_name: string; workflow_status: string; match_reasons: { reasons: string[]; dataUsed: string[]; limits: string[] }; missing_information: string[]; reviewed_at: string | null; reviewer: string | null }>(
    `SELECT m.id, p.id AS product_id, p.name AS product_name, c.id AS client_id, c.display_name AS client_name, m.workflow_status,
            m.match_reasons, m.missing_information, m.reviewed_at::text, u.display_name AS reviewer
       FROM opportunity_client_matches m
       JOIN product_opportunities o ON o.id = m.opportunity_id
       JOIN products p ON p.id = o.product_id
       JOIN clients c ON c.id = m.client_id
       LEFT JOIN users u ON u.id = m.reviewed_by
      WHERE m.organization_id = app_current_org_id() AND ($1::text IS NULL OR m.workflow_status = $1)
      ORDER BY p.name, c.display_name LIMIT 500`, [filter.status ?? null]);
  return r.rows.map((x) => ({
    id: x.id, productId: x.product_id, productName: x.product_name, clientId: x.client_id, clientName: x.client_name, status: x.workflow_status,
    reasons: x.match_reasons.reasons ?? [], dataUsed: x.match_reasons.dataUsed ?? [], limits: x.match_reasons.limits ?? [], missing: x.missing_information ?? [],
    reviewedAt: x.reviewed_at, reviewer: x.reviewer,
  }));
}

export const MATCH_STATUSES = ["advisor_review", "contact_planned", "dismissed", "converted_to_task"] as const;

/** The advisor decides what to do. "converted_to_task" creates a task on the client for the caller. */
export async function setMatchStatus(d: SqlClient, matchId: string, status: (typeof MATCH_STATUSES)[number]): Promise<boolean> {
  const r = await d.query<{ client_id: string; name: string }>(
    `UPDATE opportunity_client_matches m SET workflow_status = $2 FROM product_opportunities o JOIN products p ON p.id = o.product_id
      WHERE m.id = $1 AND o.id = m.opportunity_id AND m.organization_id = app_current_org_id() RETURNING m.client_id, p.name`, [matchId, status]);
  const row = r.rows[0];
  if (!row) return false;
  if (status === "converted_to_task") {
    await addTask(d, { clientId: row.client_id, title: `Approfondire «${row.name}» (opportunità)`.slice(0, 200), type: "review", dueAt: null, origin: "product_opportunity" });
  }
  return true;
}
