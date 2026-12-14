import type { SqlClient } from "./index.ts";

export interface AcademyCard {
  factId: string;
  productId: string;
  productName: string;
  key: string;
  value: number | string;
  unit: string;
  documentName: string;
  page: number | null;
  box: number | null; // null = never studied
  dueAt: string | null;
  answers: number;
}

/**
 * Cards for the current user: verified facts of each product's current document, with the user's progress.
 * Only the given keys are used (the ones the Academy can turn into questions).
 */
export async function academyCards(d: SqlClient, keys: readonly string[]): Promise<AcademyCard[]> {
  const r = await d.query<{
    fact_id: string; product_id: string; product_name: string; fact_key: string; fact_value: { value: number | string; unit?: string };
    original_filename: string; source_page: number | null; box: number | null; due_at: string | null; answers: number | null;
  }>(
    `SELECT f.id AS fact_id, p.id AS product_id, p.name AS product_name, f.fact_key, f.fact_value, doc.original_filename,
            f.source_page, ap.box, ap.due_at::text, (ap.correct_count + ap.wrong_count) AS answers
       FROM product_facts f
       JOIN products p ON p.id = f.product_id
       JOIN documents doc ON doc.id = f.source_document_id
       LEFT JOIN academy_progress ap ON ap.fact_id = f.id AND ap.user_id = app_current_user_id()
      WHERE f.verified_status = 'human_verified' AND f.fact_key = ANY($1::text[])
        AND p.organization_id = app_current_org_id() AND doc.client_id IS NULL
        AND NOT EXISTS (SELECT 1 FROM documents n WHERE n.supersedes_document_id = doc.id)
      ORDER BY p.name, f.fact_key`,
    [keys],
  );
  return r.rows.map((x) => ({
    factId: x.fact_id, productId: x.product_id, productName: x.product_name, key: x.fact_key,
    value: x.fact_value.value, unit: x.fact_value.unit ?? "", documentName: x.original_filename, page: x.source_page,
    box: x.box, dueAt: x.due_at, answers: x.answers ?? 0,
  }));
}

/** Records an answer for the current user (box and due date computed by the engine's nextReview). */
export async function recordAcademyAnswer(d: SqlClient, factId: string, correct: boolean, box: number, dueAt: Date): Promise<void> {
  await d.query(
    `INSERT INTO academy_progress (organization_id, user_id, fact_id, box, due_at, correct_count, wrong_count, last_answered_at)
     VALUES (app_current_org_id(), app_current_user_id(), $1, $2, $3, $4, $5, now())
     ON CONFLICT (user_id, fact_id) DO UPDATE SET box = EXCLUDED.box, due_at = EXCLUDED.due_at,
       correct_count = academy_progress.correct_count + EXCLUDED.correct_count,
       wrong_count = academy_progress.wrong_count + EXCLUDED.wrong_count, last_answered_at = now()`,
    [factId, box, dueAt.toISOString(), correct ? 1 : 0, correct ? 0 : 1],
  );
}
