import type { SqlClient } from "./index.ts";

/** Legacy BG PRODOTTI content (unverified). Import: scripts/import-bg.ts. */
export interface LegacyItem { kind: string; key: string; title: string; content: Record<string, unknown> }

export async function legacyForProduct(d: SqlClient, productId: string): Promise<LegacyItem | null> {
  const r = await d.query<LegacyItem>("SELECT kind, key, title, content FROM legacy_knowledge WHERE product_id = $1 AND kind = 'product' LIMIT 1", [productId]);
  return r.rows[0] ?? null;
}

export async function legacyByKind(d: SqlClient, kind: string): Promise<LegacyItem[]> {
  const r = await d.query<LegacyItem>("SELECT kind, key, title, content FROM legacy_knowledge WHERE kind = $1 ORDER BY title", [kind]);
  return r.rows;
}

export interface LegacyImport {
  categories: Record<string, string>;
  products: { key: string; name: string; category: string; content: Record<string, unknown> }[];
  others: { kind: "bank_area" | "pac_house" | "pac_asset" | "source"; key: string; title: string; content: Record<string, unknown> }[];
}

/** Idempotent import into one firm. Must run as the database owner (not the app role). Returns counts. */
export async function importLegacy(db: SqlClient, orgId: string, data: LegacyImport): Promise<{ products: number; others: number }> {
  await db.exec("BEGIN");
  try {
    for (const p of data.products) {
      const cat = data.categories[p.category] ?? p.category;
      const ex = await db.query<{ product_id: string }>("SELECT product_id FROM legacy_knowledge WHERE organization_id = $1 AND kind = 'product' AND key = $2", [orgId, p.key]);
      let pid = ex.rows[0]?.product_id;
      if (pid) await db.query("UPDATE products SET name = $2, category = $3, updated_at = now() WHERE id = $1", [pid, p.name, cat]);
      else pid = (await db.query<{ id: string }>("INSERT INTO products (organization_id, name, issuer, category, status) VALUES ($1, $2, 'Banca Generali', $3, 'unverified') RETURNING id", [orgId, p.name, cat])).rows[0]!.id;
      await db.query(
        `INSERT INTO legacy_knowledge (organization_id, kind, key, title, product_id, content) VALUES ($1, 'product', $2, $3, $4, $5)
         ON CONFLICT (organization_id, kind, key) DO UPDATE SET title = EXCLUDED.title, product_id = EXCLUDED.product_id, content = EXCLUDED.content, imported_at = now()`,
        [orgId, p.key, p.name, pid, JSON.stringify({ categoria: cat, ...p.content })]);
    }
    for (const o of data.others) {
      await db.query(
        `INSERT INTO legacy_knowledge (organization_id, kind, key, title, content) VALUES ($1, $2, $3, $4, $5)
         ON CONFLICT (organization_id, kind, key) DO UPDATE SET title = EXCLUDED.title, content = EXCLUDED.content, imported_at = now()`,
        [orgId, o.kind, o.key, o.title, JSON.stringify(o.content)]);
    }
    await db.exec("COMMIT");
  } catch (e) {
    await db.exec("ROLLBACK");
    throw e;
  }
  return { products: data.products.length, others: data.others.length };
}

/** Card of the product whose name best matches (for the planning assistant): plain text, internal source codes removed. */
export async function productBriefByName(d: SqlClient, name: string): Promise<string> {
  const r = await d.query<{ title: string; content: unknown }>(
    `SELECT title, content FROM legacy_knowledge WHERE organization_id = app_current_org_id() AND kind = 'product' AND (lower(title) LIKE '%' || lower($1) || '%' OR lower($1) LIKE '%' || lower(title) || '%')
      ORDER BY CASE WHEN lower(title) = lower($1) THEN 0 WHEN lower(title) LIKE '%' || lower($1) || '%' THEN 1
                    WHEN lower($1) LIKE '%' || lower(title) || '%' THEN 2 ELSE 3 END, length(title) LIMIT 1`,
    [name.slice(0, 200)]);
  const row = r.rows[0];
  if (!row) return "Prodotto non trovato nel catalogo.";
  const text = (v: unknown): string => {
    if (v == null) return "";
    if (typeof v === "string") return /^[a-z][A-Za-z0-9]{1,13}$/.test(v) ? "" : v;
    if (typeof v === "number" || typeof v === "boolean") return String(v);
    if (Array.isArray(v)) return v.map(text).filter(Boolean).join(" · ");
    return Object.entries(v as Record<string, unknown>).map(([k, x]) => `${k}: ${text(x)}`).join("\n");
  };
  return `${row.title}\n${text(row.content)}`.slice(0, 15000);
}
